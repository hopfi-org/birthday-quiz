import type { DatabaseSync } from "node:sqlite";
import { recordTick } from "./db.ts";

type Listener = (tick: number) => void;

/** Persists a new tick (ADR-0001: written before shown) and fans it out to SSE subscribers. */
export class TickHub {
  private listeners = new Set<Listener>();
  private timer: NodeJS.Timeout | undefined;

  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  tick(): number {
    const n = recordTick(this.db);
    for (const listener of this.listeners) listener(n);
    return n;
  }

  start(intervalMs: number): void {
    this.timer = setInterval(() => this.tick(), intervalMs);
  }

  stop(): void {
    clearInterval(this.timer);
  }
}
