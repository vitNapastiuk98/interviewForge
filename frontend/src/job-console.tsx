import type { JobEvent } from '../../shared/contracts.js';

function summaryOf(event: JobEvent): string {
  const payload = event.payload as Record<string, unknown> | string | undefined;
  const field = (name: string): string => {
    if (payload && typeof payload === 'object' && typeof payload[name] === 'string') return payload[name] as string;
    return '';
  };
  switch (event.type) {
    case 'status':
      return field('message') || 'working';
    case 'retry':
      return `retrying (${field('reason') || 'retry'})`;
    case 'warning':
      return field('warning') || 'warning';
    case 'result':
      return 'result saved';
    case 'error':
      return field('error') || 'generation failed';
    case 'done':
      return field('status') === 'canceled' ? 'canceled' : `finished${field('status') ? ` (${field('status')})` : ''}`;
    default:
      return event.type;
  }
}

interface ConsoleEntry {
  key: string;
  type: string;
  at: string;
  text: string;
}

export function JobConsole({ events, status }: { events: JobEvent[]; status?: string | null }) {
  const entries: ConsoleEntry[] = [];
  let stream = '';
  let streamAt = '';
  let streamKey = '';
  const flush = () => {
    if (!stream) return;
    entries.push({ key: streamKey, type: 'token', at: streamAt, text: stream });
    stream = '';
  };
  for (const event of events) {
    if (event.type === 'token') {
      if (!stream) {
        streamAt = event.at;
        streamKey = `stream-${event.seq}`;
      }
      stream += (event.payload as { text?: string } | undefined)?.text ?? '';
      continue;
    }
    flush();
    entries.push({ key: `event-${event.seq}`, type: event.type, at: event.at, text: summaryOf(event) });
  }
  flush();

  return <div className="job-console" role="log" aria-label="Model activity log">
    {entries.length === 0 && <p className="muted">Waiting for model activity…</p>}
    {entries.map((entry) => <div key={entry.key} className={`job-entry job-${entry.type}`}>
      <div className="job-line">
        <span className="job-time">{new Date(entry.at).toLocaleTimeString()}</span>
        <span className="job-kind">{entry.type === 'token' ? 'stream' : entry.type}</span>
        {entry.type !== 'token' && <span>{entry.text}</span>}
      </div>
      {entry.type === 'token' && <pre className="job-stream">{entry.text}</pre>}
    </div>)}
    {status === 'running' && <p className="muted" role="status">Model is working…</p>}
  </div>;
}
