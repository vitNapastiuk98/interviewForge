import { useCallback, useEffect, useRef, useState } from 'react';
import type { JobDetail, JobEvent, JobStatus, JobSummary } from '../../shared/contracts.js';
import { api, errorMessage, subscribeEvents } from './api.js';

interface JobHookOptions {
  kind: string;
  targetId: string;
  endpoint: string;
  onFinished: () => Promise<void> | void;
}

export function useGenerationJob({ kind, targetId, endpoint, onFinished }: JobHookOptions) {
  const [events, setEvents] = useState<JobEvent[]>([]);
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [warning, setWarning] = useState('');
  const [error, setError] = useState('');
  const subscription = useRef<AbortController | null>(null);
  const finished = useRef(onFinished);
  finished.current = onFinished;

  const follow = useCallback(async (id: string, signal: AbortSignal) => {
    setRunning(true);
    setStatus('running');
    setWarning('');
    try {
      await subscribeEvents<JobEvent>(`/jobs/${id}/events`, signal, (event) => {
        setEvents((previous) => [...previous, event].slice(-800));
        if (event.type === 'warning') {
          setWarning((event.payload as { warning?: string } | undefined)?.warning ?? '');
        }
        if (event.type === 'error') {
          setError((event.payload as { error?: string } | undefined)?.error ?? 'Generation failed');
        }
        if (event.type === 'done') {
          const payload = event.payload as { status?: JobStatus; error?: string } | undefined;
          const next = payload?.status ?? 'completed';
          setStatus(next);
          if (next === 'canceled') setWarning('Generation canceled.');
          if (next === 'failed' && payload?.error) setError(payload.error);
        }
      });
    } catch (failure) {
      if (!signal.aborted) {
        setError(errorMessage(failure));
        setStatus('failed');
      }
    } finally {
      if (!signal.aborted) {
        try {
          await finished.current();
        } finally {
          setRunning(false);
        }
      }
    }
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({ kind, targetId, limit: '1' });
    void api<JobSummary[]>(`/jobs?${query}`, 'GET', undefined, abort.signal).then(async (jobs) => {
      const latest = jobs[0];
      if (!latest || abort.signal.aborted) return;
      setJobId(latest.id);
      if (latest.status === 'running') {
        await follow(latest.id, abort.signal);
        return;
      }
      const detail = await api<JobDetail>(`/jobs/${latest.id}`, 'GET', undefined, abort.signal);
      if (abort.signal.aborted) return;
      setEvents(detail.events);
      setStatus(detail.status);
      if (detail.status === 'failed' && detail.error) setError(detail.error);
    }).catch(() => undefined);
    return () => {
      abort.abort();
    };
  }, [kind, targetId, follow]);

  useEffect(() => () => subscription.current?.abort(), []);

  async function start(model?: string) {
    if (running) return;
    subscription.current?.abort();
    const abort = new AbortController();
    subscription.current = abort;
    setError('');
    setWarning('');
    setEvents([]);
    setJobId(null);
    setStatus('running');
    setRunning(true);
    try {
      const started = await api<{ jobId: string }>(endpoint, 'POST', model ? { model } : {}, abort.signal);
      if (abort.signal.aborted) return;
      setJobId(started.jobId);
      await follow(started.jobId, abort.signal);
    } catch (failure) {
      if (!abort.signal.aborted) {
        setError(errorMessage(failure));
        setStatus(null);
        setRunning(false);
      }
    }
  }

  async function cancel() {
    if (!jobId) return;
    try {
      await api(`/jobs/${jobId}/cancel`, 'POST', {});
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  return { events, status, jobId, running, warning, error, start, cancel };
}
