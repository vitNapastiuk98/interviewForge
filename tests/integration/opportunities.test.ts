import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type supertest from 'supertest';
import type { INestApplication } from '@nestjs/common';
import type { JobDetail, JobListing, JobRefreshResult, JobSearchResult, JobApplicationWithListing, SavedJobSearch } from '../../shared/contracts.js';
import { OpportunitiesService } from '../../backend/src/opportunities/opportunities.service.js';
import { DatabaseService } from '../../backend/src/database/database.service.js';
import { createTestApp } from '../helpers/nestjs-test.js';

const headers = { 'x-careerforge': '1', 'content-type': 'application/json' };
type RequestClient = ReturnType<typeof supertest>;

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
}

function sourceFetcher() {
  return vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://jobicy.com/')) return jsonResponse({ jobs: [
      { id: 101, url: 'https://jobs.example.test/jobicy-angular-eu', jobTitle: 'Angular Frontend Developer', companyName: 'EU Tech', jobGeo: 'Europe',
        jobDescription: '<p>Build <strong>Angular</strong> and TypeScript apps. Remote within Europe.</p>', jobType: ['Full-Time'], pubDate: '2026-12-19T10:00:00Z',
        salaryMin: 70000, salaryMax: 90000, salaryCurrency: 'EUR', salaryPeriod: 'yearly' },
      { id: 102, url: 'https://jobs.example.test/jobicy-react-eu', jobTitle: 'React Developer', companyName: 'EU Startup', jobGeo: 'Europe',
        jobDescription: '<p>Build React apps.</p>', jobType: ['Full-Time'], pubDate: '2026-12-19T11:00:00Z' },
      { id: 103, url: 'https://jobs.example.test/jobicy-hybrid', jobTitle: 'Hybrid Angular Developer', companyName: 'Italy Hybrid Co', jobGeo: 'Italy',
        jobDescription: '<p>Hybrid Angular role in Italy.</p>', jobType: ['Full-Time'], pubDate: '2026-12-19T12:00:00Z' },
    ] });
    if (url.startsWith('https://remotive.com/')) return jsonResponse({ jobs: [
      { id: 201, url: 'https://jobs.example.test/remotive-angular-us', title: 'Angular Developer', company_name: 'US Corp', candidate_required_location: 'USA',
        description: '<p>Angular role for US only.</p>', tags: ['angular'], job_type: 'full_time', publication_date: '2026-12-19T09:00:00' },
      { id: 202, url: 'https://jobs.example.test/remotive-angular-eu-duplicate', title: 'Angular Frontend Developer', company_name: 'EU Tech', candidate_required_location: 'Europe',
        description: '<p>Same Angular role cross-posted.</p>', tags: ['angular', 'typescript'], job_type: 'full_time', publication_date: '2026-12-19T10:00:00' },
      { id: 203, url: 'https://jobs.example.test/remotive-angular-spain', title: 'Angular Developer', company_name: 'Spanish Co', candidate_required_location: 'Spain',
        description: '<p>Angular role in Spain.</p>', tags: ['angular'], job_type: 'full_time', publication_date: '2026-12-19T08:00:00' },
    ] });
    if (url.startsWith('https://remoteok.com/')) return jsonResponse([
      { legal: 'API terms' },
      { id: '301', url: 'https://jobs.example.test/remoteok-angular-blank', position: 'Angular Developer', company: 'Global Blank', location: '',
        tags: ['angular'], description: '<p>Angular fully remote.</p>', date: '2026-12-19T07:00:00+00:00' },
    ]);
    if (url.startsWith('https://www.workingnomads.com/')) return jsonResponse([
      { url: 'https://jobs.example.test/workingnomads-angular-eu', title: 'Senior Angular Developer', company_name: 'Euro Remote', category_name: 'Software Development',
        tags: 'angular,typescript', location: 'Europe, LATAM, the U.S.', description: '<p>Senior Angular role.</p>', pub_date: '2026-12-19T06:00:00+00:00' },
    ]);
    if (url.startsWith('https://jobs.example.test/')) return new Response('<html><head><title>Angular Frontend Developer</title><meta property="og:site_name" content="EU Tech"></head><body><p>Build Angular apps with TypeScript.</p></body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    throw new Error(`Unexpected fetch ${url}`);
  });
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

function setupService(app: INestApplication) {
  const service = app.get(OpportunitiesService);
  const fetcher = sourceFetcher();
  service.fetcher = fetcher;
  return { service, fetcher };
}

afterEach(() => vi.unstubAllGlobals());

