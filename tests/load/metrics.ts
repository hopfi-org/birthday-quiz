/** Collects what the load test measures: request latencies, live-update propagation and failures. */
export class Metrics {
  /** Latency samples per endpoint label, in ms. */
  readonly latencies = new Map<string, number[]>();
  /** Response status counts per endpoint label. */
  readonly statuses = new Map<string, Map<number, number>>();
  /** Per Host step: the step's key and, for every Player, ms from the Host's advance to that Player seeing it. */
  readonly propagation: { key: string; perPlayer: number[]; missing: number }[] = [];
  readonly failures: string[] = [];

  /** fetch with timing and status bookkeeping; network errors count as status 0 and as a failure. */
  async request(label: string, url: string, init?: RequestInit): Promise<Response | undefined> {
    const started = performance.now();
    try {
      const res = await fetch(url, init);
      // Read the body inside the timing, as a phone would before it can show anything.
      const body = await res.arrayBuffer();
      this.record(label, performance.now() - started, res.status);
      if (res.status >= 500) this.fail(`${label}: HTTP ${res.status}`);
      return new Response(body, { status: res.status, headers: res.headers });
    } catch (error) {
      this.record(label, performance.now() - started, 0);
      this.fail(`${label}: ${(error as Error).message}`);
      return undefined;
    }
  }

  record(label: string, ms: number, status: number): void {
    let samples = this.latencies.get(label);
    if (!samples) this.latencies.set(label, (samples = []));
    samples.push(ms);
    let counts = this.statuses.get(label);
    if (!counts) this.statuses.set(label, (counts = new Map()));
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }

  fail(message: string): void {
    this.failures.push(message);
  }
}

export function percentile(samples: number[], p: number): number {
  if (samples.length === 0) return NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

export interface Summary {
  p50: number;
  p95: number;
  max: number;
  count: number;
}

export const summarize = (samples: number[]): Summary => ({
  p50: percentile(samples, 50),
  p95: percentile(samples, 95),
  max: samples.length ? Math.max(...samples) : NaN,
  count: samples.length,
});
