import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { latestTick, openDatabase } from "../../src/server/db.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

let hub: TickHub | undefined;
afterEach(() => {
  hub?.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const rowCount = (db: DatabaseSync) =>
  (db.prepare("SELECT COUNT(*) AS n FROM live_value").get() as { n: number }).n;

describe("TickHub", () => {
  it("keeps one row however many ticks are saved", () => {
    const db = openDatabase(":memory:");
    hub = new TickHub(db);
    for (let i = 0; i < 5; i++) hub.tick();
    expect(latestTick(db)).toBe(5);
    expect(rowCount(db)).toBe(1);
  });

  it("does not tick while nobody is subscribed", () => {
    vi.useFakeTimers();
    const db = openDatabase(":memory:");
    hub = new TickHub(db);
    hub.start(100);
    vi.advanceTimersByTime(500);
    expect(latestTick(db)).toBe(0);

    const seen: number[] = [];
    const unsubscribe = hub.subscribe((n) => seen.push(n));
    vi.advanceTimersByTime(300);
    expect(seen).toEqual([1, 2, 3]);
    unsubscribe();
    vi.advanceTimersByTime(300);
    expect(latestTick(db)).toBe(3);
  });

  it("survives a failed write and keeps ticking", () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const db = openDatabase(":memory:");
    hub = new TickHub(db);
    const seen: number[] = [];
    hub.subscribe((n) => seen.push(n));
    hub.start(100);

    db.exec("DROP TABLE live_value");
    expect(() => vi.advanceTimersByTime(100)).not.toThrow();
    expect(console.error).toHaveBeenCalled();

    db.exec("CREATE TABLE live_value (id INTEGER PRIMARY KEY CHECK (id = 1), value INTEGER NOT NULL)");
    vi.advanceTimersByTime(100);
    expect(seen).toEqual([1]);
  });
});
