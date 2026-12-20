import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type supertest from 'supertest';
import type { JobDetail } from '../../shared/contracts.js';
import { createTestApp } from '../helpers/nestjs-test.js';

const headers = { 'x-interviewforge': '1', 'content-type': 'application/json' };
type RequestClient = ReturnType<typeof supertest>;
const cvContent = '# Candidate\n\n## Summary\n\nFrontend developer with React and TypeScript experience.';
const jobHtml = '<html><head><title>Senior Frontend - Acme</title></head><body><p>Build accessible React applications and own performance.</p></body></html>';

function stubJobPage() {
  const fetchMock = vi.fn(async () => new Response(jobHtml, { status: 200, headers: { 'content-type': 'text/html' } }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function waitForJob(request: RequestClient, jobId: string): Promise<JobDetail> {
  for (let attempt = 0; attempt < 300; attempt++) {
    const response = await request.get(`/api/jobs/${jobId}`);
    expect(response.status).toBe(200);
    const body = response.body as JobDetail;
    if (body.status !== 'running') return body;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Job ${jobId} did not finish`);
}

async function startJob(request: RequestClient, path: string, body: Record<string, unknown> = {}): Promise<JobDetail> {
  const started = await request.post(path).set(headers).send(body);
  expect(started.status).toBe(202);
  return waitForJob(request, (started.body as { jobId: string }).jobId);
}

function jobEvents(job: JobDetail, type: string) {
  return job.events.filter((event) => event.type === type);
}

afterEach(() => vi.unstubAllGlobals());

it('creates a CV, generates it from files and a job link, and retrieves it', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-cv-'));
  const fetchMock = stubJobPage();
  const { request, close } = await createTestApp({
    dataDir,
    ollamaMock: { generateText: async () => cvContent },
  });
  try {
    expect((await request.get('/api/cv')).body).toEqual([]);

    const created = await request
      .post('/api/cv')
      .set(headers)
      .send({
        title: 'Senior Frontend Developer',
        jobUrl: 'https://jobs.example.test/senior-frontend',
        files: [{ name: 'cv.pdf.txt', text: 'Ten years of React and TypeScript.' }],
        userInput: 'Highlight accessibility work.',
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      title: 'Senior Frontend Developer',
      jobUrl: 'https://jobs.example.test/senior-frontend',
      files: [{ name: 'cv.pdf.txt', text: 'Ten years of React and TypeScript.' }],
      content: '',
      successful: false,
    });
    const id = created.body.id;

    const job = await startJob(request, `/api/cv/${id}/generate`);
    expect(job.status).toBe('completed');
    expect(jobEvents(job, 'result')[0].payload).toBe(cvContent);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const retrieved = await request.get(`/api/cv/${id}`);
    expect(retrieved.body).toMatchObject({
      id,
      content: cvContent,
      draftContent: cvContent,
      jobDescription: expect.stringContaining('Build accessible React applications'),
    });
    expect((await request.get('/api/cv')).body).toHaveLength(1);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('learns from accepted CV revisions and blocks regenerating an accepted CV', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-cv-learning-'));
  stubJobPage();
  const calls: string[] = [];
  const { request, close } = await createTestApp({
    dataDir,
    ollamaMock: {
      generateText: async (input) => {
        calls.push(JSON.stringify(input.messages));
        return cvContent;
      },
    },
  });
  try {
    const first = await request
      .post('/api/cv')
      .set(headers)
      .send({ title: 'Frontend Developer', jobUrl: 'https://jobs.example.test/one', files: [{ name: 'cv.txt', text: 'React and CSS.' }], userInput: '' });
    const firstId = first.body.id;
    await startJob(request, `/api/cv/${firstId}/generate`);

    const edited = '# Candidate\n\n## Experience\n\n- Led accessibility audits and cut bundle size by 30%.';
    const accepted = await request
      .patch(`/api/cv/${firstId}`)
      .set(headers)
      .send({ content: edited, successful: true, revisionNotes: 'Moved experience first and added measurable impact.' });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({
      content: edited,
      draftContent: cvContent,
      successful: true,
      revisionNotes: 'Moved experience first and added measurable impact.',
    });
    expect(accepted.body.acceptedAt).toEqual(expect.any(String));

    const blocked = await request.post(`/api/cv/${firstId}/generate`).set(headers).send({});
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toContain('already accepted');

    const second = await request
      .post('/api/cv')
      .set(headers)
      .send({ title: 'Frontend Developer', jobUrl: 'https://jobs.example.test/two', files: [{ name: 'cv.txt', text: 'React and CSS.' }], userInput: '' });
    await startJob(request, `/api/cv/${second.body.id}/generate`);

    expect(calls[1]).toContain('Moved experience first and added measurable impact.');
    expect(calls[1]).toContain('Led accessibility audits and cut bundle size by 30%.');
    expect(calls[1]).toContain('+ - Led accessibility audits and cut bundle size by 30%.');
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('validates CV inputs, deletes a CV, and reports unknown ids', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-cv-validation-'));
  const { request, close } = await createTestApp({ dataDir });
  try {
    const invalid = await request
      .post('/api/cv')
      .set(headers)
      .send({ jobUrl: 'ftp://jobs.example.test/job', files: [] });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toHaveProperty('error');

    const missing = await request.get('/api/cv/does-not-exist');
    expect(missing.status).toBe(404);
    expect(missing.body).toHaveProperty('error');

    const created = await request
      .post('/api/cv')
      .set(headers)
      .send({ title: 'CV', files: [{ name: 'cv.txt', text: 'Experience.' }] });
    expect(created.status).toBe(201);
    const deleted = await request.delete(`/api/cv/${created.body.id}`).set(headers).send({});
    expect(deleted.status).toBe(204);
    expect((await request.get('/api/cv')).body).toEqual([]);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
