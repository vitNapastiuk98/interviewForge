import { expect, it, vi } from 'vitest';
import { assertJobUrl, fetchJobPosting, JobPostingError } from '../../backend/src/applications/job-posting.js';

function response(body: string, init: ResponseInit = {}) {
  return new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });
}

it('rejects non-http, credentialed, and private job links', () => {
  for (const url of [
    'ftp://example.com/job', 'file:///tmp/job', 'http://localhost:3000/job', 'http://127.0.0.1/job',
    'http://10.0.0.5/job', 'http://192.168.1.2/job', 'http://169.254.169.254/latest', 'http://[::1]/job',
    'http://user:pass@example.com/job', 'not a url',
  ]) {
    expect(() => assertJobUrl(url), url).toThrow(JobPostingError);
  }
  expect(assertJobUrl('https://jobs.example.com/role/42').hostname).toBe('jobs.example.com');
});

it('extracts readable job text from HTML and JSON-LD job postings', async () => {
  const html = `<!doctype html><html><head>
    <title>Frontend Developer - Acme &amp; Co</title>
    <meta property="og:site_name" content="Acme Careers">
    <style>.hidden { display: none; }</style>
    <script>window.secret = 'not job text';</script>
    </head><body><nav>Menu</nav><h1>Frontend Developer</h1>
    <p>Build <strong>React</strong> apps &amp; own accessibility.</p>
    <script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: 'Frontend Developer', hiringOrganization: { name: 'Acme' }, description: '<p>Own the design system.</p>' })}</script>
    </body></html>`;
  const fetchMock = vi.fn(async () => response(html));
  const posting = await fetchJobPosting('https://jobs.example.com/role', fetchMock as unknown as typeof fetch);
  expect(posting.title).toBe('Frontend Developer');
  expect(posting.company).toBe('Acme');
  expect(posting.description).toContain('Own the design system.');
  expect(posting.description).not.toContain('not job text');
  expect(posting.description).not.toContain('display: none');
});

it('follows validated redirects and blocks redirects to private hosts', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response('', { status: 302, headers: { location: 'https://jobs.example.com/final' } }))
    .mockResolvedValueOnce(response('<html><body><h1>Final role</h1><p>Write tests.</p></body></html>'))
    .mockResolvedValueOnce(new Response('', { status: 302, headers: { location: 'http://127.0.0.1/secret' } }));
  const fetchImpl = fetchMock as unknown as typeof fetch;
  const posting = await fetchJobPosting('https://jobs.example.com/start', fetchImpl);
  expect(posting.description).toContain('Write tests.');
  await expect(fetchJobPosting('https://jobs.example.com/redirect', fetchImpl)).rejects.toThrow(/public website/);
});

it('reports unreadable pages and HTTP failures', async () => {
  const notFound = vi.fn(async () => new Response('missing', { status: 404, headers: { 'content-type': 'text/html' } }));
  await expect(fetchJobPosting('https://jobs.example.com/missing', notFound as unknown as typeof fetch)).rejects.toThrow(/HTTP 404/);

  const binary = vi.fn(async () => new Response('x', { status: 200, headers: { 'content-type': 'application/pdf' } }));
  await expect(fetchJobPosting('https://jobs.example.com/file', binary as unknown as typeof fetch)).rejects.toThrow(/readable web page/);

  const empty = vi.fn(async () => response('<html><body><script>only()</script></body></html>'));
  await expect(fetchJobPosting('https://jobs.example.com/empty', empty as unknown as typeof fetch)).rejects.toThrow(/readable text/);
});
