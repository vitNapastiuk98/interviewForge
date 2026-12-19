import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, describe, afterEach } from 'vitest';
import { createTestApp } from '../helpers/nestjs-test.js';

describe('SSE streaming', () => {
  const dirs: string[] = [];
  
  afterEach(() => {
    dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  });

  it('streams result/error/done events', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-sse-'));
    dirs.push(dir);
    
    const { request, close } = await createTestApp({ dataDir: dir });
    
    try {
      const headers = { 'x-interviewforge': '1', 'content-type': 'application/json' };
      
      const response = await request
        .post('/api/stream')
        .set(headers)
        .send({})
        .expect(200)
        .expect('Content-Type', /text\/event-stream/);
      
      expect(response.text).toContain('event: token');
      expect(response.text).toContain('event: result');
      expect(response.text).toContain('event: done');
      
    } finally {
      await close();
    }
  });

  it('handles errors in stream', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-sse-'));
    dirs.push(dir);
    
    const { request, close } = await createTestApp({ dataDir: dir });
    
    try {
      const headers = { 'x-interviewforge': '1', 'content-type': 'application/json' };
      
      const response = await request
        .post('/api/failure')
        .set(headers)
        .send({})
        .expect(200);
      
      expect(response.text).toContain('event: error');
      expect(response.text).toContain('Test failure');
      expect(response.text).toContain('event: done');
      
    } finally {
      await close();
    }
  });
});
