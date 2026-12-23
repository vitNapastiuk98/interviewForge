import { Injectable, NotFoundException, BadRequestException, ConflictException, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service.js';
import { ApplicationsService } from '../applications/applications.service.js';
import { CvService } from '../cv/cv.service.js';
import type {
  JobListing,
  JobSearchQuery,
  JobSearchCriteria,
  JobSearchResult,
  JobRefreshResult,
  SavedJobSearch,
  SavedJobSearchInput,
  SavedJobSearchUpdate,
  JobApplication,
  JobApplicationWithListing,
  JobApplicationStatus,
  PreparedJobDocument,
  SourceFile,
  Application,
  CvDocument,
} from '../shared/contracts.js';
import {
  JobApplicationSchema,
  JobApplicationUpdateSchema,
  JobSearchCriteriaSchema,
  JobSearchQuerySchema,
  SavedJobSearchInputSchema,
  SavedJobSearchUpdateSchema,
} from '../shared/contracts.js';
import { JOB_SOURCES, type FetchLike, type SourceJob } from './job-sources.js';
import { classifyRemoteListing, escapeLike, matchesSearchText, normalizeQueryTokens, workFromSql } from './remote-eligibility.js';

const DEFAULT_CRITERIA: JobSearchCriteria = JobSearchCriteriaSchema.parse({});
const MAX_DESCRIPTION = 20_000;
const MAX_FILES = 10;

function parseStringArray(raw: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function parseSourceFiles(raw: string | null | undefined): SourceFile[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SourceFile => Boolean(item) && typeof item === 'object'
      && typeof (item as SourceFile).name === 'string' && typeof (item as SourceFile).text === 'string')
      .slice(0, MAX_FILES)
      .map((file) => ({ name: file.name, text: file.text.slice(0, 65_536) }));
  } catch {
    return [];
  }
}

function parseCriteria(raw: string): JobSearchCriteria {
  try {
    return JobSearchCriteriaSchema.parse(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_CRITERIA };
  }
}

function canonicalUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.hash = '';
    const keys = Array.from(url.searchParams.keys());
    for (const key of keys) {
      if (key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return raw.trim();
  }
}

function fingerprintOf(job: Pick<SourceJob, 'company' | 'title' | 'locationRaw'>): string {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return createHash('sha1').update(`${normalize(job.company)}|${normalize(job.title)}|${normalize(job.locationRaw)}`).digest('hex');
}

function mapListingRow(row: Record<string, any>): JobListing {
  return {
    id: row.id,
    url: row.canonical_url,
    source: row.source,
    sourceId: row.source_id ?? '',
    title: row.title,
    company: row.company,
    locationRaw: row.location_raw ?? '',
    workMode: row.work_mode,
    remoteRegions: parseStringArray(row.remote_regions_json),
    remoteEvidence: row.remote_evidence ?? '',
    description: row.description ?? '',
    tags: parseStringArray(row.tags_json),
    employmentType: row.employment_type ?? '',
    salary: row.salary ?? '',
    postedAt: row.posted_at ?? null,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    status: row.status ?? 'active',
  };
}

