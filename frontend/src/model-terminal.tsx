import { useEffect, useMemo, useRef, useState } from 'react';
import type { ActivityEvent } from '../../shared/contracts.js';
import { subscribeEvents } from './api.js';

interface TerminalRow {
  key: string;
  kind: string;
  at: string;
  text: string;
}

function buildRows(events: ActivityEvent[]): TerminalRow[] {
  const rows: TerminalRow[] = [];
  let stream = '';
  let streamAt = '';
  let streamKey = '';
  const flush = () => {
    if (!stream) return;
    rows.push({ key: streamKey, kind: 'token', at: streamAt, text: stream });
    stream = '';
  };
  for (const event of events) {
    if (event.kind === 'token') {
      if (!stream) {
        streamAt = event.at;
        streamKey = `stream-${event.seq}`;
      }
      stream += event.text ?? '';
      continue;
    }
    flush();
    if (event.kind === 'request') {
      const mode = event.structured ? 'structured JSON' : 'text';
      rows.push({
        key: `request-${event.seq}`,
        kind: 'request',
        at: event.at,
        text: `${event.text ?? 'request'} · ${event.model ?? 'model'} · ${mode} · prompt ${event.promptChars ?? 0} chars`,
      });
    } else if (event.kind === 'done') {
      const seconds = ((event.elapsedMs ?? 0) / 1000).toFixed(1);
      const kb = ((event.bytes ?? 0) / 1024).toFixed(1);
      rows.push({
        key: `done-${event.seq}`,
        kind: 'done',
        at: event.at,
        text: `${event.outcome ?? 'complete'} · ${seconds}s · ${kb} KB · ${event.url ?? ''}`,
      });
    } else if (event.kind === 'error') {
      const seconds = ((event.elapsedMs ?? 0) / 1000).toFixed(1);
      rows.push({ key: `error-${event.seq}`, kind: 'error', at: event.at, text: `${event.error ?? 'request failed'} · ${seconds}s` });
    } else {
      rows.push({ key: `info-${event.seq}`, kind: 'info', at: event.at, text: event.text ?? '' });
    }
  }
  flush();
  return rows;
}

export function ModelTerminal({ open, onClose, onActiveChange }: {
  open: boolean;
  onClose: () => void;
  onActiveChange: (active: number) => void;
}) {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<'connecting' | 'live' | 'offline'>('connecting');
  const lastSeq = useRef(0);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stopped = false;
    let controller: AbortController | undefined;
    let retry: number | undefined;
    const connect = async () => {
      controller = new AbortController();
      setStatus('connecting');
      setEvents([]);
      lastSeq.current = 0;
      try {
        await subscribeEvents<ActivityEvent>('/activity/events', controller.signal, (event) => {
          if (stopped) return;
          setEvents((previous) => {
            if (event.seq <= lastSeq.current) return previous;
            lastSeq.current = event.seq;
            const next = [...previous, event];
            return next.length > 1200 ? next.slice(-1200) : next;
          });
        }, () => {
          if (!stopped) {
            setConnected(true);
            setStatus('live');
          }
        });
      } catch {
        if (stopped) return;
      } finally {
        setConnected(false);
        if (!stopped) {
          setStatus('offline');
          retry = window.setTimeout(() => {
            void connect();
          }, 1500);
        }
      }
    };
    void connect();
    return () => {
      stopped = true;
      if (retry) window.clearTimeout(retry);
      controller?.abort();
    };
  }, []);

  const active = useMemo(() => {
    const requests = new Map<string, boolean>();
    for (const event of events) {
      requests.set(`${event.requestId}:${event.attempt}`, event.kind === 'request');
    }
    let count = 0;
    for (const value of requests.values()) if (value) count++;
    return count;
  }, [events]);

  useEffect(() => {
    onActiveChange(active);
  }, [active, onActiveChange]);

  const rows = useMemo(() => buildRows(events), [events]);

  useEffect(() => {
    if (!open) return;
    const element = logRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [open, rows]);

  return <section id="model-terminal" className="model-terminal" hidden={!open} aria-label="Model activity terminal">
    {open && <>
      <header className="model-terminal-head">
        <strong>Model activity</strong>
        <span className="muted" role="status">{active > 0 ? `running ${active}` : connected ? 'watching' : status === 'connecting' ? 'connecting…' : 'reconnecting…'}</span>
        <button type="button" onClick={() => setEvents([])}>Clear</button>
        <button type="button" onClick={onClose}>Close</button>
      </header>
      <div className="model-terminal-body" ref={logRef} role="log" aria-label="Live model output" tabIndex={0}>
        {rows.length === 0
          ? <p className="muted">No model activity yet. Start a generation to watch requests and model tokens here.</p>
          : rows.map((row) => <div key={row.key} className={`job-entry job-${row.kind}`}>
            <div className="job-line">
              <span className="job-time">{new Date(row.at).toLocaleTimeString()}</span>
              <span className="job-kind">{row.kind === 'token' ? 'stream' : row.kind}</span>
              {row.kind !== 'token' && <span>{row.text}</span>}
            </div>
            {row.kind === 'token' && <pre className="job-stream">{row.text}</pre>}
          </div>)}
      </div>
    </>}
  </section>;
}
