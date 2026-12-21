import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { DatabaseSync as Sqlite } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/server/app.ts";
import { hostTokenTimeoutMs } from "../../src/server/config.ts";
import { openDatabase } from "../../src/server/db.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

const MINUTE = 60_000;
let clock = 1_000_000_000_000;
const dirs: string[] = [];

afterEach(() => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function start(db: DatabaseSync = openDatabase(":memory:"), timeoutMs = 120 * MINUTE) {
  const app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test", now: () => clock, hostTokenTimeoutMs: timeoutMs });
  const json = (method: string, path: string, body?: unknown, token?: string) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { app, db, json };
}

async function createQuiz(json: ReturnType<typeof start>["json"]) {
  const res = await json("POST", "/api/quizzes", { title: "Anna's 40th", password: "cake1234" });
  return (await res.json()) as { id: string; token: string };
}

const sessionCount = (db: DatabaseSync) => (db.prepare("SELECT COUNT(*) AS n FROM host_sessions").get() as { n: number }).n;

describe("Host token expiry", () => {
  it("rejects a token idle for longer than the timeout", async () => {
    const { json } = start();
    const { id, token } = await createQuiz(json);
    expect((await json("GET", `/api/quizzes/${id}`, undefined, token)).status).toBe(200);
    clock += 120 * MINUTE + 1;
    expect((await json("GET", `/api/quizzes/${id}`, undefined, token)).status).toBe(401);
  });

  it("using a token extends it, so it outlives one timeout in total", async () => {
    const { json } = start();
    const { id, token } = await createQuiz(json);
    for (let i = 0; i < 4; i++) {
      clock += 100 * MINUTE;
      expect((await json("GET", `/api/quizzes/${id}`, undefined, token)).status).toBe(200);
    }
    clock += 121 * MINUTE;
    expect((await json("GET", `/api/quizzes/${id}`, undefined, token)).status).toBe(401);
  });

  it("does not write to the database on every request", async () => {
    const { json, db } = start();
    const { id, token } = await createQuiz(json);
    const lastUsed = () => (db.prepare("SELECT last_used_at AS t FROM host_sessions").get() as { t: number }).t;
    const created = lastUsed();
    clock += 10_000;
    await json("GET", `/api/quizzes/${id}`, undefined, token);
    expect(lastUsed()).toBe(created);
    clock += 61_000;
    await json("GET", `/api/quizzes/${id}`, undefined, token);
    expect(lastUsed()).toBe(clock);
  });

  it("deletes expired rows at startup and periodically", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bq-expiry-"));
    dirs.push(dir);
    const path = join(dir, "quiz.db");
    const first = start(openDatabase(path));
    const { id } = await createQuiz(first.json);
    expect(sessionCount(first.db)).toBe(1);
    first.db.close();

    clock += 121 * MINUTE;
    vi.useFakeTimers();
    const db = openDatabase(path);
    expect(sessionCount(db)).toBe(1);
    const second = start(db);
    expect(sessionCount(db)).toBe(0); // startup purge
    expect(id).toBeTruthy();

    const { token } = await createQuiz(second.json);
    expect(token).toBeTruthy();
    clock += 121 * MINUTE;
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(sessionCount(db)).toBe(0); // periodic purge
    db.close();
  });

  it("migrates a host_sessions table without the new column; old tokens count as just used", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bq-expiry-"));
    dirs.push(dir);
    const path = join(dir, "quiz.db");
    const old = new Sqlite(path);
    old.exec(`
      CREATE TABLE quizzes (id TEXT PRIMARY KEY, title TEXT NOT NULL, password_salt BLOB NOT NULL, password_hash BLOB NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE host_sessions (token_hash TEXT PRIMARY KEY, quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE, created_at TEXT NOT NULL);
    `);
    old.prepare("INSERT INTO quizzes VALUES ('q1', 'Old quiz', x'00', x'00', '2020-01-01')").run();
    const { createHash } = await import("node:crypto");
    old.prepare("INSERT INTO host_sessions VALUES (?, 'q1', '2020-01-01')").run(createHash("sha256").update("old-token").digest("hex"));
    old.close();

    const db = openDatabase(path);
    const { json } = start(db);
    expect((await json("GET", "/api/quizzes/q1", undefined, "old-token")).status).toBe(200);
    clock += 121 * MINUTE;
    expect((await json("GET", "/api/quizzes/q1", undefined, "old-token")).status).toBe(401);
    db.close();
  });
});

describe("HOST_TOKEN_TIMEOUT_MINUTES", () => {
  it("defaults to 120 minutes", () => {
    expect(hostTokenTimeoutMs(undefined)).toBe(120 * MINUTE);
    expect(hostTokenTimeoutMs("")).toBe(120 * MINUTE);
  });
  it("honours a custom value", () => {
    expect(hostTokenTimeoutMs("5")).toBe(5 * MINUTE);
  });
  it.each(["0", "-3", "1.5", "abc", "10m", " "])("rejects %j", (value) => {
    expect(() => hostTokenTimeoutMs(value)).toThrow(/HOST_TOKEN_TIMEOUT_MINUTES/);
  });
});
