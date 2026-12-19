import { useRef, useState } from 'react';
import type { SourceFile } from '../../shared/contracts.js';
import { errorMessage } from './api.js';
import { extractDocument } from './cv.js';

export function DocumentFilesInput({ id, files, onChange, onError, disabled = false }: {
  id: string;
  files: SourceFile[];
  onChange: (files: SourceFile[]) => void;
  onError: (message: string) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const [reading, setReading] = useState(false);

  async function add(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    if (input.current) input.current.value = '';
    if (picked.length === 0) return;
    setReading(true);
    try {
      const extracted: SourceFile[] = [];
      for (const file of picked) {
        try {
          extracted.push(await extractDocument(file));
        } catch (failure) {
          onError(`${file.name}: ${errorMessage(failure)}`);
        }
      }
      if (extracted.length > 0) {
        onChange([...files.filter((existing) => !extracted.some((file) => file.name === existing.name)), ...extracted]);
      }
    } finally {
      setReading(false);
    }
  }

  return <div className="stack">
    <label className="field" htmlFor={id}>Files (CV, certificates, notes)
      <input id={id} type="file" ref={input} multiple accept=".pdf,.txt,.md,.markdown,.json"
        disabled={disabled || reading} onChange={add} />
    </label>
    {reading && <p className="muted" role="status">Reading files…</p>}
    {files.length > 0 && <ul className="results" aria-label="Loaded files">
      {files.map((file) => <li key={file.name}>
        <strong>{file.name}</strong> <span className="muted">({file.text.length} characters)</span>{' '}
        <button type="button" disabled={disabled || reading} onClick={() => onChange(files.filter((item) => item.name !== file.name))}>Remove</button>
      </li>)}
    </ul>}
  </div>;
}
