import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createTestApp } from '../helpers/nestjs-test.js';

const headers = { 'x-interviewforge': '1', 'content-type': 'application/json' };

it('renames, archives, and restores topics and subtopics without deleting history', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-topics-'));
  const { request, db, close } = await createTestApp({ dataDir });
  try {
    const created = await request.post('/api/topics').set(headers).send({ name: 'Frontend', weight: 10 });
    expect(created.status).toBe(201);
    const id = created.body.id;

    const child = await request
      .post(`/api/topics/${id}/subtopics`)
      .set(headers)
      .send({ name: 'React', weight: 5 });
    expect(child.status).toBe(201);

    db.prepare(`INSERT INTO questions (id, type, difficulty, topic_id, topic_snapshot_json, prompt, expected_key_points_json, answer, hints_json, follow_up, exercise_json, created_at)
      VALUES ('history-question', 'conceptual', 'easy', ?, '{"name":"Frontend","subtopics":[]}', 'prompt', '[{"id":"kp","text":"key point","weight":1}]', 'answer', '["hint"]', 'follow-up', NULL, '2026-12-19T00:00:00.000Z')`).run(id);

    const renamed = await request.patch(`/api/topics/${id}`).set(headers).send({ name: 'Frontend engineering', weight: 20 });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ name: 'Frontend engineering', weight: 20 });

    const patchedChild = await request.patch(`/api/subtopics/${child.body.id}`).set(headers).send({ name: 'React 19', weight: 8 });
    expect(patchedChild.status).toBe(200);
    expect(patchedChild.body).toMatchObject({ name: 'React 19', weight: 8, topicId: id });

    const removedChild = await request.delete(`/api/subtopics/${child.body.id}`).set(headers).send({});
    expect(removedChild.status).toBe(204);
    expect((await request.get('/api/topics')).body[0].subtopics).toEqual([]);

    const restoredChild = await request.post(`/api/topics/${id}/subtopics`).set(headers).send({ name: 'React 19', weight: 8 });
    expect(restoredChild.status).toBe(201);
    expect(restoredChild.body.id).toBe(child.body.id);

    const archived = await request.delete(`/api/topics/${id}`).set(headers).send({});
    expect(archived.status).toBe(204);
    expect((await request.get('/api/topics')).body.find((topic: { id: string }) => topic.id === id)).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS n FROM questions WHERE topic_id = ?').get(id)).toEqual({ n: 1 });

    expect((await request.patch(`/api/topics/${id}`).set(headers).send({ name: 'Gone' })).status).toBe(404);
    expect((await request.delete('/api/subtopics/does-not-exist').set(headers).send({})).status).toBe(404);

    const restored = await request.post('/api/topics').set(headers).send({ name: 'Frontend engineering', weight: 20 });
    expect(restored.status).toBe(201);
    expect(restored.body.id).toBe(id);
    expect((await request.get('/api/topics')).body[0].subtopics).toHaveLength(1);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
