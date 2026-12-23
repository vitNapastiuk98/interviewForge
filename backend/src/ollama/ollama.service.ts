import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { LlmEvent, LlmResult, Settings } from '../shared/contracts.js';
import { localModelReference, localOllamaUrl } from '../config/config.utils.js';
import { defaultDataDir } from '../paths.js';
import { extractJson, MAX_RESPONSE_BYTES } from '../utils/json.js';
import { ActivityService } from '../activity/activity.service.js';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
interface GenerateOptions<T> {
  settings: Settings; messages: ChatMessage[]; schema: z.ZodType<T>; signal?: AbortSignal;
  requestId?: string; onEvent?: (event: LlmEvent) => void; model?: string;
}

export interface TextGenerateOptions {
  settings: Settings; messages: ChatMessage[]; signal?: AbortSignal;
  requestId?: string; onEvent?: (event: LlmEvent) => void; model?: string;
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? Number.NaN : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

@Injectable()
export class OllamaService implements OnModuleInit {
  private dataDir = defaultDataDir;
  private readonly firstByteTimeoutMs: number;
  private readonly idleTimeoutMs: number;

  constructor(
    private configService: ConfigService,
    @Optional() private activity?: ActivityService,
  ) {
    this.firstByteTimeoutMs = positiveNumber(process.env.OLLAMA_FIRST_BYTE_TIMEOUT_MS, 600_000);
    this.idleTimeoutMs = positiveNumber(process.env.OLLAMA_IDLE_TIMEOUT_MS, 180_000);
  }

  onModuleInit() {
    this.dataDir = this.configService?.get<string>('DATA_DIR') ?? process.env.CAREERFORGE_DATA_DIR ?? process.env.INTERVIEWFORGE_DATA_DIR ?? defaultDataDir;
  }

