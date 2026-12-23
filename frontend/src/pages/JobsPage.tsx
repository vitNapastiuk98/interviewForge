import { useEffect, useState, type FormEvent } from 'react';
import type {
  JobApplicationWithListing,
  JobApplicationStatus,
  JobListing,
  JobRefreshResult,
  JobSearchCriteria,
  JobSearchResult,
  JobWorkFrom,
  SavedJobSearch,
} from '../../../shared/contracts.js';
import { api, errorMessage } from '../api.js';

const SOURCE_OPTIONS = [
  { id: 'jobicy', name: 'Jobicy' },
  { id: 'remoteok', name: 'Remote OK' },
  { id: 'workingnomads', name: 'Working Nomads' },
  { id: 'remotive', name: 'Remotive' },
];

const STATUS_OPTIONS: Array<{ value: JobApplicationStatus; label: string }> = [
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'preparing', label: 'Preparing documents' },
  { value: 'ready', label: 'Ready to apply' },
  { value: 'applied', label: 'Applied' },
  { value: 'interview', label: 'Interview' },
  { value: 'offer', label: 'Offer' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'archived', label: 'Archived' },
];

const WORK_FROM_OPTIONS: Array<{ value: JobWorkFrom; label: string }> = [
  { value: 'any', label: 'Anywhere' },
  { value: 'italy', label: 'Italy' },
  { value: 'europe', label: 'Europe' },
  { value: 'eu', label: 'European Union' },
  { value: 'worldwide', label: 'Worldwide only' },
];

function sourceName(source: string): string {
  return SOURCE_OPTIONS.find((option) => option.id === source)?.name ?? source;
}

function workFromLabel(workFrom: JobWorkFrom): string {
  return WORK_FROM_OPTIONS.find((option) => option.value === workFrom)?.label ?? workFrom;
}

function statusLabel(status: JobApplicationStatus): string {
  return STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status;
}

function formatDate(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString();
}

