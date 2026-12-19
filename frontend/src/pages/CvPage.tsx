import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CvDocument, LlmEvent, SourceFile } from '../../../shared/contracts.js';
import { api, errorMessage, stream } from '../api.js';
import { DocumentFilesInput } from '../file-picker.js';

function downloadMarkdown(document: CvDocument) {
  const blob = new Blob([document.content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement('a');
  const name = (document.title || 'cv').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cv';
  anchor.href = url;
  anchor.download = `${name}.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function CvCard({ item, onUpdate, selectedModel }: {
  item: CvDocument;
  onUpdate: () => Promise<void> | void;
  selectedModel: string;
}) {
  const [draft, setDraft] = useState(item.content);
  const [revisionNotes, setRevisionNotes] = useState(item.revisionNotes);
  const [generating, setGenerating] = useState(false);
  const [tokenBuffer, setTokenBuffer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const controller = useRef<AbortController | null>(null);

  useEffect(() => { setDraft(item.content); }, [item.content]);
  useEffect(() => { setRevisionNotes(item.revisionNotes); }, [item.revisionNotes]);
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
      await stream<string>(`/cv/${item.id}/generate`, selectedModel ? { model: selectedModel } : {}, abort.signal, (event: LlmEvent) => {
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
      await api(`/cv/${item.id}`, 'PATCH', body);
      await onUpdate();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy || generating) return;
    if (!window.confirm('Delete this CV?')) return;
    setBusy(true);
    setError('');
    try {
      await api(`/cv/${item.id}`, 'DELETE');
      await onUpdate();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  const hasContent = Boolean(item.content || draft);

  return <article className="panel stack">
    <div className="action-row muted">
      <span>{item.title || 'Untitled CV'}</span>
      <span>{new Date(item.createdAt).toLocaleDateString()}</span>
      {item.successful && <span>Accepted</span>}
    </div>
    {item.jobUrl && <p><a href={item.jobUrl} target="_blank" rel="noopener noreferrer">{item.jobUrl}</a></p>}
    {item.files.length > 0 && <details>
      <summary>Files · {item.files.length}</summary>
      <ul>{item.files.map((file) => <li key={file.name}>{file.name} <span className="muted">({file.text.length} characters)</span></li>)}</ul>
    </details>}
    {item.jobDescription && <details>
      <summary>Job description</summary>
      <pre style={{ whiteSpace: 'pre-wrap' }}>{item.jobDescription}</pre>
    </details>}
    {item.userInput && <details>
      <summary>Your notes</summary>
      <p>{item.userInput}</p>
    </details>}
    {error && <p className="error" role="alert">{error}</p>}
    {warning && <p className="notice" role="status">{warning}</p>}
    {generating ? <div className="stack">
      <h3>Generating a CV…</h3>
      <pre style={{ whiteSpace: 'pre-wrap' }}>{tokenBuffer || 'Waiting for local model…'}</pre>
    </div> : hasContent ? <div className="stack">
      <label className="field" htmlFor={`cv-content-${item.id}`}>CV draft (Markdown)
        <textarea id={`cv-content-${item.id}`} rows={18} value={draft} onChange={(event) => setDraft(event.target.value)} />
      </label>
      <label className="field" htmlFor={`cv-revision-${item.id}`}>What did you change, and why? (helps future CVs)
        <textarea id={`cv-revision-${item.id}`} rows={2} value={revisionNotes} onChange={(event) => setRevisionNotes(event.target.value)}
          placeholder="e.g. moved React experience above education, tightened the summary" />
      </label>
      <div className="action-row">
        {!item.successful && <button type="button" className="primary" disabled={busy || generating || !draft.trim()}
          onClick={() => patch({ content: draft, successful: true, revisionNotes })}>
          {busy ? 'Working…' : 'Accept CV & learn'}
        </button>}
        <button type="button" disabled={busy || generating || !draft.trim() || (draft === item.content && revisionNotes === item.revisionNotes)}
          onClick={() => patch({ content: draft, revisionNotes })}>Save draft</button>
        {item.successful
          ? <button type="button" disabled={busy || generating} onClick={() => patch({ successful: false })}>Unaccept</button>
          : <button type="button" disabled={busy || generating} onClick={generate}>Regenerate CV</button>}
        <button type="button" disabled={busy || generating || !item.content} onClick={() => downloadMarkdown(item)}>Download .md</button>
        <button type="button" disabled={busy || generating} onClick={remove}>Delete</button>
      </div>
      {item.successful && <p className="muted" role="status">Accepted. Future CVs learn from your final version and edits.</p>}
    </div> : <div className="action-row">
      <button type="button" className="primary" disabled={busy || generating} onClick={generate}>Generate CV</button>
    </div>}
  </article>;
}

export function CvPage() {
  const [items, setItems] = useState<CvDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [title, setTitle] = useState('');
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
      setItems(await api<CvDocument[]>('/cv'));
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
      await api('/cv', 'POST', { title: title.trim(), jobUrl: jobUrl.trim(), jobDescription, files, userInput });
      setTitle('');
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
    <h1>CV builder</h1>
    <p className="lede">Upload your files and a job link, generate a tailored Markdown CV, then edit and accept it. Accepted revisions teach the next CV.</p>
    {error && <p className="error" role="alert">{error}</p>}
    <form className="panel stack" onSubmit={create}>
      <h2>New CV</h2>
      <label className="field" htmlFor="cvTitle">Target role or title (optional)
        <input id="cvTitle" type="text" maxLength={200} value={title} placeholder="Frontend Developer"
          onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="field" htmlFor="cvJobUrl">Job link (optional)
        <input id="cvJobUrl" type="url" value={jobUrl} placeholder="https://example.com/job"
          onChange={(event) => setJobUrl(event.target.value)} />
      </label>
      <DocumentFilesInput id="cv-files" files={files} onChange={setFiles} onError={setError} disabled={creating} />
      <label className="field" htmlFor="cvJobDescription">Job description (optional)
        <textarea id="cvJobDescription" rows={4} value={jobDescription}
          onChange={(event) => setJobDescription(event.target.value)}
          placeholder="Paste the job description if you want the CV tailored to specific requirements" />
      </label>
      <label className="field" htmlFor="cvNotes">Notes (optional)
        <textarea id="cvNotes" rows={3} value={userInput}
          onChange={(event) => setUserInput(event.target.value)}
          placeholder="Skills, achievements, or changes to highlight" />
      </label>
      {models.length > 0 && <label className="field" htmlFor="cvModel">Model
        <select id="cvModel" value={selectedModel} onChange={(event) => setSelectedModel(event.target.value)}>
          {models.map((model) => <option key={model} value={model}>{model}</option>)}
        </select>
      </label>}
      <button type="submit" disabled={creating}>{creating ? 'Saving…' : 'Add CV'}</button>
    </form>
    {loading ? <p role="status">Loading…</p> : items.length === 0 ? <p>No CVs yet. Add one above.</p> :
      <div className="stack">
        <h2>Saved CVs</h2>
        {items.map((item) =>
          <CvCard key={item.id} item={item} onUpdate={load} selectedModel={selectedModel} />
        )}
      </div>}
  </div>;
}