  private async request(settings: Settings, path: string, body: unknown, requestId: string, attempt: number,
    signal?: AbortSignal, onToken?: (content: string) => void): Promise<string> {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason ?? new Error('Canceled'));
    signal?.addEventListener('abort', abort, { once: true });
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    const arm = (ms: number, message: string) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort(new Error(message));
      }, ms);
    };
    const firstSeconds = Math.round(this.firstByteTimeoutMs / 1000);
    const idleSeconds = Math.round(this.idleTimeoutMs / 1000);
    arm(this.firstByteTimeoutMs, `Ollama sent no output within ${firstSeconds}s. It may still be loading the model; check "ollama ps".`);

    let raw = ''; let content = ''; let outcome: 'complete' | 'error' | 'canceled' = 'error'; let failure: string | undefined;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const started = Date.now(); const url = new URL(path, localOllamaUrl(settings.baseUrl));
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';

    const parsedBody = body && typeof body === 'object' ? body as { model?: unknown; format?: unknown; messages?: unknown } : undefined;
    const modelName = typeof parsedBody?.model === 'string' ? parsedBody.model : undefined;
    const messageList = Array.isArray(parsedBody?.messages) ? parsedBody.messages as Array<{ content?: unknown }> : [];
    const promptChars = messageList.reduce((sum, message) => sum + (typeof message?.content === 'string' ? message.content.length : 0), 0);
    const structured = Boolean(parsedBody?.format);
    this.activity?.publish({
      kind: 'request', requestId, attempt, text: body === undefined ? 'GET /api/tags' : 'POST /api/chat',
      model: modelName, url: url.href, structured, promptChars,
    });

    try {
      const response = await fetch(url, {
        method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal, redirect: 'error',
      });
      if (!response.body) throw new Error('Ollama response body is empty');
      reader = response.body.getReader();
      const decoder = new TextDecoder(); let buffered = ''; let done = false; let bytes = 0;
      const parseLine = (line: string) => {
        if (!line.trim()) return;
        const value: unknown = JSON.parse(line);
        if (typeof value !== 'object' || !value) throw new Error('Invalid Ollama stream event');
        const item = value as { error?: string; done?: boolean; message?: { content?: string } };
        if (item.error) throw new Error(`Ollama: ${item.error}`);
        if (typeof item.message?.content === 'string' && item.message.content) {
          content += item.message.content; onToken?.(item.message.content);
          this.activity?.publish({ kind: 'token', requestId, attempt, text: item.message.content, model: modelName });
        }
        if (item.done === true) done = true;
      };
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        arm(this.idleTimeoutMs, `Ollama stalled: no output for ${idleSeconds}s. Check the model activity terminal and "ollama ps".`);
        bytes += chunk.value.byteLength;
        if (bytes > MAX_RESPONSE_BYTES) throw new Error('Ollama response is too large');
        const part = decoder.decode(chunk.value, { stream: true }); raw += part;
        if (onToken && response.ok) {
          buffered += part;
          let newline: number;
          while ((newline = buffered.indexOf('\n')) >= 0) { parseLine(buffered.slice(0, newline)); buffered = buffered.slice(newline + 1); }
          if (done) break;
        }
      }
      const tail = decoder.decode(); raw += tail; buffered += tail;
      if (!response.ok) throw new Error(`Ollama HTTP ${response.status}: ${raw.slice(0, 500)}`);
      if (onToken) {
        if (buffered.trim() && !done) parseLine(buffered);
        if (!done) throw new Error('Ollama stream ended without completion');
      }
      controller.signal.throwIfAborted(); outcome = 'complete'; return onToken ? content : raw;
    } catch (error) {
      if (signal?.aborted) {
        outcome = 'canceled';
        failure = signal.reason instanceof Error ? signal.reason.message : 'Canceled';
        throw signal.reason ?? new Error('Canceled');
      }
      if (timedOut) {
        failure = controller.signal.reason instanceof Error ? controller.signal.reason.message : 'Ollama request timed out';
        outcome = 'error';
        throw new Error(failure);
      }
      failure = error instanceof Error ? error.message : String(error);
      outcome = 'error';
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      await reader?.cancel().catch(() => {});
      this.activity?.publish({
        kind: outcome === 'error' ? 'error' : 'done', requestId, attempt, model: modelName, url: url.href,
        elapsedMs: Date.now() - started, bytes: raw.length, outcome, error: failure,
      });
      try {
        const logs = join(this.dataDir, 'logs'); await mkdir(logs, { recursive: true, mode: 0o700 });
        await writeFile(join(logs, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({
          requestId, attempt, url: url.href, request: body ?? { method: 'GET' }, response: raw,
          outcome, error: failure, elapsedMs: Date.now() - started,
        }), { mode: 0o600, flag: 'wx' });
      } catch {
      }
    }
  }

  async models(settings: Settings, signal?: AbortSignal): Promise<{ name: string }[]> {
    const requestId = randomUUID();
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const text = await this.request(settings, '/api/tags', undefined, requestId, attempt, signal);
        const { models } = z.object({
          models: z.array(z.object({
            name: z.string(), remote_host: z.string().optional(), remote_model: z.string().optional(),
          })).max(500),
        }).parse(JSON.parse(text));
        return models.filter(({ remote_host, remote_model }) => !remote_host && !remote_model).map(({ name }) => ({ name }));
      } catch (error) {
        if (signal?.aborted || attempt >= 2) throw error;
      }
    }
    return [];
  }

  async generateText(input: TextGenerateOptions): Promise<string> {
    const model = localModelReference(input.model ?? input.settings.model);
    const requestId = input.requestId ?? randomUUID();
    const emit = (type: LlmEvent['type'], payload: unknown) => input.onEvent?.({ type, requestId, attempt: 1, payload });
    emit('status', { message: 'Waiting for local model…' });
    const body = {
      model, messages: input.messages, stream: true, think: false, keep_alive: '5m',
      options: {
        temperature: input.settings.temperature, num_ctx: input.settings.numCtx,
        ...(input.settings.seed === null ? {} : { seed: input.settings.seed }),
      },
    };
    const text = await this.request(input.settings, '/api/chat', body, requestId, 1, input.signal, (token) => emit('token', { text: token }));
    if (!text.trim()) throw new Error('The model returned an empty response.');
    return text.trim();
  }

  async generate<T>(input: GenerateOptions<T>): Promise<LlmResult<T>> {
    const model = localModelReference(input.model ?? input.settings.model);
    const requestId = input.requestId ?? randomUUID(); let attempt = 0; let repaired = false;
    let messages = input.messages;
    while (true) {
      input.signal?.throwIfAborted(); attempt++;
      const emit = (type: LlmEvent['type'], payload: unknown) => input.onEvent?.({ type, requestId, attempt, payload });
      emit('status', { message: repaired ? 'Repairing model output…' : 'Waiting for local model…' });
      const body = {
        model, messages, stream: true, think: false, format: z.toJSONSchema(input.schema), keep_alive: '5m',
        options: { temperature: input.settings.temperature, num_ctx: input.settings.numCtx, ...(input.settings.seed === null ? {} : { seed: input.settings.seed }) },
      };
      let raw: string;
      try {
        raw = await this.request(input.settings, '/api/chat', body, requestId, attempt, input.signal, (token) => emit('token', { text: token }));
      } catch (error) {
        if (input.signal?.aborted) throw error;
        throw error;
      }
      try {
        const data = input.schema.parse(extractJson(raw)); input.signal?.throwIfAborted(); return { ok: true, data };
      } catch (error) {
        if (input.signal?.aborted) throw error;
        if (repaired) {
          const warning = 'The model returned invalid structured output twice. Nothing was saved.';
          emit('warning', { warning, raw }); return { ok: false, raw, warning };
        }
        repaired = true; emit('retry', { reason: 'schema', reset: true });
        this.activity?.publish({ kind: 'info', requestId, attempt, text: 'Structured output was invalid; retrying with the validation error.', model });
        const errorMsg = error instanceof Error ? error.message : String(error);
        messages = [...input.messages, { role: 'assistant', content: raw }, { role: 'user', content: `Return only JSON matching the required schema. Fix this validation error: ${errorMsg.slice(0, 2000)}` }];
      }
    }
  }
}
