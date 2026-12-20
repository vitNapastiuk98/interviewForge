import { Injectable, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { JobDetail, JobEvent, JobStatus, JobSummary, LlmEvent } from '../shared/contracts.js';

interface RunContext {
  signal: AbortSignal;
  requestId: string;
  emit: (event: LlmEvent) => void;
}

interface StartInput {
  kind: string;
  targetId: string;
  model: string;
  run: (context: RunContext) => Promise<void>;
}

interface JobInternal {
  id: string;
  kind: string;
  targetId: string;
  model: string;
  status: JobStatus;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  events: JobEvent[];
  requestId: string;
  controller: AbortController;
  waiters: Set<() => void>;
  terminal: boolean;
}

interface JobFilter {
  kind?: string;
  targetId?: string;
  status?: string;
  limit?: number;
}

const MAX_JOBS = 50;

@Injectable()
export class JobsService implements OnModuleDestroy {
  private readonly jobs = new Map<string, JobInternal>();
  private readonly order: string[] = [];

  onModuleDestroy() {
    for (const job of this.jobs.values()) {
      if (!job.terminal) job.controller.abort(new Error('Server shutting down'));
    }
  }

  start(input: StartInput): JobSummary {
    const active = this.list({ kind: input.kind, targetId: input.targetId, status: 'running', limit: 1 })[0];
    if (active) return active;

    const id = randomUUID();
    const requestId = randomUUID();
    const job: JobInternal = {
      id,
      kind: input.kind,
      targetId: input.targetId,
      model: input.model,
      status: 'running',
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      events: [],
      requestId,
      controller: new AbortController(),
      waiters: new Set(),
      terminal: false,
    };
    this.jobs.set(id, job);
    this.order.push(id);
    this.prune();

    const emit = (event: LlmEvent) => {
      if (job.terminal) return;
      this.append(job, event);
    };

    void (async () => {
      try {
        await input.run({ signal: job.controller.signal, requestId, emit });
        if (job.controller.signal.aborted) {
          job.status = 'canceled';
          job.error = 'Canceled';
        } else {
          job.status = 'completed';
        }
      } catch (error) {
        if (job.controller.signal.aborted) {
          job.status = 'canceled';
          job.error = 'Canceled';
        } else {
          job.status = 'failed';
          job.error = error instanceof Error ? error.message : String(error);
          emit({ type: 'error', requestId, attempt: 1, payload: { error: job.error } });
        }
      } finally {
        job.finishedAt = new Date().toISOString();
        this.append(job, { type: 'done', requestId, attempt: 1, payload: { status: job.status, error: job.error } });
        job.terminal = true;
        this.notify(job);
      }
    })();

    return this.summary(job);
  }

  list(filter: JobFilter = {}): JobSummary[] {
    const limit = Math.min(100, Math.max(1, Math.trunc(filter.limit ?? 20)));
    const results: JobSummary[] = [];
    for (let index = this.order.length - 1; index >= 0 && results.length < limit; index--) {
      const job = this.jobs.get(this.order[index]);
      if (!job) continue;
      if (filter.kind && job.kind !== filter.kind) continue;
      if (filter.targetId && job.targetId !== filter.targetId) continue;
      if (filter.status && job.status !== filter.status) continue;
      results.push(this.summary(job));
    }
    return results;
  }

  get(id: string): JobDetail {
    const job = this.require(id);
    return { ...this.summary(job), events: job.events.map((event) => ({ ...event })) };
  }

  cancel(id: string): JobDetail {
    const job = this.require(id);
    if (!job.terminal && !job.controller.signal.aborted) {
      job.controller.abort(new Error('Canceled'));
    }
    return this.get(id);
  }

  async *events(id: string): AsyncGenerator<string> {
    this.require(id);
    let cursor = 0;
    for (;;) {
      const job = this.require(id);
      while (cursor < job.events.length) {
        const event = job.events[cursor++];
        yield `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
      }
      if (job.terminal) return;
      await new Promise<void>((resolve) => {
        job.waiters.add(resolve);
      });
    }
  }

  private append(job: JobInternal, event: LlmEvent) {
    const entry: JobEvent = { seq: job.events.length + 1, at: new Date().toISOString(), ...event };
    job.events.push(entry);
    this.notify(job);
  }

  private notify(job: JobInternal) {
    const waiters = [...job.waiters];
    job.waiters.clear();
    for (const waiter of waiters) waiter();
  }

  private require(id: string): JobInternal {
    const job = this.jobs.get(id);
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  private summary(job: JobInternal): JobSummary {
    return {
      id: job.id,
      kind: job.kind,
      targetId: job.targetId,
      model: job.model,
      status: job.status,
      error: job.error,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      eventCount: job.events.length,
    };
  }

  private prune() {
    while (this.order.length > MAX_JOBS) {
      const index = this.order.findIndex((id) => this.jobs.get(id)?.terminal);
      if (index === -1) return;
      const [id] = this.order.splice(index, 1);
      this.jobs.delete(id);
    }
  }
}
