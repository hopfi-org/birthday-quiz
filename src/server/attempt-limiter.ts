/** Counts failed attempts per key within a window that starts at the first failure; once the limit is reached the key is blocked until the window ends. */
export class AttemptLimiter {
  private failures = new Map<string, { count: number; windowEnds: number }>();

  private max: number;
  private windowMs: number;
  private now: () => number;

  constructor(max: number, windowMs: number, now: () => number = Date.now) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
  }

  blocked(key: string): boolean {
    const entry = this.failures.get(key);
    if (!entry) return false;
    if (entry.windowEnds <= this.now()) {
      this.failures.delete(key);
      return false;
    }
    return entry.count >= this.max;
  }

  fail(key: string): void {
    const now = this.now();
    // Keep the map small: forget keys whose window is over.
    if (this.failures.size > 1000) for (const [k, e] of this.failures) if (e.windowEnds <= now) this.failures.delete(k);
    const entry = this.failures.get(key);
    if (!entry || entry.windowEnds <= now) this.failures.set(key, { count: 1, windowEnds: now + this.windowMs });
    else entry.count++;
  }
}