function mapSavedSearchRow(row: Record<string, any>): SavedJobSearch {
  return {
    id: row.id,
    name: row.name,
    query: parseCriteria(row.query_json),
    autopilot: row.autopilot === 1,
    cadenceMinutes: row.cadence_minutes,
    lastRunAt: row.last_run_at ?? null,
    nextRunAt: row.next_run_at ?? null,
    lastError: row.last_error ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapApplicationRow(row: Record<string, any>): JobApplication {
  return JobApplicationSchema.parse({
    id: row.id,
    jobListingId: row.job_listing_id,
    status: row.status,
    notes: row.notes ?? '',
    applicationId: row.application_id ?? null,
    cvDocumentId: row.cv_document_id ?? null,
    appliedAt: row.applied_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function searchOrder(criteria: JobSearchQuery, tokens: string[], params: unknown[]): string {
  if (criteria.sort === 'relevance' && tokens.length > 0) {
    const needle = `%${escapeLike(tokens[0])}%`;
    params.push(needle, needle);
    return `ORDER BY CASE WHEN LOWER(title) LIKE ? ESCAPE '\\' THEN 0 WHEN LOWER(tags_json) LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END, COALESCE(posted_at, first_seen_at) DESC, created_at DESC`;
  }
  return 'ORDER BY COALESCE(posted_at, first_seen_at) DESC, created_at DESC';
}

@Injectable()
export class OpportunitiesService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  fetcher: FetchLike = (input, init) => globalThis.fetch(input, init);

  constructor(
    private databaseService: DatabaseService,
    private applicationsService: ApplicationsService,
    private cvService: CvService,
  ) {}

  onModuleInit() {
    const raw = process.env.CAREERFORGE_AUTOPILOT_INTERVAL_MS;
    const interval = raw === undefined ? 60_000 : Number(raw);
    if (!Number.isFinite(interval) || interval <= 0) return;
    this.timer = setInterval(() => { void this.runDueAutopilot().catch(() => undefined); }, interval);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  search(input: JobSearchQuery): JobSearchResult {
    const query = JobSearchQuerySchema.parse(input);
    const db = this.databaseService.getDb();
    const where: string[] = [];
    const params: unknown[] = [];
    const tokens = normalizeQueryTokens(query.q);
    for (const token of tokens) {
      where.push(`LOWER(title || ' ' || company || ' ' || tags_json || ' ' || description) LIKE ? ESCAPE '\\'`);
      params.push(`%${escapeLike(token)}%`);
    }
    if (query.remoteOnly) where.push("work_mode = 'remote'");
    const workFrom = workFromSql(query.workFrom);
    if (workFrom.clause) {
      where.push(workFrom.clause);
      params.push(...workFrom.params);
    }
    if (query.postedWithinDays !== null) {
      const cutoff = new Date(Date.now() - query.postedWithinDays * 86_400_000).toISOString();
      where.push('COALESCE(posted_at, first_seen_at) >= ?');
      params.push(cutoff);
    }
    if (query.source) {
      where.push('source = ?');
      params.push(query.source);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = Number((db.prepare(`SELECT COUNT(*) AS count FROM job_listings ${whereSql}`).get(...params) as { count: number }).count ?? 0);
    const orderParams: unknown[] = [];
    const orderSql = searchOrder(query, tokens, orderParams);
    const offset = (query.page - 1) * query.pageSize;
    const rows = db.prepare(`SELECT * FROM job_listings ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, ...orderParams, query.pageSize, offset) as Array<Record<string, any>>;
    const sources = (db.prepare('SELECT DISTINCT source FROM job_listings ORDER BY source').all() as Array<{ source: string }>).map((row) => row.source);
    return {
      items: rows.map(mapListingRow),
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
      sources,
    };
  }

  async refresh(criteria: JobSearchCriteria): Promise<JobRefreshResult> {
    const query = JobSearchCriteriaSchema.parse(criteria ?? {});
    const definitions = query.source ? JOB_SOURCES.filter((source) => source.id === query.source) : JOB_SOURCES;
    if (definitions.length === 0) throw new BadRequestException({ error: 'Unknown job source' });
    const results = await Promise.all(definitions.map(async (source) => {
      let fetched = 0;
      let inserted = 0;
      let updated = 0;
      let error = '';
      try {
        const jobs = await source.fetchJobs(query.q, this.fetcher);
        fetched = jobs.length;
        for (const job of jobs) {
          if (query.q && !matchesSearchText(`${job.title} ${job.company} ${job.tags.join(' ')} ${job.description}`, query.q)) continue;
          const outcome = this.storeListing(job);
          if (outcome === 'inserted') inserted++;
          else if (outcome === 'updated') updated++;
        }
      } catch (failure) {
        error = failure instanceof Error ? failure.message : String(failure);
      }
      return { source: source.id, fetched, inserted, updated, error };
    }));
    const fetched = results.reduce((sum, result) => sum + result.fetched, 0);
    const inserted = results.reduce((sum, result) => sum + result.inserted, 0);
    const updated = results.reduce((sum, result) => sum + result.updated, 0);
    return { fetched, inserted, updated, skipped: Math.max(0, fetched - inserted - updated), sources: results };
  }

  private storeListing(job: SourceJob): 'inserted' | 'updated' | 'skipped' {
    const url = canonicalUrl(job.url);
    const title = job.title.trim().slice(0, 200);
    const company = (job.company.trim() || 'Unknown company').slice(0, 200);
    if (!url || !title) return 'skipped';
    const db = this.databaseService.getDb();
    const fingerprint = fingerprintOf({ title, company, locationRaw: job.locationRaw });
    const existing = db.prepare('SELECT id FROM job_listings WHERE canonical_url = ? OR fingerprint = ? LIMIT 1').get(url, fingerprint) as { id: string } | undefined;
    const now = new Date().toISOString();
    if (existing) {
      db.prepare(`UPDATE job_listings SET last_seen_at = ?, description = CASE WHEN description = '' THEN ? ELSE description END,
        tags_json = CASE WHEN tags_json = '[]' THEN ? ELSE tags_json END, posted_at = COALESCE(posted_at, ?), updated_at = ? WHERE id = ?`)
        .run(now, job.description.slice(0, MAX_DESCRIPTION), JSON.stringify(job.tags), job.postedAt, now, existing.id);
      return 'updated';
    }
    const classification = classifyRemoteListing({ title, locationRaw: job.locationRaw, description: job.description, source: job.source });
    db.prepare(`
      INSERT INTO job_listings (id, canonical_url, fingerprint, source, source_id, title, company, location_raw, work_mode, remote_regions_json,
        remote_evidence, description, tags_json, employment_type, salary, posted_at, first_seen_at, last_seen_at, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(
      randomUUID(), url, fingerprint, job.source, job.sourceId.slice(0, 200), title, company, job.locationRaw.slice(0, 300),
      classification.workMode, JSON.stringify(classification.regions), classification.evidence.slice(0, 300),
      job.description.slice(0, MAX_DESCRIPTION), JSON.stringify(job.tags.slice(0, 40)), job.employmentType.slice(0, 100),
      job.salary.slice(0, 200), job.postedAt, now, now, now, now,
    );
    return 'inserted';
  }

  getListing(id: string): JobListing {
    const db = this.databaseService.getDb();
    const row = db.prepare('SELECT * FROM job_listings WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!row) throw new NotFoundException('Job listing not found');
    return mapListingRow(row);
  }

  listSavedSearches(): SavedJobSearch[] {
    const db = this.databaseService.getDb();
    const rows = db.prepare('SELECT * FROM saved_job_searches ORDER BY created_at DESC').all() as Array<Record<string, any>>;
    return rows.map(mapSavedSearchRow);
  }

  findSavedSearch(id: string): SavedJobSearch {
    const db = this.databaseService.getDb();
    const row = db.prepare('SELECT * FROM saved_job_searches WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!row) throw new NotFoundException('Saved search not found');
    return mapSavedSearchRow(row);
  }

  createSavedSearch(input: SavedJobSearchInput): SavedJobSearch {
    const parsed = SavedJobSearchInputSchema.parse(input);
    const db = this.databaseService.getDb();
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO saved_job_searches (id, name, query_json, autopilot, cadence_minutes, last_run_at, next_run_at, last_error, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, '', ?, ?)`)
      .run(id, parsed.name, JSON.stringify(parsed.query), parsed.autopilot ? 1 : 0, parsed.cadenceMinutes, parsed.autopilot ? now : null, now, now);
    return this.findSavedSearch(id);
  }

  updateSavedSearch(id: string, input: SavedJobSearchUpdate): SavedJobSearch {
    const existing = this.findSavedSearch(id);
    const parsed = SavedJobSearchUpdateSchema.parse(input);
    const db = this.databaseService.getDb();
    const now = new Date().toISOString();
    const name = parsed.name ?? existing.name;
    const query = parsed.query ?? existing.query;
    const autopilot = parsed.autopilot ?? existing.autopilot;
    const cadenceMinutes = parsed.cadenceMinutes ?? existing.cadenceMinutes;
    const nextRunAt = autopilot
      ? (parsed.autopilot === true ? (existing.autopilot ? existing.nextRunAt : now) : existing.nextRunAt ?? now)
      : null;
    db.prepare(`UPDATE saved_job_searches SET name = ?, query_json = ?, autopilot = ?, cadence_minutes = ?, next_run_at = ?, updated_at = ? WHERE id = ?`)
      .run(name, JSON.stringify(query), autopilot ? 1 : 0, cadenceMinutes, nextRunAt, now, id);
    return this.findSavedSearch(id);
  }

  deleteSavedSearch(id: string): void {
    const db = this.databaseService.getDb();
    const result = db.prepare('DELETE FROM saved_job_searches WHERE id = ?').run(id);
    if (result.changes === 0) throw new NotFoundException('Saved search not found');
  }

  async runSavedSearch(id: string): Promise<JobRefreshResult> {
    const saved = this.findSavedSearch(id);
    const db = this.databaseService.getDb();
    const now = new Date();
    const nextRunAt = new Date(now.getTime() + saved.cadenceMinutes * 60_000).toISOString();
    try {
      const result = await this.refresh(saved.query);
      const errors = result.sources.filter((source) => source.error).map((source) => `${source.source}: ${source.error}`).join('; ');
      db.prepare('UPDATE saved_job_searches SET last_run_at = ?, next_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?')
        .run(now.toISOString(), nextRunAt, errors.slice(0, 1000), now.toISOString(), id);
      return result;
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      db.prepare('UPDATE saved_job_searches SET last_run_at = ?, next_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?')
        .run(now.toISOString(), nextRunAt, message.slice(0, 1000), now.toISOString(), id);
      throw failure;
    }
  }

  async runDueAutopilot(): Promise<number> {
    if (this.ticking) return 0;
    this.ticking = true;
    let ran = 0;
    try {
      const db = this.databaseService.getDb();
      const due = db.prepare(`SELECT id FROM saved_job_searches
        WHERE autopilot = 1 AND (next_run_at IS NULL OR next_run_at <= ?)
        ORDER BY COALESCE(next_run_at, created_at) ASC LIMIT 5`).all(new Date().toISOString()) as Array<{ id: string }>;
      for (const row of due) {
        try {
          await this.runSavedSearch(row.id);
          ran++;
        } catch {
        }
      }
      return ran;
    } finally {
      this.ticking = false;
    }
  }

  listJobApplications(): JobApplicationWithListing[] {
    const db = this.databaseService.getDb();
    const rows = db.prepare(`SELECT ja.*, jl.id AS jl_id, jl.canonical_url, jl.fingerprint, jl.source, jl.source_id, jl.title, jl.company,
      jl.location_raw, jl.work_mode, jl.remote_regions_json, jl.remote_evidence, jl.description, jl.tags_json, jl.employment_type,
      jl.salary, jl.posted_at, jl.first_seen_at, jl.last_seen_at, jl.status AS jl_status, jl.created_at AS jl_created_at, jl.updated_at AS jl_updated_at
      FROM job_applications ja JOIN job_listings jl ON jl.id = ja.job_listing_id ORDER BY ja.updated_at DESC`).all() as Array<Record<string, any>>;
    return rows.map((row) => ({
      ...mapApplicationRow(row),
      job: mapListingRow({
        ...row,
        id: row.jl_id,
        status: row.jl_status,
        created_at: row.jl_created_at,
        updated_at: row.jl_updated_at,
      }),
    }));
  }

  findJobApplication(id: string): JobApplication {
    const db = this.databaseService.getDb();
    const row = db.prepare('SELECT * FROM job_applications WHERE id = ?').get(id) as Record<string, any> | undefined;
    if (!row) throw new NotFoundException('Job application not found');
    return mapApplicationRow(row);
  }

  trackJobApplication(jobListingId: string): JobApplication {
    this.getListing(jobListingId);
    const db = this.databaseService.getDb();
    const existing = db.prepare('SELECT * FROM job_applications WHERE job_listing_id = ?').get(jobListingId) as Record<string, any> | undefined;
    if (existing) return mapApplicationRow(existing);
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO job_applications (id, job_listing_id, status, notes, application_id, cv_document_id, applied_at, created_at, updated_at)
      VALUES (?, ?, 'shortlisted', '', NULL, NULL, NULL, ?, ?)`).run(id, jobListingId, now, now);
    return this.findJobApplication(id);
  }

  updateJobApplication(id: string, input: { status?: JobApplicationStatus; notes?: string }): JobApplication {
    const existing = this.findJobApplication(id);
    const parsed = JobApplicationUpdateSchema.parse(input);
    const db = this.databaseService.getDb();
    const now = new Date().toISOString();
    const status = parsed.status ?? existing.status;
    const notes = parsed.notes ?? existing.notes;
    const appliedAt = parsed.status === 'applied' && !existing.appliedAt ? now : existing.appliedAt;
    db.prepare('UPDATE job_applications SET status = ?, notes = ?, applied_at = ?, updated_at = ? WHERE id = ?')
      .run(status, notes, appliedAt, now, id);
    return this.findJobApplication(id);
  }

  async prepareDocument(jobListingId: string, kind: 'cover-letter' | 'cv'): Promise<PreparedJobDocument> {
    const job = this.getListing(jobListingId);
    const db = this.databaseService.getDb();
    const now = new Date().toISOString();
    const existingRow = db.prepare('SELECT * FROM job_applications WHERE job_listing_id = ?').get(job.id) as Record<string, any> | undefined;
    const currentKit = existingRow ? mapApplicationRow(existingRow) : undefined;
    if (kind === 'cover-letter') {
      if (currentKit?.applicationId) {
        let existing: Application | null = null;
        try {
          existing = await this.applicationsService.findOne(currentKit.applicationId);
        } catch (error) {
          if (!(error instanceof NotFoundException)) throw error;
        }
        if (existing) {
          if (existing.successful) throw new ConflictException('Cover letter is already accepted. Open Applications to edit it.');
          const started = await this.applicationsService.startGeneration(existing.id);
          db.prepare("UPDATE job_applications SET status = 'preparing', updated_at = ? WHERE id = ?").run(now, currentKit.id);
          return { kind, documentId: existing.id, generationJobId: started.jobId, application: this.findJobApplication(currentKit.id) };
        }
      }
      const files = this.candidateFiles();
      if (files.length === 0) throw new BadRequestException({ error: 'Add your CV files in Applications or CV builder before preparing a cover letter.' });
      const kitId = currentKit?.id ?? this.trackJobApplication(job.id).id;
      const created = await this.applicationsService.create({
        jobUrl: job.url,
        files,
        cvFileName: files[0]?.name ?? '',
        cvText: '',
        userInput: `Tailored for ${job.title} at ${job.company}. ${job.locationRaw}`.trim(),
        jobDescription: job.description,
      });
      db.prepare('UPDATE applications SET job_title = ?, company = ? WHERE id = ?').run(job.title, job.company, created.id);
      const started = await this.applicationsService.startGeneration(created.id);
      db.prepare("UPDATE job_applications SET application_id = ?, status = 'preparing', updated_at = ? WHERE id = ?").run(created.id, now, kitId);
      return { kind, documentId: created.id, generationJobId: started.jobId, application: this.findJobApplication(kitId) };
    }
    if (currentKit?.cvDocumentId) {
      let existing: CvDocument | null = null;
      try {
        existing = this.cvService.findOne(currentKit.cvDocumentId);
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
      }
      if (existing) {
        if (existing.successful) throw new ConflictException('CV is already accepted. Open CV builder to edit it.');
        const started = await this.cvService.startGeneration(existing.id);
        db.prepare("UPDATE job_applications SET status = 'preparing', updated_at = ? WHERE id = ?").run(now, currentKit.id);
        return { kind, documentId: existing.id, generationJobId: started.jobId, application: this.findJobApplication(currentKit.id) };
      }
      db.prepare('UPDATE job_applications SET cv_document_id = NULL, updated_at = ? WHERE id = ?').run(now, currentKit.id);
    }
    const files = this.candidateFiles();
    if (files.length === 0) throw new BadRequestException({ error: 'Add your CV files in Applications or CV builder before preparing a CV.' });
    const kitId = currentKit?.id ?? this.trackJobApplication(job.id).id;
    const created = this.cvService.create({
      title: job.title,
      jobUrl: job.url,
      jobDescription: job.description,
      files,
      userInput: `Company: ${job.company}. Role location: ${job.locationRaw || 'not specified'}. Tailor this CV to the job description without inventing facts.`,
    });
    const started = await this.cvService.startGeneration(created.id);
    db.prepare("UPDATE job_applications SET cv_document_id = ?, status = 'preparing', updated_at = ? WHERE id = ?").run(created.id, now, kitId);
    return { kind, documentId: created.id, generationJobId: started.jobId, application: this.findJobApplication(kitId) };
  }

  private candidateFiles(): SourceFile[] {
    const db = this.databaseService.getDb();
    const cvRows = db.prepare("SELECT title, content, files_json FROM cv_documents ORDER BY successful DESC, updated_at DESC LIMIT 20").all() as Array<{ title?: string; content?: string; files_json?: string }>;
    const appRows = db.prepare('SELECT cv_file_name, cv_text, files_json FROM applications ORDER BY successful DESC, updated_at DESC LIMIT 20').all() as Array<{ cv_file_name?: string; cv_text?: string; files_json?: string }>;
    for (const row of cvRows) {
      const files = parseSourceFiles(row.files_json);
      if (files.length > 0) return files;
    }
    for (const row of appRows) {
      const files = parseSourceFiles(row.files_json);
      if (files.length > 0) return files;
    }
    for (const row of cvRows) {
      const content = (row.content ?? '').trim();
      if (content) return [{ name: `${(row.title ?? 'CV').trim() || 'CV'}.md`, text: content.slice(0, 65_536) }];
    }
    for (const row of appRows) {
      const text = (row.cv_text ?? '').trim();
      if (text) return [{ name: (row.cv_file_name ?? 'CV').trim() || 'CV', text: text.slice(0, 65_536) }];
    }
    return [];
  }

}

