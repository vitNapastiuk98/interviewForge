import { htmlToText } from '../applications/job-posting.js';

export type JobSourceId = 'remotive' | 'jobicy' | 'remoteok' | 'workingnomads';
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface SourceJob {
  source: JobSourceId;
  sourceId: string;
  url: string;
  title: string;
  company: string;
  locationRaw: string;
  description: string;
  tags: string[];
  employmentType: string;
  salary: string;
  postedAt: string | null;
}

export interface JobSourceDefinition {
  id: JobSourceId;
  name: string;
  fetchJobs: (query: string, fetcher: FetchLike) => Promise<SourceJob[]>;
}

const MAX_JOBS = 150;
const TIMEOUT_MS = 20_000;

async function fetchJson(url: string, fetcher: FetchLike): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Job source timed out')), TIMEOUT_MS);
  try {
    const response = await fetcher(url, {
      headers: { accept: 'application/json', 'user-agent': 'CareerForge/1.0 (local job search; links back to source)' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > 5_000_000) throw new Error('Job source response is too large');
    return JSON.parse(text) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function asTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(asString).filter(Boolean).slice(0, 40);
  if (typeof value === 'string') return value.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 40);
  return [];
}

function isoDate(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value > 1e12 ? value : value * 1000);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    let text = value.trim().replace(' ', 'T');
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) text += 'Z';
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  return null;
}

function cleanHtml(value: unknown): string {
  return htmlToText(asString(value)).slice(0, 20_000);
}

function cleanUrl(value: unknown): string {
  try {
    const url = new URL(asString(value));
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function firstTerm(query: string): string {
  return query.trim().split(/\s+/)[0] ?? '';
}

function salaryRange(minValue: unknown, maxValue: unknown, currency: unknown, period: unknown): string {
  const min = typeof minValue === 'number' && minValue > 0 ? minValue : 0;
  const max = typeof maxValue === 'number' && maxValue > 0 ? maxValue : 0;
  if (!min && !max) return '';
  const symbol = asString(currency);
  const range = min && max && min !== max ? `${min} - ${max}` : String(max || min);
  return `${symbol ? `${symbol} ` : ''}${range}${asString(period) ? ` / ${asString(period)}` : ''}`;
}

function objectItems(value: unknown): Record<string, unknown>[] {
  return asArray(value).filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
}

async function fetchRemotive(query: string, fetcher: FetchLike): Promise<SourceJob[]> {
  const term = firstTerm(query);
  const url = term ? `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(term)}` : 'https://remotive.com/api/remote-jobs';
  const data = await fetchJson(url, fetcher) as { jobs?: unknown };
  return objectItems(data.jobs).slice(0, MAX_JOBS).map((item) => ({
    source: 'remotive' as const,
    sourceId: asString(item.id),
    url: cleanUrl(item.url),
    title: asString(item.title),
    company: asString(item.company_name),
    locationRaw: asString(item.candidate_required_location),
    description: cleanHtml(item.description),
    tags: asTags(item.tags),
    employmentType: asString(item.job_type),
    salary: asString(item.salary),
    postedAt: isoDate(item.publication_date),
  })).filter((item) => item.url && item.title);
}

async function fetchJobicy(query: string, fetcher: FetchLike): Promise<SourceJob[]> {
  const term = firstTerm(query).toLowerCase();
  const params = new URLSearchParams({ count: '50' });
  if (term) params.set('tag', term);
  const data = await fetchJson(`https://jobicy.com/api/v2/remote-jobs?${params.toString()}`, fetcher) as { jobs?: unknown };
  return objectItems(data.jobs).slice(0, MAX_JOBS).map((item) => ({
    source: 'jobicy' as const,
    sourceId: asString(item.id),
    url: cleanUrl(item.url),
    title: asString(item.jobTitle),
    company: asString(item.companyName),
    locationRaw: asString(item.jobGeo),
    description: cleanHtml(item.jobDescription),
    tags: [...asTags(item.jobIndustry), ...asTags(item.jobType)].slice(0, 40),
    employmentType: asTags(item.jobType).join(', '),
    salary: salaryRange(item.salaryMin, item.salaryMax, item.salaryCurrency, item.salaryPeriod),
    postedAt: isoDate(item.pubDate),
  })).filter((item) => item.url && item.title);
}

async function fetchRemoteOk(query: string, fetcher: FetchLike): Promise<SourceJob[]> {
  const term = firstTerm(query).toLowerCase();
  const url = term ? `https://remoteok.com/api?tags=${encodeURIComponent(term)}` : 'https://remoteok.com/api';
  const data = await fetchJson(url, fetcher);
  return objectItems(data).filter((item) => item.id && item.position).slice(0, MAX_JOBS).map((item) => ({
    source: 'remoteok' as const,
    sourceId: asString(item.id),
    url: cleanUrl(item.url ?? item.apply_url),
    title: asString(item.position),
    company: asString(item.company),
    locationRaw: asString(item.location),
    description: cleanHtml(item.description),
    tags: asTags(item.tags),
    employmentType: '',
    salary: salaryRange(item.salary_min, item.salary_max, 'USD', ''),
    postedAt: isoDate(item.date ?? item.epoch),
  })).filter((item) => item.url && item.title);
}

async function fetchWorkingNomads(_query: string, fetcher: FetchLike): Promise<SourceJob[]> {
  const data = await fetchJson('https://www.workingnomads.com/api/exposed_jobs/', fetcher);
  return objectItems(data).slice(0, MAX_JOBS).map((item) => {
    const category = asString(item.category_name);
    const tags = asTags(item.tags);
    if (category && !tags.includes(category)) tags.push(category);
    return {
      source: 'workingnomads' as const,
      sourceId: asString(item.url),
      url: cleanUrl(item.url),
      title: asString(item.title),
      company: asString(item.company_name),
      locationRaw: asString(item.location),
      description: cleanHtml(item.description),
      tags,
      employmentType: '',
      salary: '',
      postedAt: isoDate(item.pub_date),
    };
  }).filter((item) => item.url && item.title);
}

export const JOB_SOURCES: JobSourceDefinition[] = [
  { id: 'jobicy', name: 'Jobicy', fetchJobs: fetchJobicy },
  { id: 'remoteok', name: 'Remote OK', fetchJobs: fetchRemoteOk },
  { id: 'workingnomads', name: 'Working Nomads', fetchJobs: fetchWorkingNomads },
  { id: 'remotive', name: 'Remotive', fetchJobs: fetchRemotive },
];

export const JOB_SOURCE_NAMES: Record<string, string> = Object.fromEntries(JOB_SOURCES.map((source) => [source.id, source.name]));
