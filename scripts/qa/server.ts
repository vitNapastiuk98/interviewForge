import { Test } from '@nestjs/testing';
import { AppModule } from '../../backend/dist/app.module.js';
import { ConfigService } from '@nestjs/config';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseService } from '../../backend/dist/database/database.service.js';
import { getSettings, saveGradedAttempt, saveSettings } from '../../backend/dist/db.js';
import { seedDatabase } from '../../backend/dist/seed.js';
import { configureApp } from '../../backend/dist/app.setup.js';

const base = {
  answer: 'Explain the engineering trade-off.', expectedKeyPoints: [{ id: 'core', text: 'Explain the reasoning', weight: 1 }],
  hints: ['Consider the trade-off.'], followUp: 'How would you measure it?', exercise: null,
};
const conceptual = { ...base, prompt: 'Why do React keys need to be stable?', answer: 'Keys identify list items between renders.' };
const coding = { ...base, prompt: 'Implement double(n).', exercise: {
  runtime: 'js', entryPoint: 'double', starterCode: 'function double(n) { return 0; }', fixture: '4',
  tests: [{ name: 'Fixture case', code: 'assertEqual(double(fixture), 8);' }],
} };
const domExercise = { ...coding, prompt: 'Style the button.', exercise: {
  runtime: 'dom', entryPoint: 'styleButton', starterCode: 'function styleButton() {}', fixture: '<button>Save</button>',
  tests: [{ name: 'Uses the browser document', code: 'styleButton(fixture); assertEqual(window.getComputedStyle(document.querySelector("button")).color, "rgb(0, 0, 255)");' }],
} };
const reactExercise = { ...coding, prompt: 'Render a named button.', exercise: {
  runtime: 'react', entryPoint: 'NamedButton', starterCode: 'function NamedButton() { return null; }', fixture: '<div id="root"></div>',
  tests: [{ name: 'Uses the name prop', code: 'const target = render(NamedButton, { name: "LedgerFlow" }); assertEqual(target.querySelector("button")?.textContent, "LedgerFlow");' }],
} };
const grade = { points: [{ id: 'core', status: 'met', evidence: 'Keys identify the same item', explanation: 'Explains stable identity.' }],
  followUp: 'What changes with index keys?', seniorAddition: 'Discuss retained component state.' };
const review = { quality: 'Clear entry point', complexity: 'Constant time', naming: 'Descriptive name', comments: [{ line: 1, message: 'Good entry point.' }] };
const design = { clarification: 'Confirm unread semantics', components: 'List and composer', dataFlow: 'Merge events by ID', state: 'Persist cursors',
  performance: 'Measure rendering', tradeoffs: 'Memory versus latency', staffPushback: 'Consider reconnects', followUp: ['How do you handle duplicate events?'] };

process.env.CAREERFORGE_AUTOPILOT_INTERVAL_MS ??= '0';
const dataDir = await mkdtemp(join(tmpdir(), 'careerforge-e2e-'));

const moduleFixture = await Test.createTestingModule({
  imports: [AppModule],
})
  .overrideProvider(ConfigService)
  .useValue({
    get: (key: string) => {
      if (key === 'DATA_DIR') return dataDir;
      return process.env[key];
    },
  })
  .compile();

const app = moduleFixture.createNestApplication();
configureApp(app);
await app.init();

const databaseService = app.get(DatabaseService);
const db = databaseService.getDb();

let cancelFixtureStarted = false;
const fake = createServer(async (request, reply) => {
  if (request.url === '/api/tags') { reply.end(JSON.stringify({ models: [{ name: 'fixture:local' }] })); return; }
  let body = '';
  for await (const chunk of request) body += String(chunk);
  if (body.includes('Cancel this design review') && !cancelFixtureStarted) {
    cancelFixtureStarted = true;
    reply.writeHead(200, { 'content-type': 'application/x-ndjson' });
    reply.write(`${JSON.stringify({ message: { content: '{' }, done: false })}\n`);
    return;
  }
  let value: unknown = [conceptual];
  if (body.includes('Review this code')) value = review;
  else if (body.includes('Target runtime: js')) value = [coding];
  else if (body.includes('Target runtime: dom')) value = [domExercise];
  else if (body.includes('Target runtime: react')) value = [reactExercise];
  else if (body.includes('Grade this answer')) value = grade;
  else if (body.includes('Review this design')) value = body.includes('Draft for failed feedback') ? {} : design;
  else if (body.includes('Sipwise') && body.includes('Frontend Developer') && body.includes('telecom web applications') && body.includes('LedgerFlow')) {
    value = [{ ...base, prompt: 'How did you handle LedgerFlow incident response?' }];
  }
  else if (body.includes('Markdown CV') || body.includes('tailored CV')) {
    value = '# Candidate\n\n## Summary\n\nFrontend developer with React and TypeScript experience.\n\n## Experience\n\n- Built accessible web applications.\n\n## Skills\n\n- React, TypeScript, CSS';
  }
  else if (body.includes('cover letter') || body.includes('Cover letter')) {
    value = 'Dear Hiring Manager, I am excited about the Frontend Developer role at Acme Corp. My experience with React and TypeScript aligns perfectly with your requirements. Best regards, Candidate';
  }
  const structured = body.includes('"format"');
  const content = structured ? JSON.stringify(value) : typeof value === 'string' ? value : JSON.stringify(value);
  reply.setHeader('content-type', 'application/x-ndjson');
  reply.end(`${JSON.stringify({ message: { content }, done: true })}\n`);
});

