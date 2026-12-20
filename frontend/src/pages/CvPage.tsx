import { useEffect, useState, type FormEvent } from 'react';
import type { CvDocument, SourceFile } from '../../../shared/contracts.js';
import { api, errorMessage } from '../api.js';
import { DocumentFilesInput } from '../file-picker.js';
import { JobConsole } from '../job-console.js';
import { useGenerationJob } from '../use-generation-job.js';
import { CV_PDF_STYLES, createCvPdf, cvDocumentTitle, cvFileSlug } from '../cv-pdf.js';

function downloadMarkdown(document: CvDocument, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = `${cvFileSlug(document.title || cvDocumentTitle(content, 'CV'))}.md`;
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
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [pdfStyle, setPdfStyle] = useState(CV_PDF_STYLES[0].id);
  const job = useGenerationJob({
    kind: 'cv',
    targetId: item.id,
    endpoint: `/cv/${item.id}/generate`,
    onFinished: onUpdate,
  });

  useEffect(() => { setDraft(item.content); }, [item.content]);
  useEffect(() => { setRevisionNotes(item.revisionNotes); }, [item.revisionNotes]);

  async function patch(body: Record<string, unknown>) {
    if (busy || job.running) return;
    setBusy(true);
    setActionError('');
    try {
      await api(`/cv/${item.id}`, 'PATCH', body);
      await onUpdate();
    } catch (failure) {
      setActionError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy || job.running) return;
    if (!window.confirm('Delete this CV?')) return;
    setBusy(true);
    setActionError('');
    try {
      await api(`/cv/${item.id}`, 'DELETE');
      await onUpdate();
    } catch (failure) {
      setActionError(errorMessage(failure));
      setBusy(false);
    }
  }

  function downloadPdf() {
    try {
      setActionError('');
      const displayTitle = item.title || cvDocumentTitle(draft, 'CV');
      const blob = createCvPdf(draft, pdfStyle, displayTitle);
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = `${cvFileSlug(displayTitle)}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (failure) {
      setActionError(errorMessage(failure));
    }
  }

  const error = actionError || job.error;
  const hasContent = Boolean(item.content || draft);
  const activePdfStyle = CV_PDF_STYLES.find((style) => style.id === pdfStyle) ?? CV_PDF_STYLES[0];
  const activity = job.events.length > 0
    ? <details className="job-log">
      <summary>Model activity · {job.status ?? 'done'}</summary>
      <JobConsole events={job.events} status={job.status} />
    </details>
    : null;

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
    {job.warning && <p className="notice" role="status">{job.warning}</p>}
    {job.running ? <div className="stack">
      <div className="action-row">
        <h3>Generating a CV…</h3>
        <button type="button" disabled={!job.jobId} onClick={() => void job.cancel()}>Cancel generation</button>
      </div>
      <JobConsole events={job.events} status={job.status} />
    </div> : hasContent ? <div className="stack">
      <label className="field" htmlFor={`cv-content-${item.id}`}>CV draft (Markdown)
        <textarea id={`cv-content-${item.id}`} rows={18} value={draft} onChange={(event) => setDraft(event.target.value)} />
      </label>
      <label className="field" htmlFor={`cv-revision-${item.id}`}>What did you change, and why? (helps future CVs)
        <textarea id={`cv-revision-${item.id}`} rows={2} value={revisionNotes} onChange={(event) => setRevisionNotes(event.target.value)}
          placeholder="e.g. moved React experience above education, tightened the summary" />
      </label>
      <div className="action-row">
        {!item.successful && <button type="button" className="primary" disabled={busy || job.running || !draft.trim()}
          onClick={() => patch({ content: draft, successful: true, revisionNotes })}>
          {busy ? 'Working…' : 'Accept CV & learn'}
        </button>}
        <button type="button" disabled={busy || job.running || !draft.trim() || (draft === item.content && revisionNotes === item.revisionNotes)}
          onClick={() => patch({ content: draft, revisionNotes })}>Save draft</button>
        {item.successful
          ? <button type="button" disabled={busy || job.running} onClick={() => patch({ successful: false })}>Unaccept</button>
          : <button type="button" disabled={busy || job.running} onClick={() => void job.start(selectedModel)}>Regenerate CV</button>}
        <button type="button" disabled={busy || job.running} onClick={remove}>Delete</button>
      </div>
      <div className="action-row">
        <label className="field short" htmlFor={`cv-pdf-style-${item.id}`}>PDF style
          <select id={`cv-pdf-style-${item.id}`} value={pdfStyle} onChange={(event) => setPdfStyle(event.target.value)}
            disabled={busy || job.running || !draft.trim()}>
            {CV_PDF_STYLES.map((style) => <option key={style.id} value={style.id}>{style.label}</option>)}
          </select>
        </label>
        <button type="button" disabled={busy || job.running || !draft.trim()} onClick={downloadPdf}>Download PDF</button>
        <button type="button" disabled={busy || job.running || !draft.trim()} onClick={() => downloadMarkdown(item, draft)}>Download .md</button>
        <span className="muted">{activePdfStyle.description}</span>
      </div>
      {item.successful && <p className="muted" role="status">Accepted. Future CVs learn from your final version and edits.</p>}
      {activity}
    </div> : <div className="stack">
      <div className="action-row">
        <button type="button" className="primary" disabled={busy || job.running} onClick={() => void job.start(selectedModel)}>Generate CV</button>
      </div>
      {activity}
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

  async function refresh() {
    try {
      setItems(await api<CvDocument[]>('/cv'));
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  async function load() {
    setLoading(true);
    await refresh();
    setLoading(false);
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
      await refresh();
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
          <CvCard key={item.id} item={item} onUpdate={refresh} selectedModel={selectedModel} />
        )}
      </div>}
  </div>;
}
