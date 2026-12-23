import { isIP } from 'node:net';

export interface JobPosting {
  url: string;
  title: string;
  company: string;
  description: string;
}

export class JobPostingError extends Error {}

const MAX_BYTES = 800_000;
const MAX_DESCRIPTION = 20_000;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;

function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (!isIP(host)) return false;
  if (isIP(host) === 6) {
    return host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80') || host.startsWith('::ffff:');
  }
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export function assertJobUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new JobPostingError('Job link is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new JobPostingError('Job link must start with http:// or https://');
  if (url.username || url.password) throw new JobPostingError('Job link must not contain credentials');
  if (isPrivateHost(url.hostname)) throw new JobPostingError('Job link must point to a public website');
  return url;
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  };
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const value = Number.parseInt(code.slice(2), 16);
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : match;
    }
    if (code.startsWith('#')) {
      const value = Number.parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : match;
    }
    return named[code.toLowerCase()] ?? match;
  });
}

export function htmlToText(html: string): string {
  const stripped = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?(?:br|p|div|li|ul|ol|h[1-6]|section|article|header|footer|main|tr|td|th|table|aside|nav)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(stripped)
    .replace(/\r/g, '')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function readMeta(html: string, property: string): string {
  const pattern = new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]*>`, 'i');
  const tag = html.match(pattern)?.[0];
  if (!tag) return '';
  const content = tag.match(/content=["']([^"']+)["']/i)?.[1] ?? '';
  return decodeEntities(content).trim();
}

interface JobPostingLd {
  title?: string;
  company?: string;
  description?: string;
}

function readJobPostingLd(html: string): JobPostingLd {
  for (const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed: unknown = JSON.parse(match[1]);
      const rawItems = Array.isArray(parsed) ? parsed : [parsed];
      const items = rawItems.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const graph = (item as { '@graph'?: unknown })['@graph'];
        return Array.isArray(graph) ? [item, ...graph] : [item];
      });
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const type = (item as { '@type'?: unknown })['@type'];
        const types = Array.isArray(type) ? type : [type];
        if (!types.some((entry) => typeof entry === 'string' && entry.toLowerCase() === 'jobposting')) continue;
        const record = item as { title?: unknown; description?: unknown; hiringOrganization?: unknown };
        const organization = record.hiringOrganization;
        const organizationName = organization && typeof organization === 'object' ? (organization as { name?: unknown }).name : undefined;
        const company = typeof organizationName === 'string'
          ? organizationName
          : typeof organization === 'string' ? organization : '';
        return {
          title: typeof record.title === 'string' ? decodeEntities(record.title).trim() : '',
          company: decodeEntities(company).trim(),
          description: typeof record.description === 'string' ? htmlToText(record.description) : '',
        };
      }
    } catch {
      continue;
    }
  }
  return {};
}

async function readLimited(response: Response, limit: number): Promise<string> {
  if (!response.body) return (await response.text()).slice(0, limit);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (bytes >= limit) break;
    }
    text += decoder.decode();
    return text;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function fetchJobPosting(rawUrl: string, fetchImpl: typeof globalThis.fetch = globalThis.fetch): Promise<JobPosting> {
  let url = assertJobUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Job link timed out')), TIMEOUT_MS);
    try {
      const response = await fetchImpl(url.toString(), {
        method: 'GET', redirect: 'manual', signal: controller.signal,
        headers: { accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5', 'user-agent': 'CareerForge/1.0 (local job reader)' },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new JobPostingError(`Job link returned HTTP ${response.status} without a redirect target`);
        if (hop === MAX_REDIRECTS) throw new JobPostingError('Job link redirected too many times');
        url = assertJobUrl(new URL(location, url).toString());
        continue;
      }
      if (!response.ok) throw new JobPostingError(`Job link returned HTTP ${response.status}`);
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (contentType && !contentType.includes('text/html') && !contentType.includes('text/plain') && !contentType.includes('application/xhtml')) {
        throw new JobPostingError('Job link did not return a readable web page');
      }
      const page = await readLimited(response, MAX_BYTES);
      const structured = readJobPostingLd(page);
      const plain = htmlToText(page);
      const description = (structured.description || plain).slice(0, MAX_DESCRIPTION);
      if (!description) throw new JobPostingError('Job page did not contain readable text');
      const title = structured.title
        || readMeta(page, 'og:title')
        || decodeEntities(page.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim()
        || url.hostname.replace(/^www\./, '');
      const company = structured.company
        || readMeta(page, 'og:site_name')
        || url.hostname.replace(/^www\./, '');
      return { url: url.toString(), title: title.slice(0, 200), company: company.slice(0, 200), description };
    } catch (error) {
      if (error instanceof JobPostingError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new JobPostingError(/aborted|timed? ?out/i.test(message) ? 'Job link timed out' : `Could not read job link (${message})`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new JobPostingError('Job link redirected too many times');
}
