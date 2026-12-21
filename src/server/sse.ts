import type { Context } from "hono";
import { streamSSE } from "hono/streaming";

const HEARTBEAT_MS = 15_000;

export interface LatestStream {
  /** SSE event name. */
  event: string;
  /** The state to send: read afresh each time, so a slow client skips ahead instead of building a backlog. */
  current: () => unknown;
  /** Calls `notify` whenever the state may have changed; returns the unsubscribe function. */
  subscribe: (notify: () => void) => () => void;
}

/** Streams the current state, then the latest state after every change, with a heartbeat for idle proxies. */
export function streamLatest(c: Context, { event, current, subscribe }: LatestStream): Response {
  return streamSSE(c, async (stream) => {
    let dirty = true;
    let wake: (() => void) | undefined;
    const unsubscribe = subscribe(() => {
      dirty = true;
      wake?.();
    });
    let open = true;
    stream.onAbort(() => {
      open = false;
      wake?.();
    });
    try {
      while (open) {
        if (!dirty) {
          const timer = setTimeout(() => wake?.(), HEARTBEAT_MS);
          await new Promise<void>((resolve) => (wake = resolve));
          clearTimeout(timer);
          wake = undefined;
          if (open && !dirty) await stream.write(": ping\n\n");
          continue;
        }
        dirty = false;
        await stream.writeSSE({ event, data: JSON.stringify(current()) });
      }
    } finally {
      unsubscribe();
    }
  });
}
