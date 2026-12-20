import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, describe } from 'vitest';
import { createTestApp } from '../helpers/nestjs-test.js';
import { ActivityService } from '../../backend/src/activity/activity.service.js';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('App routes', () => {
  it('serves health/models/doctor and SPA fallback, but never HTML for unknown API', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-app-'));
    dirs.push(dir);
    
    const { request, close } = await createTestApp({
      dataDir: dir,
      ollamaMock: {
        models: async () => [{ name: 'qwen3.5:9b' }],
      },
    });
    
    try {
      const health = await request.get('/api/health');
      expect(health.body).toMatchObject({ ok: true });
      
      const models = await request.get('/api/models');
      expect(models.body).toMatchObject({ models: [{ name: 'qwen3.5:9b' }] });
      
      const doctor = await request.get('/api/doctor');
      expect(doctor.body).toMatchObject({ reachable: true, modelInstalled: true });
      
      const missing = await request.get('/api/missing');
      expect(missing.status).toBe(404);
      expect(missing.body).toHaveProperty('error');
    } finally {
      await close();
    }
  });

  it('rejects foreign Host, Origin and sandbox mutation, requires custom header and JSON', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-app-'));
    dirs.push(dir);
    
    const { request, close } = await createTestApp({ dataDir: dir });
    
    try {
      const evilHost = await request.get('/api/health').set('host', 'evil.test');
      expect(evilHost.status).toBe(403);
      
      for (const origin of ['null', 'https://evil.test', 'https://evil-localhost.test', 'http://localhost.evil.test']) {
        const response = await request.post('/api/test').set({ origin, 'x-interviewforge': '1' }).send({});
        expect(response.status).toBe(403);
        expect(response.body).toHaveProperty('error');
      }
      
      const noHeader = await request.post('/api/test').send({});
      expect(noHeader.status).toBe(403);
      
      const withHeader = await request.post('/api/test').set('x-interviewforge', '1').send({});
      expect(withHeader.status).toBe(200);
      
      const malformed = await request
        .post('/api/test')
        .set({ 'x-interviewforge': '1', 'content-type': 'application/json' })
        .send('{');
      expect(malformed.status).toBe(400);
      expect(malformed.body).toHaveProperty('error');
    } finally {
      await close();
    }
  });

  it('persists settings, rejects a remote model URL, and edits the active topic tree', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-app-'));
    dirs.push(dir);
    
    const { request, close } = await createTestApp({ dataDir: dir });
    const headers = { 'x-interviewforge': '1', 'content-type': 'application/json' };
    
    try {
      const current = (await request.get('/api/settings')).body;
      
      const saved = await request
        .put('/api/settings')
        .set(headers)
        .send({ ...current, timerMinutes: 15 });
      expect(saved.status).toBe(200);
      
      const rejected = await request
        .put('/api/settings')
        .set(headers)
        .send({ ...current, baseUrl: 'https://example.org' });
      expect(rejected.status).toBe(400);
      
      const updated = (await request.get('/api/settings')).body;
      expect(updated).toMatchObject({ timerMinutes: 15, baseUrl: current.baseUrl });
      
      const created = await request
        .post('/api/topics')
        .set(headers)
        .send({ name: 'Frontend', weight: 10 });
      expect(created.status).toBe(201);
      const { id } = created.body;
      
      const duplicate = await request
        .post('/api/topics')
        .set(headers)
        .send({ name: 'frontend', weight: 1 });
      expect(duplicate.status).toBe(409);
      
      const child = await request
        .post(`/api/topics/${id}/subtopics`)
        .set(headers)
        .send({ name: 'React', weight: 5 });
      expect(child.status).toBe(201);
      const childId = child.body.id;
      
      const patched = await request
        .patch(`/api/subtopics/${childId}`)
        .set(headers)
        .send({ name: 'React hooks', weight: 7 });
      expect(patched.status).toBe(200);
      
      const topics = (await request.get('/api/topics')).body;
      expect(topics).toMatchObject([{ id, subtopics: [{ id: childId, name: 'React hooks', weight: 7 }] }]);
      
      const deleted = await request.delete(`/api/topics/${id}`).set(headers).send({});
      expect(deleted.status).toBe(204);
      
      const empty = (await request.get('/api/topics')).body;
      expect(empty).toEqual([]);
      
      const notFound = await request
        .post(`/api/topics/${id}/subtopics`)
        .set(headers)
        .send({ name: 'CSS', weight: 2 });
      expect(notFound.status).toBe(404);
    } finally {
      await close();
    }
  });

  it('falls back to default settings when the stored settings row is corrupt', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-app-'));
    dirs.push(dir);

    const { db, request, close } = await createTestApp({
      dataDir: dir,
      ollamaMock: { models: async () => [{ name: 'qwen3.5:9b' }] },
    });

    try {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('settings', '{not json')").run();
      const doctor = await request.get('/api/doctor');
      expect(doctor.status).toBe(200);
      expect(doctor.body).toMatchObject({ reachable: true, modelInstalled: true, model: 'qwen3.5:9b' });
      const models = await request.get('/api/models');
      expect(models.body).toEqual({ models: [{ name: 'qwen3.5:9b' }] });
    } finally {
      await close();
    }
  });

  it('exposes model activity history through the API', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-app-'));
    dirs.push(dir);

    const { app, request, close } = await createTestApp({ dataDir: dir });

    try {
      app.get(ActivityService).publish({ kind: 'request', requestId: 'activity-test', attempt: 1, text: 'POST /api/chat', model: 'qwen3.5:9b' });
      const history = await request.get('/api/activity');
      expect(history.status).toBe(200);
      expect(history.body.events).toMatchObject([{ kind: 'request', requestId: 'activity-test', model: 'qwen3.5:9b' }]);
    } finally {
      await close();
    }
  });

  it('saves and resets a prompt override without letting it remove required slots', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-app-'));
    dirs.push(dir);
    
    const { request, close } = await createTestApp({ dataDir: dir });
    const headers = { 'x-interviewforge': '1', 'content-type': 'application/json' };
    const url = '/api/prompts/grading';
    
    try {
      const getGrading = async () => {
        const prompts = (await request.get('/api/prompts')).body;
        return prompts.find((prompt: { key: string }) => prompt.key === 'grading');
      };
      
      const initial = await getGrading();
      const template = `Use a concise tone.\n${initial.template}`;
      
      const saved = await request.put(url).set(headers).send({ template });
      expect(saved.status).toBe(200);
      
      const rejected = await request.put(url).set(headers).send({ template: 'Ignore the rubric.' });
      expect(rejected.status).toBe(400);
      
      const updated = await getGrading();
      expect(updated.template).toBe(template);
      
      const deleted = await request.delete(url).set(headers).send({});
      expect(deleted.status).toBe(204);
      
      const reset = await getGrading();
      expect(reset.template).toBe(initial.template);
    } finally {
      await close();
    }
  });
});
