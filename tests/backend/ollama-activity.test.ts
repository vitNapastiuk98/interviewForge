import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { ActivityService } from '../../backend/src/activity/activity.service.js';
import { OllamaService } from '../../backend/src/ollama/ollama.service.js';
import type { ConfigService } from '@nestjs/config';
import { DEFAULT_SETTINGS } from '../../shared/contracts.js';

const dirs: string[] = [];
const saved = {
  first: process.env.OLLAMA_FIRST_BYTE_TIMEOUT_MS,
  idle: process.env.OLLAMA_IDLE_TIMEOUT_MS,
};

function makeService(): { service: OllamaService; activity: ActivityService; dataDir: string } {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-ollama-activity-'));
  dirs.push(dataDir);
  const activity = new ActivityService();
  const config = { get: (key: string, fallback?: unknown) => key === 'DATA_DIR' ? dataDir : fallback } as unknown as ConfigService;
  const service = new OllamaService(config, activity);
  service.onModuleInit();
  return { service, activity, dataDir };
}

function line(content: string, done = false): string {
  return `${JSON.stringify({ message: { content }, done })}\n`;
}

afterEach(() => {
  vi.unstubAllGlobals();
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  if (saved.first === undefined) delete process.env.OLLAMA_FIRST_BYTE_TIMEOUT_MS;
  else process.env.OLLAMA_FIRST_BYTE_TIMEOUT_MS = saved.first;
  if (saved.idle === undefined) delete process.env.OLLAMA_IDLE_TIMEOUT_MS;
  else process.env.OLLAMA_IDLE_TIMEOUT_MS = saved.idle;
});

it('publishes live request, token, and done activity and resets the idle timer on each chunk', async () => {
  process.env.OLLAMA_FIRST_BYTE_TIMEOUT_MS = '2000';
  process.env.OLLAMA_IDLE_TIMEOUT_MS = '1000';
  const chunks = [
    { delay: 0, content: 'Hel' },
    { delay: 260, content: 'lo' },
    { delay: 260, content: ' world' },
    { delay: 260, content: '' },
    { delay: 260, content: '' },
  ];
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      for (const chunk of chunks) {
        if (chunk.delay > 0) await new Promise((resolve) => setTimeout(resolve, chunk.delay));
        const done = chunk === chunks.at(-1);
        controller.enqueue(encoder.encode(done ? line('', true) : line(chunk.content)));
      }
      controller.close();
    },
  });
  const fetchMock = vi.fn(async () => new Response(stream, { status: 200, headers: { 'content-type': 'application/x-ndjson' } }));
  vi.stubGlobal('fetch', fetchMock);

  const { service, activity } = makeService();
  const text = await service.generateText({ settings: DEFAULT_SETTINGS, messages: [{ role: 'user', content: 'Say hello' }] });
  expect(text).toBe('Hello world');
  expect(fetchMock).toHaveBeenCalledTimes(1);

  const events = activity.history();
  expect(events[0]).toMatchObject({ kind: 'request', text: 'POST /api/chat', model: 'qwen3.5:9b:local', structured: false });
  expect(events.filter((event) => event.kind === 'token').map((event) => event.text)).toEqual(['Hel', 'lo', ' world']);
  expect(events.at(-1)).toMatchObject({ kind: 'done', outcome: 'complete' });
});

it('fails with a stalled message only when no output arrives for the idle timeout', async () => {
  process.env.OLLAMA_FIRST_BYTE_TIMEOUT_MS = '5000';
  process.env.OLLAMA_IDLE_TIMEOUT_MS = '60';
  const encoder = new TextEncoder();
  const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const signal = init?.signal as AbortSignal;
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(line('partial')));
        signal.addEventListener('abort', () => controller.error(signal.reason ?? new Error('aborted')), { once: true });
      },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
  });
  vi.stubGlobal('fetch', fetchMock);

  const { service, activity } = makeService();
  await expect(service.generateText({ settings: DEFAULT_SETTINGS, messages: [{ role: 'user', content: 'Stall' }] }))
    .rejects.toThrow(/Ollama stalled: no output for/);
  const last = activity.history().at(-1);
  expect(last).toMatchObject({ kind: 'error', outcome: 'error' });
  expect(last?.error).toMatch(/Ollama stalled/);
});
