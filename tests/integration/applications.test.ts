import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type supertest from 'supertest';
import type { JobDetail } from '../../shared/contracts.js';
import { createTestApp } from '../helpers/nestjs-test.js';

const headers = { 'x-interviewforge': '1', 'content-type': 'application/json' };
type RequestClient = ReturnType<typeof supertest>;
const coverLetter = 'Dear Hiring Manager,\n\nI am excited about the Frontend Developer role at Acme Corp. My experience with React and TypeScript aligns perfectly with your requirements.\n\nBest regards,\nCandidate';
const jobHtml = '<html><head><title>Frontend Developer - Acme</title><meta property="og:site_name" content="Acme"></head><body><h1>Frontend Developer</h1><p>Build React apps with TypeScript.</p></body></html>';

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

it('creates an application with files and job link, generates a cover letter as a job, and retrieves it', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-applications-'));
  const fetchMock = stubJobPage();
  const { request, close } = await createTestApp({
    dataDir,
    ollamaMock: {
      generateText: async () => coverLetter,
    },
  });
  try {
    const list = await request.get('/api/applications');
    expect(list.body).toHaveLength(0);

    const created = await request
      .post('/api/applications')
      .set(headers)
      .send({
        jobUrl: 'https://jobs.example.test/job',
        files: [{ name: 'cv.txt', text: 'Frontend Developer with 5 years React experience.' }],
        userInput: 'Emphasize React skills',
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      jobUrl: 'https://jobs.example.test/job',
      files: [{ name: 'cv.txt', text: 'Frontend Developer with 5 years React experience.' }],
    });
    const id = created.body.id;

    const job = await startJob(request, `/api/applications/${id}/generate`);
    expect(job.status).toBe('completed');
    expect(job.kind).toBe('cover-letter');
    expect(jobEvents(job, 'result')[0].payload).toBe(coverLetter);
    expect(jobEvents(job, 'done')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const retrieved = await request.get(`/api/applications/${id}`);
    expect(retrieved.body).toMatchObject({
      id,
      coverLetter,
      draftLetter: coverLetter,
      jobUrl: 'https://jobs.example.test/job',
      jobTitle: 'Frontend Developer - Acme',
      company: 'Acme',
      successful: false,
      acceptedAt: null,
    });
    expect(retrieved.body.jobDescription).toContain('Build React apps with TypeScript.');
    expect(retrieved.body.files).toHaveLength(1);

    const all = await request.get('/api/applications');
    expect(all.body).toHaveLength(1);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('learns from accepted revisions when generating a new cover letter', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-applications-learning-'));
  stubJobPage();
  const calls: string[] = [];
  const { request, close } = await createTestApp({
    dataDir,
    ollamaMock: {
      generateText: async (input) => {
        calls.push(JSON.stringify(input.messages));
        return coverLetter;
      },
    },
  });
  try {
    const first = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: 'https://jobs.example.test/first', files: [{ name: 'cv.txt', text: 'React expert with hooks experience.' }], userInput: '' });
    const firstId = first.body.id;
    await startJob(request, `/api/applications/${firstId}/generate`);

    const edited = 'Dear Hiring Manager,\n\nShort edited final letter that leads with React hooks.\n';
    const accepted = await request
      .patch(`/api/applications/${firstId}`)
      .set(headers)
      .send({ coverLetter: edited, successful: true, revisionNotes: 'Emphasized React hooks experience and shortened the intro.' });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({
      coverLetter: edited,
      draftLetter: coverLetter,
      successful: true,
      revisionNotes: 'Emphasized React hooks experience and shortened the intro.',
    });
    expect(accepted.body.acceptedAt).toEqual(expect.any(String));

    const blocked = await request
      .post(`/api/applications/${firstId}/generate`)
      .set(headers)
      .send({});
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toContain('already accepted');

    const second = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: 'https://jobs.example.test/second', files: [{ name: 'cv.txt', text: 'TypeScript expert.' }], userInput: '' });
    const secondId = second.body.id;
    await startJob(request, `/api/applications/${secondId}/generate`);

    expect(calls[1]).toContain('Emphasized React hooks experience and shortened the intro.');
    expect(calls[1]).toContain('Short edited final letter that leads with React hooks.');
    expect(calls[1]).toContain('+ Short edited final letter that leads with React hooks.');
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('validates required fields when creating an application', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-applications-validation-'));
  const { request, close } = await createTestApp({ dataDir });
  try {
    const result = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: '', cvFileName: '', cvText: '', userInput: '' });
    expect(result.status).toBe(400);
    expect(result.body).toHaveProperty('error');
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('uses selected model when generating cover letter', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-applications-model-'));
  stubJobPage();
  const models: string[] = [];
  const { request, close } = await createTestApp({
    dataDir,
    ollamaMock: {
      generateText: async (input) => {
        models.push(input.settings.model);
        return 'Test cover letter';
      },
    },
  });
  try {
    const created = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: 'https://jobs.example.test/job', files: [{ name: 'cv.txt', text: 'Developer skills.' }], userInput: '' });
    const id = created.body.id;

    await startJob(request, `/api/applications/${id}/generate`, { model: 'custom-model:latest' });

    expect(models[0]).toBe('custom-model:latest:local');
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('accepts large multi-file payloads', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-applications-large-'));
  const { request, close } = await createTestApp({ dataDir });
  try {
    const files = Array.from({ length: 8 }, (_, index) => ({ name: `file-${index}.txt`, text: 'x'.repeat(20_000) }));
    const created = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: 'https://jobs.example.test/big', files, userInput: 'notes' });
    expect(created.status).toBe(201);
    expect(created.body.files).toHaveLength(8);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('warns when the job link is unreadable or private and still generates', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-applications-link-'));
  const fetchMock = vi.fn(async () => { throw new Error('getaddrinfo ENOTFOUND'); });
  vi.stubGlobal('fetch', fetchMock);
  const { request, close } = await createTestApp({
    dataDir,
    ollamaMock: { generateText: async () => coverLetter },
  });
  try {
    const unreachable = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: 'https://jobs.example.test/unreachable', files: [{ name: 'cv.txt', text: 'Skills.' }], userInput: 'Frontend role' });
    const unreachableJob = await startJob(request, `/api/applications/${unreachable.body.id}/generate`);
    expect(jobEvents(unreachableJob, 'warning')).toHaveLength(1);
    expect(jobEvents(unreachableJob, 'result')).toHaveLength(1);

    const privateApp = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: 'http://127.0.0.1:11434/private', files: [{ name: 'cv.txt', text: 'Skills.' }], userInput: '' });
    fetchMock.mockClear();
    const privateJob = await startJob(request, `/api/applications/${privateApp.body.id}/generate`);
    expect((jobEvents(privateJob, 'warning')[0].payload as { warning: string }).warning).toContain('public website');
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('runs generation as a cancelable background job that can be reattached', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-applications-cancel-'));
  stubJobPage();
  const { request, close } = await createTestApp({
    dataDir,
    ollamaMock: {
      generateText: (input) => new Promise((_resolve, reject) => {
        input.signal?.addEventListener('abort', () => reject(new Error('Canceled')), { once: true });
      }),
    },
  });
  try {
    const created = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: 'https://jobs.example.test/cancel', files: [{ name: 'cv.txt', text: 'Skills.' }], userInput: '' });
    const id = created.body.id;
    const started = await request.post(`/api/applications/${id}/generate`).set(headers).send({});
    expect(started.status).toBe(202);
    const jobId = started.body.jobId;

    const active = await request.get(`/api/jobs?kind=cover-letter&targetId=${id}&status=running`);
    expect(active.body).toMatchObject([{ id: jobId, status: 'running' }]);

    const canceled = await request.post(`/api/jobs/${jobId}/cancel`).set(headers).send({});
    expect(canceled.status).toBe(200);
    const finished = await waitForJob(request, jobId);
    expect(finished.status).toBe('canceled');

    const replay = await request.get(`/api/jobs/${jobId}/events`).set(headers);
    expect(replay.status).toBe(200);
    expect(replay.text).toContain('event: done');
    expect(replay.text).toContain('"status":"canceled"');
    expect((await request.get('/api/jobs/missing')).status).toBe(404);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