function formatDateTime(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function regionLabel(region: string): string {
  const labels: Record<string, string> = {
    worldwide: 'Worldwide', europe: 'Europe', eu: 'EU', eea: 'EEA', emea: 'EMEA', italy: 'Italy', latam: 'LATAM', apac: 'APAC',
    us: 'US', canada: 'Canada', mexico: 'Mexico', brazil: 'Brazil', uk: 'UK', spain: 'Spain', ireland: 'Ireland', germany: 'Germany',
    france: 'France', portugal: 'Portugal', netherlands: 'Netherlands', poland: 'Poland', switzerland: 'Switzerland', norway: 'Norway',
    sweden: 'Sweden', denmark: 'Denmark', finland: 'Finland', austria: 'Austria', belgium: 'Belgium', czechia: 'Czechia', romania: 'Romania',
    ukraine: 'Ukraine', india: 'India', singapore: 'Singapore', australia: 'Australia', japan: 'Japan', philippines: 'Philippines',
    americas: 'Americas', 'south-africa': 'South Africa', 'dominican-republic': 'Dominican Republic', 'costa-rica': 'Costa Rica',
    morocco: 'Morocco', africa: 'Africa', 'middle-east': 'Middle East',
  };
  return labels[region] ?? region;
}

function workModeLabel(mode: JobListing['workMode']): string {
  if (mode === 'remote') return 'Remote';
  if (mode === 'hybrid') return 'Hybrid';
  if (mode === 'onsite') return 'On-site';
  return 'Work mode unclear';
}

function cadenceLabel(minutes: number): string {
  if (minutes < 60) return `every ${minutes} min`;
  if (minutes === 60) return 'every hour';
  if (minutes % 1440 === 0) return `every ${minutes / 1440} day${minutes === 1440 ? '' : 's'}`;
  if (minutes % 60 === 0) return `every ${minutes / 60} h`;
  return `every ${minutes} min`;
}

function describeRefresh(result: JobRefreshResult): string {
  const parts = result.sources.map((source) => {
    const error = source.error ? ` — ${source.error}` : '';
    return `${sourceName(source.source)}: ${source.inserted} new, ${source.updated} updated${error}`;
  });
  return `Fetched ${result.fetched} listings; ${result.inserted} new, ${result.updated} updated. ${parts.join(' | ')}`.trim();
}

function querySummary(saved: SavedJobSearch): string {
  const query = saved.query;
  const parts = [
    query.q || 'Any role',
    query.remoteOnly ? 'Remote only' : 'Any work mode',
    `Work from ${workFromLabel(query.workFrom)}`,
    query.source ? `Source: ${sourceName(query.source)}` : '',
    query.postedWithinDays ? `Posted in last ${query.postedWithinDays} days` : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

function buildSearchParams(criteria: JobSearchCriteria, page: number): URLSearchParams {
  const params = new URLSearchParams({
    q: criteria.q,
    remoteOnly: String(criteria.remoteOnly),
    workFrom: criteria.workFrom,
    source: criteria.source,
    sort: criteria.sort,
    page: String(page),
    pageSize: '10',
  });
  if (criteria.postedWithinDays !== null) params.set('postedWithinDays', String(criteria.postedWithinDays));
  return params;
}

function PipelineCard({ kit, onUpdate, onError }: {
  kit: JobApplicationWithListing;
  onUpdate: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [notes, setNotes] = useState(kit.notes);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setNotes(kit.notes); }, [kit.notes]);

  async function update(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/opportunities/applications/${kit.id}`, 'PATCH', body);
      await onUpdate();
    } catch (failure) {
      onError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return <article className="panel stack job-card">
    <div className="action-row">
      <h3>{kit.job.title}</h3>
      <span className="muted">{kit.job.company}</span>
    </div>
    <p className="muted">{kit.job.locationRaw || 'Location not specified'} · {workModeLabel(kit.job.workMode)}</p>
    <div className="field-grid">
      <label className="field" htmlFor={`kit-status-${kit.id}`}>Status
        <select id={`kit-status-${kit.id}`} value={kit.status} disabled={busy}
          onChange={(event) => void update({ status: event.target.value })}>
          {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      <label className="field" htmlFor={`kit-notes-${kit.id}`}>Notes
        <textarea id={`kit-notes-${kit.id}`} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} />
      </label>
    </div>
    <div className="action-row">
      <button type="button" disabled={busy || notes === kit.notes} onClick={() => void update({ notes })}>Save notes</button>
      <a href={kit.job.url} target="_blank" rel="noopener noreferrer">Open job</a>
      {kit.applicationId && <a href="/applications">Cover letter</a>}
      {kit.cvDocumentId && <a href="/cv">CV</a>}
      {kit.appliedAt && <span className="muted">Applied {formatDate(kit.appliedAt)}</span>}
    </div>
  </article>;
}

export function JobsPage() {
  const [result, setResult] = useState<JobSearchResult | null>(null);
  const [savedSearches, setSavedSearches] = useState<SavedJobSearch[]>([]);
  const [kits, setKits] = useState<JobApplicationWithListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [savingSearch, setSavingSearch] = useState(false);
  const [query, setQuery] = useState('');
  const [remoteOnly, setRemoteOnly] = useState(true);
  const [workFrom, setWorkFrom] = useState<JobWorkFrom>('italy');
  const [sourceFilter, setSourceFilter] = useState('');
  const [postedWithinDays, setPostedWithinDays] = useState('');
  const [sort, setSort] = useState<JobSearchCriteria['sort']>('newest');
  const [selectedId, setSelectedId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [savedName, setSavedName] = useState('');
  const [savedAutopilot, setSavedAutopilot] = useState(true);
  const [savedCadence, setSavedCadence] = useState('360');

  function currentCriteria(): JobSearchCriteria {
    return {
      q: query.trim(),
      remoteOnly,
      workFrom,
      postedWithinDays: postedWithinDays ? Number(postedWithinDays) : null,
      source: sourceFilter,
      sort,
    };
  }

  async function loadResults(page = 1, override?: JobSearchCriteria) {
    const criteria = override ?? currentCriteria();
    setLoading(true);
    setError('');
    try {
      const response = await api<JobSearchResult>(`/opportunities?${buildSearchParams(criteria, page).toString()}`);
      setResult(response);
      setSelectedId((current) => response.items.some((item) => item.id === current) ? current : response.items[0]?.id ?? '');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }

  async function refreshSavedSearches() {
    try {
      setSavedSearches(await api<SavedJobSearch[]>('/opportunities/saved-searches'));
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  async function refreshKits() {
    try {
      setKits(await api<JobApplicationWithListing[]>('/opportunities/applications'));
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  useEffect(() => {
    void Promise.all([loadResults(1), refreshSavedSearches(), refreshKits()]);
  }, []);

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setNotice('');
    void loadResults(1);
  }

  function resetFilters() {
    setQuery('');
    setRemoteOnly(true);
    setWorkFrom('italy');
    setSourceFilter('');
    setPostedWithinDays('');
    setSort('newest');
    setNotice('');
    void loadResults(1, { q: '', remoteOnly: true, workFrom: 'italy', postedWithinDays: null, source: '', sort: 'newest' });
  }

  async function findNewJobs() {
    if (refreshing) return;
    setRefreshing(true);
    setError('');
    setNotice('');
    try {
      const refreshResult = await api<JobRefreshResult>('/opportunities/refresh', 'POST', currentCriteria());
      setNotice(describeRefresh(refreshResult));
      await loadResults(1);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setRefreshing(false);
    }
  }

  async function saveSearch(event: FormEvent) {
    event.preventDefault();
    if (!savedName.trim() || savingSearch) return;
    setSavingSearch(true);
    setError('');
    setNotice('');
    try {
      await api('/opportunities/saved-searches', 'POST', {
        name: savedName.trim(),
        query: currentCriteria(),
        autopilot: savedAutopilot,
        cadenceMinutes: Number(savedCadence),
      });
      setSavedName('');
      await refreshSavedSearches();
      setNotice('Saved search created. Autopilot will check for new jobs while CareerForge runs.');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSavingSearch(false);
    }
  }

  async function runSavedSearchNow(saved: SavedJobSearch) {
    if (busyAction) return;
    setBusyAction(`saved:${saved.id}`);
    setError('');
    setNotice('');
    try {
      const refreshResult = await api<JobRefreshResult>(`/opportunities/saved-searches/${saved.id}/run`, 'POST');
      const queryValues = saved.query;
      setQuery(queryValues.q);
      setRemoteOnly(queryValues.remoteOnly);
      setWorkFrom(queryValues.workFrom);
      setSourceFilter(queryValues.source);
      setPostedWithinDays(queryValues.postedWithinDays ? String(queryValues.postedWithinDays) : '');
      setSort(queryValues.sort);
      setNotice(describeRefresh(refreshResult));
      await Promise.all([loadResults(1, queryValues), refreshSavedSearches()]);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusyAction('');
    }
  }

  async function toggleAutopilot(saved: SavedJobSearch) {
    setError('');
    try {
      await api(`/opportunities/saved-searches/${saved.id}`, 'PATCH', { autopilot: !saved.autopilot });
      await refreshSavedSearches();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  async function removeSavedSearch(saved: SavedJobSearch) {
    setError('');
    try {
      await api(`/opportunities/saved-searches/${saved.id}`, 'DELETE');
      await refreshSavedSearches();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  async function trackJob(job: JobListing) {
    setBusyAction(`track:${job.id}`);
    setError('');
    try {
      await api('/opportunities/applications', 'POST', { jobListingId: job.id });
      await refreshKits();
      setNotice('Job added to your application pipeline.');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusyAction('');
    }
  }

  async function prepareDocument(job: JobListing, kind: 'cover-letter' | 'cv') {
    setBusyAction(`${kind}:${job.id}`);
    setError('');
    setNotice('');
    try {
      await api(`/opportunities/${job.id}/${kind}`, 'POST');
      await refreshKits();
      setNotice(kind === 'cover-letter'
        ? 'Cover letter generation started. Open Applications to review, edit, and accept it.'
        : 'CV generation started. Open CV builder to review, edit, accept, or download it.');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusyAction('');
    }
  }

  const selected = result?.items.find((item) => item.id === selectedId)
    ?? kits.find((kit) => kit.jobListingId === selectedId)?.job
    ?? null;
  const selectedKit = selected ? kits.find((kit) => kit.jobListingId === selected.id) : undefined;
  const totalPages = result?.totalPages ?? 0;

  return <div className="stack">
    <h1>Job search</h1>
    <p className="lede">Search locally gathered remote jobs, keep saved searches on autopilot, and prepare tailored applications. Work from filters use stated remote eligibility; choose Anywhere to include jobs without location details.</p>
    {error && <p className="error" role="alert">{error}</p>}

    <form className="panel stack" onSubmit={submitSearch}>
      <h2>Find jobs</h2>
      <div className="field-grid">
        <label className="field" htmlFor="job-query">Search jobs
          <input id="job-query" value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder="Angular, TypeScript, company..." />
        </label>
        <label className="field" htmlFor="job-work-from">Work from
          <select id="job-work-from" value={workFrom} onChange={(event) => setWorkFrom(event.target.value as JobWorkFrom)}>
            {WORK_FROM_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="field" htmlFor="job-source">Source
          <select id="job-source" value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
            <option value="">All sources</option>
            {SOURCE_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
        <label className="field" htmlFor="job-posted">Posted within
          <select id="job-posted" value={postedWithinDays} onChange={(event) => setPostedWithinDays(event.target.value)}>
            <option value="">Any time</option>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
          </select>
        </label>
        <label className="field" htmlFor="job-sort">Sort by
          <select id="job-sort" value={sort} onChange={(event) => setSort(event.target.value as JobSearchCriteria['sort'])}>
            <option value="newest">Newest first</option>
            <option value="relevance">Best match</option>
          </select>
        </label>
      </div>
      <label className="check" htmlFor="job-remote-only">
        <input id="job-remote-only" type="checkbox" checked={remoteOnly} onChange={(event) => setRemoteOnly(event.target.checked)} />
        Remote only
      </label>
      <div className="action-row">
        <button type="submit" className="primary" disabled={loading}>Search</button>
        <button type="button" disabled={refreshing} onClick={() => void findNewJobs()}>{refreshing ? 'Finding jobs…' : 'Find new jobs'}</button>
        <button type="button" disabled={refreshing || loading} onClick={resetFilters}>Reset filters</button>
      </div>
      {refreshing && <p role="status">Checking Jobicy, Remote OK, Working Nomads, and Remotive for {query.trim() || 'recent roles'}…</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
    </form>

    <section className="panel stack" aria-labelledby="saved-searches-heading">
      <h2 id="saved-searches-heading">Saved searches & autopilot</h2>
      <p className="muted">Autopilot repeats a saved search on its cadence while CareerForge is running. Source links stay credited to the original boards.</p>
      {savedSearches.length > 0 && <ul className="saved-search-list">
        {savedSearches.map((saved) => <li key={saved.id} className="panel stack job-card">
          <div className="action-row">
            <strong>{saved.name}</strong>
            <span className="job-badge">{saved.autopilot ? 'Autopilot on' : 'Autopilot off'}</span>
            <span className="muted">{cadenceLabel(saved.cadenceMinutes)}</span>
          </div>
          <p className="muted">{querySummary(saved)}</p>
          <p className="muted">
            Last run: {saved.lastRunAt ? formatDateTime(saved.lastRunAt) : 'Never'}
            {saved.nextRunAt ? ` · Next: ${formatDateTime(saved.nextRunAt)}` : ''}
          </p>
          {saved.lastError && <p className="notice" role="status">{saved.lastError}</p>}
          <div className="action-row">
            <button type="button" disabled={busyAction === `saved:${saved.id}`} onClick={() => void runSavedSearchNow(saved)}>
              {busyAction === `saved:${saved.id}` ? 'Running…' : 'Run now'}
            </button>
            <button type="button" onClick={() => void toggleAutopilot(saved)}>
              {saved.autopilot ? 'Turn autopilot off' : 'Turn autopilot on'}
            </button>
            <button type="button" onClick={() => void removeSavedSearch(saved)}>Delete search</button>
          </div>
        </li>)}
      </ul>}
      <form className="stack" onSubmit={saveSearch}>
        <div className="field-grid">
          <label className="field" htmlFor="saved-search-name">Search name
            <input id="saved-search-name" value={savedName} onChange={(event) => setSavedName(event.target.value)}
              placeholder="Angular remote from Italy" />
          </label>
          <label className="field" htmlFor="saved-search-cadence">Autopilot cadence
            <select id="saved-search-cadence" value={savedCadence} onChange={(event) => setSavedCadence(event.target.value)}>
              <option value="60">Every hour</option>
              <option value="360">Every 6 hours</option>
              <option value="720">Every 12 hours</option>
              <option value="1440">Every day</option>
            </select>
          </label>
        </div>
        <label className="check" htmlFor="saved-search-autopilot">
          <input id="saved-search-autopilot" type="checkbox" checked={savedAutopilot} onChange={(event) => setSavedAutopilot(event.target.checked)} />
          Run this search on autopilot
        </label>
        <div className="action-row">
          <button type="submit" disabled={savingSearch || !savedName.trim()}>{savingSearch ? 'Saving…' : 'Save current search'}</button>
        </div>
      </form>
    </section>

    <section className="stack" aria-labelledby="job-results-heading">
      <div className="action-row">
        <h2 id="job-results-heading">Jobs</h2>
        {result && !loading && <span className="muted" role="status">{result.total === 1 ? '1 matching job' : `${result.total} matching jobs`}</span>}
      </div>
      {loading && <p role="status">Searching gathered jobs…</p>}
      {!loading && result && result.items.length === 0 && <div className="panel stack">
        <p>No gathered jobs match these filters yet.</p>
        <p className="muted">Try broadening Work from or clearing the query, then gather recent listings from public remote job boards.</p>
        <div className="action-row">
          <button type="button" className="primary" disabled={refreshing} onClick={() => void findNewJobs()}>{refreshing ? 'Finding jobs…' : 'Find new jobs'}</button>
        </div>
      </div>}
      {!loading && result && result.items.length > 0 && <div className="job-workspace">
        <ul className="job-list">
          {result.items.map((item) => {
            const kit = kits.find((entry) => entry.jobListingId === item.id);
            return <li key={item.id}>
              <article className={`panel stack job-card${selected?.id === item.id ? ' job-card-selected' : ''}`}>
                <h3><button type="button" className="job-title" onClick={() => setSelectedId(item.id)}>{item.title}</button></h3>
                <div className="action-row muted">
                  <span>{item.company}</span>
                  <span>{formatDate(item.postedAt)}</span>
                </div>
                <div className="job-badges">
                  <span className="job-badge job-badge-accent">{workModeLabel(item.workMode)}</span>
                  <span className="job-badge">{item.locationRaw || 'Location not specified'}</span>
                  <span className="job-badge">{sourceName(item.source)}</span>
                  {kit && <span className="job-badge">Tracked: {statusLabel(kit.status)}</span>}
                </div>
                {item.tags.length > 0 && <p className="muted">{item.tags.slice(0, 6).join(' · ')}</p>}
              </article>
            </li>;
          })}
        </ul>
        {selected && <article className="panel stack job-detail" aria-label="Job details">
          <div className="action-row muted">
            <span>{sourceName(selected.source)}</span>
            <span>{formatDate(selected.postedAt)}</span>
            <span>{workModeLabel(selected.workMode)}</span>
          </div>
          <h2>{selected.title}</h2>
          <p>{selected.company}{selected.locationRaw ? ` · ${selected.locationRaw}` : ''}</p>
          <div className="job-badges">
            <span className="job-badge job-badge-accent">{workModeLabel(selected.workMode)}</span>
            <span className="job-badge">{sourceName(selected.source)}</span>
            {selected.salary && <span className="job-badge">{selected.salary}</span>}
            {selected.remoteRegions.length > 0 && <span className="job-badge">Eligibility: {selected.remoteRegions.map(regionLabel).join(', ')}</span>}
          </div>
          <p className="muted">Remote evidence: {selected.remoteEvidence || selected.locationRaw || 'Not specified'}</p>
          {selected.description && <div className="job-description">{selected.description}</div>}
          <div className="action-row">
            {!selectedKit && <button type="button" disabled={busyAction === `track:${selected.id}`} onClick={() => void trackJob(selected)}>
              {busyAction === `track:${selected.id}` ? 'Tracking…' : 'Track job'}
            </button>}
            {selectedKit && <span className="muted">Pipeline: {statusLabel(selectedKit.status)}</span>}
            <button type="button" disabled={busyAction === `cover-letter:${selected.id}`} onClick={() => void prepareDocument(selected, 'cover-letter')}>
              {busyAction === `cover-letter:${selected.id}` ? 'Preparing…' : 'Prepare cover letter'}
            </button>
            <button type="button" disabled={busyAction === `cv:${selected.id}`} onClick={() => void prepareDocument(selected, 'cv')}>
              {busyAction === `cv:${selected.id}` ? 'Preparing…' : 'Tailor CV'}
            </button>
            <a href={selected.url} target="_blank" rel="noopener noreferrer">Open original job page</a>
          </div>
          {selectedKit?.applicationId && <p className="muted">Cover letter: <a href="/applications">Open in Applications</a></p>}
          {selectedKit?.cvDocumentId && <p className="muted">CV: <a href="/cv">Open in CV builder</a></p>}
        </article>}
      </div>}
      {result && result.totalPages > 1 && <div className="action-row">
        <button type="button" disabled={result.page <= 1 || loading} onClick={() => void loadResults(result.page - 1)}>Previous</button>
        <span className="muted">Page {result.page} of {totalPages}</span>
        <button type="button" disabled={result.page >= result.totalPages || loading} onClick={() => void loadResults(result.page + 1)}>Next</button>
      </div>}
    </section>

    <section className="panel stack" aria-labelledby="pipeline-heading">
      <h2 id="pipeline-heading">Application pipeline</h2>
      <p className="muted">Track a job, prepare tailored documents, and move it through your application stages. Autopilot prepares drafts; you submit applications yourself.</p>
      {kits.length === 0 ? <p className="muted">No tracked jobs yet. Track a result above to start an application.</p> : <ul className="pipeline-list">
        {kits.map((kit) => <li key={kit.id}><PipelineCard kit={kit} onUpdate={refreshKits} onError={setError} /></li>)}
      </ul>}
    </section>
  </div>;
}