function stopModel() {
  return new Promise<void>((resolve, reject) => fake.close((error) => error ? reject(error) : resolve()));
}

try {
  await new Promise<void>((resolve, reject) => { fake.once('error', reject); fake.listen(0, '127.0.0.1', resolve); });
  const address = fake.address();
  if (!address || typeof address === 'string') throw new Error('Fixture model did not bind');
  saveSettings(db, { ...getSettings(db), baseUrl: `http://127.0.0.1:${address.port}`, model: 'fixture:local' });
  seedDatabase(db);
  db.prepare('DELETE FROM applications').run();
  const now = new Date().toISOString();
  const insertJob = db.prepare(`
    INSERT INTO job_listings (id, canonical_url, fingerprint, source, source_id, title, company, location_raw, work_mode, remote_regions_json,
      remote_evidence, description, tags_json, employment_type, salary, posted_at, first_seen_at, last_seen_at, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `);
  const seedJob = (job: { id: string; source: string; title: string; company: string; location: string; mode: string; regions: string[]; description: string; tags: string[] }) => {
    insertJob.run(job.id, `http://127.0.0.1:9/jobs/${job.id}`, job.id, job.source, job.id, job.title, job.company, job.location, job.mode,
      JSON.stringify(job.regions), job.location, job.description, JSON.stringify(job.tags), 'Full-Time', '', now, now, now, now, now);
  };
  seedJob({ id: 'job-angular-eu', source: 'jobicy', title: 'Angular Frontend Developer', company: 'EU Tech', location: 'Europe', mode: 'remote', regions: ['europe', 'eu'], description: 'Build Angular and TypeScript applications. Remote within Europe.', tags: ['angular', 'typescript'] });
  seedJob({ id: 'job-angular-us', source: 'remoteok', title: 'Angular Developer', company: 'US Corp', location: 'USA', mode: 'remote', regions: ['us'], description: 'Build Angular applications for a US-only team.', tags: ['angular'] });
  seedJob({ id: 'job-react-eu', source: 'workingnomads', title: 'React Developer', company: 'EU Startup', location: 'Europe', mode: 'remote', regions: ['europe'], description: 'Build React and TypeScript interfaces.', tags: ['react', 'typescript'] });
  seedJob({ id: 'job-angular-hybrid', source: 'jobicy', title: 'Hybrid Angular Developer', company: 'Italy Hybrid Co', location: 'Italy', mode: 'hybrid', regions: ['italy'], description: 'Hybrid Angular role in Italy.', tags: ['angular'] });
  if (process.env.CAREERFORGE_E2E_SEED_SCORES === '1') {
    saveGradedAttempt(db, { requestId: randomUUID(), answer: 'Fixture answer', hintCount: 0 }, 'sample-closures',
      { score: 3, points: [], missingKeyPoints: [], followUp: 'How would you fix it?', seniorAddition: 'Consider scope.' }, null);
  }
  const port = Number(process.env.CAREERFORGE_E2E_PORT ?? 47832);
  await app.listen(port, '127.0.0.1');
} catch (error) {
  await app.close();
  if (fake.listening) await stopModel();
  await rm(dataDir, { recursive: true, force: true });
  throw error;
}

async function close() {
  await app.close();
  await stopModel();
  await rm(dataDir, { recursive: true, force: true });
  console.log('Fixture app, model, and temporary data removed.');
}

process.once('SIGTERM', () => void close());
process.once('SIGINT', () => void close());
