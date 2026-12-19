import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createTestApp } from '../helpers/nestjs-test.js';
import { getSettings, saveSettings } from '../../backend/src/db.js';
import { seedDatabase } from '../../backend/src/seed.js';
import { OllamaService } from '../../backend/src/ollama/ollama.service.js';

it.skipIf(process.env.SKIP_OLLAMA_SMOKE === '1')('streams a question from real local Ollama and reads it back', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-real-ollama-'));
  const { app, db, request, close } = await createTestApp({ dataDir });
  try {
    const ollama = app.get(OllamaService);
    const settings = getSettings(db);
    const models = await ollama.models(settings);
    const model = process.env.OLLAMA_SMOKE_MODEL ?? settings.model;
    if (!models.some(({ name }) => name === model)) throw new Error(`Local model ${model} is missing; pull it or set OLLAMA_SMOKE_MODEL to an installed model.`);
    saveSettings(db, { ...settings, model, temperature: 0 });
    seedDatabase(db);
    const result = await request
      .post('/api/questions/generate')
      .set('x-interviewforge', '1')
      .send({ type: 'conceptual', topicId: 'js-fundamentals', difficulty: 'easy', count: 1 });
    expect(result.status).toBe(200);
    const events = result.text.split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice(6)));
    const event = events.find((entry) => entry.type === 'result');
    expect(event, result.text.slice(-3000)).toBeDefined();
    const [{ id, prompt }] = event.payload;
    expect(prompt).toBeTruthy();
    const persisted = await request.get(`/api/questions/${id}`);
    expect(persisted.status).toBe(200);
    expect(persisted.body).toMatchObject({ id, prompt, topicId: 'js-fundamentals' });
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
}, 370_000);
