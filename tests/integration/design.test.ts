import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createTestApp } from '../helpers/nestjs-test.js';

const response = { clarification: 'Confirm unread semantics', components: 'List and composer', dataFlow: 'Merge events by ID',
  state: 'Store cursors separately', performance: 'Measure render times', tradeoffs: 'Memory versus latency',
  staffPushback: 'What happens during reconnect?', followUp: ['How do you handle duplicate events?'] };
const headers = { 'x-interviewforge': '1', 'content-type': 'application/json' };

it('saves structured design turns, sends prior context, and reads them after restart', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-design-'));
  const calls: string[] = [];
  let { request, close } = await createTestApp({
    dataDir,
    ollamaMock: {
      generate: async (input) => {
        calls.push(JSON.stringify(input.messages));
        return { ok: true, data: response };
      },
    },
  });
  try {
    const choices = (await request.get('/api/design/scenarios')).body;
    expect(choices).toHaveLength(3);
    const created = await request.post('/api/design/sessions').set(headers).send(choices[0]);
    expect(created.status).toBe(201);
    const path = `/api/design/sessions/${created.body.id}`;
    const markdown = '**Messages**\n\n```mermaid\nflowchart LR\n A --> B\n```';
    for (const content of [markdown, 'Deduplicate by event ID']) {
      const result = await request.post(`${path}/messages`).set(headers).send({ content });
      expect(result.text).toContain('event: result');
      expect(result.text).not.toContain('event: error');
    }
    expect(calls[1]).toContain('Earlier turns');
    expect(calls[1]).toContain('flowchart LR');
    await close();
    
    const reopened = await createTestApp({
      dataDir,
      ollamaMock: {
        generate: async () => ({ ok: true, data: response }),
      },
    });
    request = reopened.request;
    close = reopened.close;
    const saved = (await request.get(path)).body;
    expect(saved.messages).toMatchObject([
      { role: 'user', content: markdown }, { role: 'assistant', feedback: response },
      { role: 'user', content: 'Deduplicate by event ID' }, { role: 'assistant', feedback: response },
    ]);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('saves a draft before inference and retries invalid feedback without duplicating the turn', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-design-retry-'));
  let path = '';
  let valid = false;
  const pendingStatuses: string[] = [];
  const { request, close } = await createTestApp({
    dataDir,
    ollamaMock: {
      generate: async () => {
        const saved = (await request.get(path)).body;
        pendingStatuses.push(saved.messages[0]?.status);
        return { ok: true, data: valid ? response : {} };
      },
    },
  });
  try {
    const created = await request.post('/api/design/sessions').set(headers).send({ title: 'Chat widget', brief: 'Discuss reconnects.' });
    expect(created.status).toBe(201);
    path = `/api/design/sessions/${created.body.id}`;
    const submit = (payload: object) => request.post(`${path}/messages`).set(headers).send(payload);
    const content = '**Save this draft.**';
    expect((await submit({ content })).text).toContain('Your design was saved without feedback.');
    expect(pendingStatuses).toEqual(['pending', 'pending']);
    const failed = (await request.get(path)).body.messages;
    expect(failed).toMatchObject([{ role: 'user', content, status: 'failed', feedback: null }]);
    valid = true;
    expect((await submit({ retryId: failed[0].id })).text).toContain('event: result');
    expect((await request.get(path)).body.messages).toMatchObject([
      { id: failed[0].id, role: 'user', content, status: 'complete' },
      { role: 'assistant', feedback: response, status: 'complete' },
    ]);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('retains the submitted design when the streaming client disconnects', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-design-cancel-'));
  const { request, app, close } = await createTestApp({
    dataDir,
    ollamaMock: {
      generate: async () => {
        return new Promise(() => {});
      },
    },
  });
  const abort = new AbortController();
  try {
    const created = await request.post('/api/design/sessions').set(headers).send({ title: 'Feed', brief: 'Design a feed.' });
    expect(created.status).toBe(201);
    const path = `/api/design/sessions/${created.body.id}`;
    const server = app.getHttpServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const origin = `http://127.0.0.1:${port}`;
    const content = 'Use a stable cursor.';
    const stream = await fetch(`${origin}${path}/messages`, {
      method: 'POST', headers, body: JSON.stringify({ content }), signal: abort.signal,
    });
    expect(stream.headers.get('content-type')).toContain('text/event-stream');
    expect((await request.get(path)).body.messages).toMatchObject([{ role: 'user', content, status: 'pending' }]);
    abort.abort();
    await expect.poll(async () => (await request.get(path)).body.messages).toMatchObject([
      { role: 'user', content, status: 'failed', feedback: null },
    ]);
  } finally {
    abort.abort();
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