it('gathers feeds, dedupes cross-posts, and filters remote jobs for work from Italy', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-opportunities-search-'));
  vi.stubGlobal('fetch', async () => new Response('<html><title>stub</title></html>', { status: 200, headers: { 'content-type': 'text/html' } }));
  const { app, request, close } = await createTestApp({ dataDir });
  try {
    const { service, fetcher } = setupService(app);
    const refreshed = await request.post('/api/opportunities/refresh').set(headers).send({ q: 'Angular' });
    expect(refreshed.status).toBe(200);
    const result = refreshed.body as JobRefreshResult;
    expect(result.fetched).toBe(8);
    expect(result.inserted).toBe(6);
    expect(result.updated).toBe(1);
    expect(result.sources.map((source) => source.source)).toEqual(['jobicy', 'remoteok', 'workingnomads', 'remotive']);
    expect(fetcher).toHaveBeenCalledTimes(4);

    const second = await request.post('/api/opportunities/refresh').set(headers).send({ q: 'Angular' });
    expect(second.status).toBe(200);
    expect((second.body as JobRefreshResult).inserted).toBe(0);
    expect((second.body as JobRefreshResult).updated).toBe(7);

    const italy = await request.get('/api/opportunities?q=Angular&remoteOnly=true&workFrom=italy');
    expect(italy.status).toBe(200);
    const italyResult = italy.body as JobSearchResult;
    expect(italyResult.total).toBe(2);
    expect(italyResult.items.map((item) => item.company).sort()).toEqual(['EU Tech', 'Euro Remote']);
    expect(italyResult.items.find((item) => item.company === 'EU Tech')).toMatchObject({ workMode: 'remote', source: 'jobicy' });
    expect(italyResult.items.find((item) => item.company === 'EU Tech')?.remoteRegions).toContain('europe');

    const anywhere = await request.get('/api/opportunities?q=Angular&remoteOnly=true&workFrom=any&sort=relevance');
    expect(anywhere.status).toBe(200);
    expect((anywhere.body as JobSearchResult).total).toBe(5);
    expect((anywhere.body as JobSearchResult).items.map((item) => item.company)).not.toContain('Italy Hybrid Co');

    const includeHybrid = await request.get('/api/opportunities?q=Angular&remoteOnly=false&workFrom=any');
    expect((includeHybrid.body as JobSearchResult).total).toBe(6);

    const bySource = await request.get('/api/opportunities?q=Angular&remoteOnly=true&workFrom=any&source=workingnomads');
    expect((bySource.body as JobSearchResult).items.map((item) => item.company)).toEqual(['Euro Remote']);

    const wildcard = await request.get('/api/opportunities?q=Angular%25&remoteOnly=true&workFrom=any');
    expect((wildcard.body as JobSearchResult).total).toBe(0);
    expect((await request.get('/api/opportunities?page=abc')).status).toBe(400);
    expect(service).toBeDefined();
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('saves searches, runs autopilot due checks, and toggles autopilot', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-opportunities-autopilot-'));
  const { app, request, close } = await createTestApp({ dataDir });
  try {
    const { service, fetcher } = setupService(app);
    const created = await request.post('/api/opportunities/saved-searches').set(headers).send({
      name: 'Angular remote from Italy',
      query: { q: 'Angular', remoteOnly: true, workFrom: 'italy', postedWithinDays: null, source: '', sort: 'newest' },
      autopilot: true,
      cadenceMinutes: 60,
    });
    expect(created.status).toBe(201);
    const saved = created.body as SavedJobSearch;
    expect(saved).toMatchObject({ name: 'Angular remote from Italy', autopilot: true, cadenceMinutes: 60 });
    expect(saved.nextRunAt).toEqual(expect.any(String));

    const run = await request.post(`/api/opportunities/saved-searches/${saved.id}/run`).set(headers).send({});
    expect(run.status).toBe(200);
    expect(fetcher).toHaveBeenCalled();
    expect((run.body as JobRefreshResult).inserted).toBeGreaterThan(0);
    const afterRun = (await request.get('/api/opportunities/saved-searches')).body as SavedJobSearch[];
    expect(afterRun[0].lastRunAt).toEqual(expect.any(String));

    const raw = app.get(DatabaseService).getDb();
    raw.prepare('UPDATE saved_job_searches SET next_run_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', saved.id);
    const due = await service.runDueAutopilot();
    expect(due).toBe(1);
    const afterDue = ((await request.get('/api/opportunities/saved-searches')).body as SavedJobSearch[])[0];
    expect(afterDue.lastRunAt).not.toBeNull();

    const paused = await request.patch(`/api/opportunities/saved-searches/${saved.id}`).set(headers).send({ autopilot: false });
    expect(paused.status).toBe(200);
    expect(paused.body).toMatchObject({ autopilot: false, nextRunAt: null });
    expect((await request.delete(`/api/opportunities/saved-searches/${saved.id}`).set(headers)).status).toBe(204);
    expect((await request.get('/api/opportunities/saved-searches')).body).toEqual([]);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('tracks a job, prepares cover letter and CV drafts, and marks the kit ready after acceptance', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-opportunities-apply-'));
  vi.stubGlobal('fetch', async () => new Response('<html><head><title>Angular Frontend Developer</title><meta property="og:site_name" content="EU Tech"></head><body><p>Build Angular apps with TypeScript.</p></body></html>', { status: 200, headers: { 'content-type': 'text/html' } }));
  const { app, request, close } = await createTestApp({
    dataDir,
    ollamaMock: { generateText: async (input) => (input.messages.some((message) => message.content.includes('cover letter')) ? 'Generated cover letter' : '# Generated CV') },
  });
  try {
    const { service } = setupService(app);
    void service;
    await request.post('/api/cv').set(headers).send({ title: 'Base CV', files: [{ name: 'cv.txt', text: 'Angular and TypeScript engineer.' }], userInput: '' });
    await request.post('/api/opportunities/refresh').set(headers).send({ q: 'Angular' });
    const found = (await request.get('/api/opportunities?q=Angular&remoteOnly=true&workFrom=italy')).body as JobSearchResult;
    const job = found.items.find((item) => item.company === 'EU Tech') as JobListing;
    expect(job).toBeDefined();

    const tracked = await request.post('/api/opportunities/applications').set(headers).send({ jobListingId: job.id });
    expect(tracked.status).toBe(201);
    expect(tracked.body).toMatchObject({ jobListingId: job.id, status: 'shortlisted', applicationId: null, cvDocumentId: null });
    const trackedAgain = await request.post('/api/opportunities/applications').set(headers).send({ jobListingId: job.id });
    expect(trackedAgain.body.id).toBe(tracked.body.id);

    const cover = await request.post(`/api/opportunities/${job.id}/cover-letter`).set(headers).send({});
    expect(cover.status).toBe(202);
    expect(cover.body).toMatchObject({ kind: 'cover-letter', documentId: expect.any(String), generationJobId: expect.any(String) });
    const coverJob = await waitForJob(request, cover.body.generationJobId as string);
    expect(coverJob.status).toBe('completed');
    const coverDoc = await request.get(`/api/applications/${cover.body.documentId as string}`);
    expect(coverDoc.body).toMatchObject({ coverLetter: 'Generated cover letter', jobTitle: 'Angular Frontend Developer', company: 'EU Tech' });

    const cv = await request.post(`/api/opportunities/${job.id}/cv`).set(headers).send({});
    expect(cv.status).toBe(202);
    expect(cv.body).toMatchObject({ kind: 'cv', documentId: expect.any(String), generationJobId: expect.any(String) });
    const cvJob = await waitForJob(request, cv.body.generationJobId as string);
    expect(cvJob.status).toBe('completed');
    const cvDoc = await request.get(`/api/cv/${cv.body.documentId as string}`);
    expect(cvDoc.body).toMatchObject({ content: '# Generated CV', title: 'Angular Frontend Developer' });

    const kits = (await request.get('/api/opportunities/applications')).body as JobApplicationWithListing[];
    expect(kits[0]).toMatchObject({ status: 'preparing', applicationId: cover.body.documentId, cvDocumentId: cv.body.documentId });
    expect(kits[0].job.id).toBe(job.id);

    await request.patch(`/api/applications/${cover.body.documentId as string}`).set(headers)
      .send({ coverLetter: 'Accepted cover letter', successful: true, revisionNotes: 'Shortened and led with Angular.' });
    const updatedKits = (await request.get('/api/opportunities/applications')).body as JobApplicationWithListing[];
    expect(updatedKits[0].status).toBe('ready');

    const blocked = await request.post(`/api/opportunities/${job.id}/cover-letter`).set(headers).send({});
    expect(blocked.status).toBe(409);

    const applied = await request.patch(`/api/opportunities/applications/${tracked.body.id as string}`).set(headers).send({ status: 'applied', notes: 'Submitted via company site.' });
    expect(applied.status).toBe(200);
    expect(applied.body).toMatchObject({ status: 'applied', notes: 'Submitted via company site.', appliedAt: expect.any(String) });
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('requires candidate files before preparing a document', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'forge-opportunities-files-'));
  const { app, request, close } = await createTestApp({ dataDir });
  try {
    setupService(app);
    await request.post('/api/opportunities/refresh').set(headers).send({ q: 'Angular' });
    const found = (await request.get('/api/opportunities?q=Angular&remoteOnly=true&workFrom=italy')).body as JobSearchResult;
    const job = found.items[0];
    const result = await request.post(`/api/opportunities/${job.id}/cover-letter`).set(headers).send({});
    expect(result.status).toBe(400);
    expect(result.body.error).toContain('CV files');
    expect((await request.get('/api/opportunities/applications')).body).toEqual([]);
  } finally {
    await close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
