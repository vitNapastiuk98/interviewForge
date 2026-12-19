import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Application, LlmEvent, SourceFile } from '../../../shared/contracts.js';
import { api, errorMessage, stream } from '../api.js';
import { DocumentFilesInput } from '../file-picker.js';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'No link';
  }
}

function ApplicationCard({ app, onUpdate, selectedModel }: {
  app: Application;
  onUpdate: () => Promise<void> | void;
  selectedModel: string;
}) {
  const [draft, setDraft] = useState(app.coverLetter);
  const [revisionNotes, setRevisionNotes] = useState(app.revisionNotes);
  const [generating, setGenerating] = useState(false);
  const [tokenBuffer, setTokenBuffer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const controller = useRef<AbortController | null>(null);

  useEffect(() => { setDraft(app.coverLetter); }, [app.coverLetter]);
  useEffect(() => { setRevisionNotes(app.revisionNotes); }, [app.revisionNotes]);
  useEffect(() => () => controller.current?.abort(), []);

  async function generate() {
    if (generating || busy) return;
    setGenerating(true);
    setError('');
    setWarning('');
    setTokenBuffer('');
    const abort = new AbortController();
    controller.current = abort;
    try {
      await stream<string>(`/applications/${app.id}/generate`, selectedModel ? { model: selectedModel } : {}, abort.signal, (event: LlmEvent) => {
        if (event.type === 'token') {
          const text = (event.payload as { text?: string } | undefined)?.text ?? '';
          setTokenBuffer((prev) => (prev + text).slice(-4000));
        }
        if (event.type === 'warning') setWarning((event.payload as { warning?: string } | undefined)?.warning ?? '');
      });
      await onUpdate();
    } catch (failure) {
      if (!abort.signal.aborted) setError(errorMessage(failure));
    } finally {
      setGenerating(false);
      controller.current = null;
    }
  }

  async function patch(body: Record<string, unknown>) {
    if (busy || generating) return;
    setBusy(true);
    setError('');
    try {
      await api(`/applications/${app.id}`, 'PATCH', body);
      await onUpdate();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const hasLetter = Boolean(app.coverLetter || draft);

  return <article className="panel stack">
    <div className="action-row muted">
      <span>{app.jobTitle || hostOf(app.jobUrl)}</span>
      {app.company && <span>{app.company}</span>}
      <span>{new Date(app.createdAt).toLocaleDateString()}</span>
      {app.successful && <span>Accepted</span>}
    </div>
    {app.jobUrl && <p><a href={app.jobUrl} target="_blank" rel="noopener noreferrer">{app.jobUrl}</a></p>}
    {app.files.length > 0 && <details>
      <summary>Files · {app.files.length}</summary>
      <ul>{app.files.map((file) => <li key={file.name}>{file.name} <span className="muted">({file.text.length} characters)</span></li>)}</ul>
    </details>}
    {app.jobDescription && <details>
      <summary>Job description</summary>
      <pre style={{ whiteSpace: 'pre-wrap' }}>{app.jobDescription}</pre>
    </details>}
    {app.userInput && <details>
      <summary>Your notes</summary>
      <p>{app.userInput}</p>
    </details>}
    {error && <p className="error" role="alert">{error}</p>}
    {warning && <p className="notice" role="status">{warning}</p>}
    {generating ? <div className="stack">
      <h3>Generating a cover letter…</h3>
      <pre style={{ whiteSpace: 'pre-wrap' }}>{tokenBuffer || 'Waiting for local model…'}</pre>
    </div> : hasLetter ? <div className="stack">
      <label className="field" htmlFor={`letter-${app.id}`}>Cover letter draft
        <textarea id={`letter-${app.id}`} rows={16} value={draft} onChange={(event) => setDraft(event.target.value)} />
      </label>
      <label className="field" htmlFor={`revision-${app.id}`}>What did you change, and why? (helps future drafts)
        <textarea id={`revision-${app.id}`} rows={2} value={revisionNotes} onChange={(event) => setRevisionNotes(event.target.value)}
          placeholder="e.g. shortened the intro, emphasized React hooks experience" />
      </label>
      <div className="action-row">
        {!app.successful && <button type="button" className="primary" disabled={busy || generating || !draft.trim()}
          onClick={() => patch({ coverLetter: draft, successful: true, revisionNotes })}>
          {busy ? 'Working…' : 'Accept & learn'}
        </button>}
        <button type="button" disabled={busy || generating || !draft.trim() || (draft === app.coverLetter && revisionNotes === app.revisionNotes)}
          onClick={() => patch({ coverLetter: draft, revisionNotes })}>Save draft</button>
        {app.successful
          ? <button type="button" disabled={busy || generating} onClick={() => patch({ successful: false })}>Unaccept</button>
          : <button type="button" disabled={busy || generating} onClick={generate}>Regenerate draft</button>}
      </div>
      {app.successful && <p className="muted" role="status">Accepted. Future cover letters learn from your final version and edits.</p>}
    </div> : <div className="action-row">
      <button type="button" className="primary" disabled={busy || generating} onClick={generate}>Generate cover letter</button>
    </div>}
  </article>;
}

export function ApplicationsPage() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [jobUrl, setJobUrl] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [files, setFiles] = useState<SourceFile[]>([]);
  const [userInput, setUserInput] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void load();
    void loadModels();
  }, []);

  async function loadModels() {
    try {
      const response = await api<{ models: { name: string }[] }>('/models');
      const modelNames = response.models.map((model) => model.name);
      setModels(modelNames);
      setSelectedModel((current) => current || modelNames[0] || '');
    } catch {
      setModels([]);
    }
  }

  async function load() {
    setLoading(true);
    try {
      const data = await api<Application[]>('/applications');
      setApplications(data);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setError('');
    try {
      await api('/applications', 'POST', {
        jobUrl: jobUrl.trim(), files, userInput, jobDescription,
        cvFileName: files[0]?.name ?? '', cvText: '',
      });
      setJobUrl('');
      setJobDescription('');
      setFiles([]);
      setUserInput('');
      await load();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setCreating(false);
    }
  }

  return <div className="stack">
    <h1>Applications</h1>
    <p className="lede">Add a job link and your files, generate a tailored cover letter, then edit and accept it. Accepted revisions teach the next draft.</p>
    {error && <p className="error" role="alert">{error}</p>}
    <form className="panel stack" onSubmit={create}>
      <h2>New application</h2>
      <label className="field" htmlFor="jobUrl">Job link
        <input id="jobUrl" type="url" required value={jobUrl} placeholder="https://example.com/job"
          onChange={(event) => setJobUrl(event.target.value)} />
      </label>
      <DocumentFilesInput id="application-files" files={files} onChange={setFiles} onError={setError} disabled={creating} />
      <label className="field" htmlFor="jobDescription">Job description (optional if the link is readable)
        <textarea id="jobDescription" rows={4} value={jobDescription}
          onChange={(event) => setJobDescription(event.target.value)}
          placeholder="Paste the job description if the link is behind a login or blocks readers" />
      </label>
      <label className="field" htmlFor="userInput">Notes (optional)
        <textarea id="userInput" rows={3} value={userInput}
          onChange={(event) => setUserInput(event.target.value)}
          placeholder="Any specific points to highlight or changes to consider" />
      </label>
      {models.length > 0 && <label className="field" htmlFor="model">Model
        <select id="model" value={selectedModel} onChange={(event) => setSelectedModel(event.target.value)}>
          {models.map((model) => <option key={model} value={model}>{model}</option>)}
        </select>
      </label>}
      <button type="submit" disabled={creating}>{creating ? 'Saving…' : 'Add application'}</button>
    </form>
    {loading ? <p role="status">Loading…</p> : applications.length === 0 ? <p>No applications yet. Add one above.</p> :
      <div className="stack">
        <h2>Applications</h2>
        {applications.map((app) =>
          <ApplicationCard key={app.id} app={app} onUpdate={load} selectedModel={selectedModel} />
        )}
      </div>}
  </div>;
}
