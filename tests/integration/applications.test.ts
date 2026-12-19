import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createTestApp } from '../helpers/nestjs-test.js';

const headers = { 'x-interviewforge': '1', 'content-type': 'application/json' };
const coverLetter = 'Dear Hiring Manager,\n\nI am excited about the Frontend Developer role at Acme Corp. My experience with React and TypeScript aligns perfectly with your requirements.\n\nBest regards,\nCandidate';
const jobHtml = '<html><head><title>Frontend Developer - Acme</title><meta property="og:site_name" content="Acme"></head><body><h1>Frontend Developer</h1><p>Build React apps with TypeScript.</p></body></html>';

function stubJobPage() {
  const fetchMock = vi.fn(async () => new Response(jobHtml, { status: 200, headers: { 'content-type': 'text/html' } }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

it('creates an application with files and job link, generates a cover letter, and retrieves it', async () => {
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

    const generate = await request
      .post(`/api/applications/${id}/generate`)
      .set(headers)
      .send({});
    expect(generate.text).toContain('event: result');
    expect(generate.text).toContain(JSON.stringify(coverLetter));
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
    await request.post(`/api/applications/${firstId}/generate`).set(headers).send({});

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
    expect(blocked.text).toContain('event: error');
    expect(blocked.text).toContain('already accepted');

    const second = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: 'https://jobs.example.test/second', files: [{ name: 'cv.txt', text: 'TypeScript expert.' }], userInput: '' });
    const secondId = second.body.id;
    await request.post(`/api/applications/${secondId}/generate`).set(headers).send({});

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

    await request
      .post(`/api/applications/${id}/generate`)
      .set(headers)
      .send({ model: 'custom-model:latest' });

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
    const unreachableResult = await request.post(`/api/applications/${unreachable.body.id}/generate`).set(headers).send({});
    expect(unreachableResult.text).toContain('event: warning');
    expect(unreachableResult.text).toContain('event: result');

    const privateApp = await request
      .post('/api/applications')
      .set(headers)
      .send({ jobUrl: 'http://127.0.0.1:11434/private', files: [{ name: 'cv.txt', text: 'Skills.' }], userInput: '' });
    fetchMock.mockClear();
    const privateResult = await request.post(`/api/applications/${privateApp.body.id}/generate`).set(headers).send({});
    expect(privateResult.text).toContain('event: warning');
    expect(privateResult.text).toContain('public website');
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
