import { Injectable } from '@nestjs/common';
import type { ActivityEvent } from '../shared/contracts.js';

const MAX_EVENTS = 3000;

@Injectable()
export class ActivityService {
  private readonly events: ActivityEvent[] = [];
  private readonly listeners = new Set<(event: ActivityEvent) => void>();
  private sequence = 0;

  publish(event: Omit<ActivityEvent, 'seq' | 'at'>): ActivityEvent {
    const full: ActivityEvent = { seq: ++this.sequence, at: new Date().toISOString(), ...event };
    this.events.push(full);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    for (const listener of this.listeners) {
      try {
        listener(full);
      } catch {
        continue;
      }
    }
    return full;
  }

  history(): ActivityEvent[] {
    return [...this.events];
  }

  subscribe(listener: (event: ActivityEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
