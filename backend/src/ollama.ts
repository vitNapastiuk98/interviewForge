import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { extractJson, MAX_RESPONSE_BYTES } from './utils/json.js';
import type { Settings, LlmEvent, LlmResult } from './shared/contracts.js';

interface OllamaClientOptions {
  dataDir?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface GenerateOptions {
  settings: Settings;
  messages: Array<{ role: string; content: string }>;
  schema: z.ZodType<any>;
  signal?: AbortSignal;
  onEvent?: (event: LlmEvent) => void;
  model?: string;
}

export class OllamaClient {
  private dataDir: string;
  private fetch: typeof fetch;
  private timeoutMs: number;

  constructor(options: OllamaClientOptions = {}) {
    this.dataDir = options.dataDir || 'data';
    this.fetch = options.fetch || fetch;
    this.timeoutMs = options.timeoutMs || 120000;
  }

  private isCloudModel(model: string): boolean {
    return model.includes(':cloud') || model.includes('-cloud') || model.endsWith('-cloud:local');
  }

  private async request(
    settings: Settings,
    model: string,
    body: any,
    signal?: AbortSignal,
    onToken?: (content: string) => void
  ): Promise<string> {
    const requestId = randomUUID();
    const started = Date.now();
    let content = '';
    let raw = '';
    let outcome = 'complete';
    let failure: string | undefined;

    signal?.throwIfAborted();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort(new Error('Ollama request timed out'));
    }, this.timeoutMs);

    const abortHandler = () => {
      controller.abort(signal?.reason ?? new Error('Request aborted'));
    };
    signal?.addEventListener('abort', abortHandler, { once: true });

    const url = `${settings.baseUrl}/api/chat`;
    const logsDir = join(this.dataDir, 'logs');
    mkdirSync(logsDir, { recursive: true, mode: 0o700 });

    try {
      const response = await this.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      if (!response.body) {
        throw new Error('No response body');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let done = false;
      let bytes = 0;

      while (!done) {
        const { done: streamDone, value } = await reader.read();
        if (streamDone) {
          break;
        }

        bytes += value.byteLength;
        if (bytes > MAX_RESPONSE_BYTES) {
          throw new Error('Ollama response is too large');
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.trim()) continue;
          const json = JSON.parse(line);
          if (json.error) {
            throw new Error(`Ollama: ${json.error}`);
          }
          if (json.message?.content) {
            content += json.message.content;
            onToken?.(json.message.content);
          }
          raw += line + '\n';
          if (json.done) {
            done = true;
            break;
          }
        }
      }

      const tail = buffer + decoder.decode();
      if (tail.trim()) {
        try {
          const json = JSON.parse(tail.trim());
          if (json.message?.content) {
            content += json.message.content;
            onToken?.(json.message.content);
          }
          raw += tail.trim() + '\n';
          if (json.done) done = true;
        } catch {}
      }

      if (!done) {
        throw new Error('Ollama stream ended without completion');
      }

      return content;
    } catch (error) {
      outcome = 'error';
      failure = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', abortHandler);

      const logEntry = {
        requestId,
        request: { model, ...body },
        response: raw,
        outcome,
        error: failure,
        elapsedMs: Date.now() - started,
      };

      const logFile = join(logsDir, `${Date.now()}-${requestId}.json`);
      try {
        writeFileSync(logFile, JSON.stringify(logEntry), { mode: 0o600 });
      } catch {}
    }
  }

  async generate<T>(options: GenerateOptions): Promise<LlmResult<T>> {
    const { settings, messages, schema, signal, onEvent, model: modelOverride } = options;
    const model = modelOverride || settings.model;

    if (this.isCloudModel(model)) {
      throw new Error('Cloud models are not supported');
    }

    const requestId = randomUUID();
    let attempt = 0;
    let repaired = false;
    let currentMessages = messages;

    while (true) {
      attempt++;
      signal?.throwIfAborted();

      const emit = (type: LlmEvent['type'], payload: unknown) => {
        onEvent?.({ type, requestId, attempt, payload });
      };

      emit('status', { message: repaired ? 'Repairing schema' : 'Waiting for local model' });

      const body = {
        model: `${model}:local`,
        messages: currentMessages,
        stream: true,
        format: z.toJSONSchema(schema),
        keep_alive: '30m',
        options: {
          num_ctx: settings.numCtx,
          temperature: settings.temperature,
        },
      };

      let raw: string;
      try {
        raw = await this.request(settings, model, body, signal, (token) => {
          emit('token', { text: token });
        });
      } catch (error) {
        if (signal?.aborted || error instanceof Error && error.message.includes('aborted')) {
          throw error;
        }
        if (!repaired && attempt === 1 && error instanceof Error && error.message.includes('network')) {
          emit('retry', { reason: 'transport' });
          repaired = true;
          continue;
        }
        throw error;
      }

      try {
        const data = schema.parse(extractJson(raw));
        signal?.throwIfAborted();
        return { ok: true, data };
      } catch (error) {
        signal?.throwIfAborted();
        if (repaired) {
          const warning = 'Model returned invalid schema twice';
          emit('warning', { warning, raw });
          return { ok: false, raw, warning };
        }
        repaired = true;
        emit('retry', { reason: 'schema' });
        const errorMsg = error instanceof Error ? error.message : String(error);
        currentMessages = [
          ...currentMessages,
          { role: 'assistant', content: raw },
          { role: 'user', content: `Fix schema error: ${errorMsg}` },
        ];
      }
    }
  }
}
