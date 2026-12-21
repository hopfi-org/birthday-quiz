import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.ts";
import { openDatabase } from "../../src/server/db.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

let app: ReturnType<typeof createApp>;
let db: DatabaseSync;

beforeEach(() => {
  db = openDatabase(":memory:");
  app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test" });
});

const json = (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function createQuiz() {
  const created = (await (await json("POST", "/api/quizzes", { title: "Anna's 40th", password: "cake1234" })).json()) as {
    id: string;
    token: string;
  };
  await json("POST", `/api/quizzes/${created.id}/questions`, { text: "Q?", options: ["a", "b"], correctIndex: 0 }, created.token);
  return created;
}

async function startGame(quiz: { id: string; token: string }) {
  const game = (await (await json("POST", `/api/quizzes/${quiz.id}/games`, {}, quiz.token)).json()) as { id: string };
  const info = (await (await json("GET", `/api/games/${game.id}`)).json()) as { joinCode: string; shortUrl: string };
  return { id: game.id, ...info };
}

async function finish(quiz: { token: string }, gameId: string) {
  for (let i = 0; i < 10; i++) {
    const res = await json("POST", `/api/games/${gameId}/advance`, {}, quiz.token);
    if (res.status === 409) return;
  }
  throw new Error("Game did not finish");
}

/** `ip` is the client's socket address, as the Node server hands it to the app. */
const resolve = (code: string, headers: Record<string, string> = {}, ip = "10.0.0.1") =>
  app.request(`/api/games/by-code/${code}`, { headers }, { incoming: { socket: { remoteAddress: ip } } });

describe("Join Code", () => {
  it("is a 6-digit number on each Game, with the short address next to it", async () => {
    const game = await startGame(await createQuiz());
    expect(game.joinCode).toMatch(/^\d{6}$/);
    expect(game.shortUrl).toBe("http://party.test/play");
  });

  it("is unique among unfinished Games", async () => {
    const quiz = await createQuiz();
    const codes = new Set<string>();
    for (let i = 0; i < 30; i++) codes.add((await startGame(quiz)).joinCode);
    expect(codes.size).toBe(30);
  });

  it("resolves a valid code to the Game's id", async () => {
    const game = await startGame(await createQuiz());
    const res = await resolve(game.joinCode);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ gameId: game.id });
  });

  it("says there is no Game with an unknown code, in the browser's language", async () => {
    const en = await resolve("123456");
    expect(en.status).toBe(404);
    expect(((await en.json()) as { error: string }).error).toBe("No Game with this code");
    const de = await resolve("123456", { "accept-language": "de-DE,de;q=0.9" });
    expect(((await de.json()) as { error: string }).error).toBe("Kein Spiel mit diesem Code");
  });

  it("treats anything that is not 6 digits as unknown", async () => {
    expect((await resolve("abc")).status).toBe(404);
    expect((await resolve("12345")).status).toBe(404);
  });

  it("says the Game is over for the code of a finished Game", async () => {
    const quiz = await createQuiz();
    const game = await startGame(quiz);
    await finish(quiz, game.id);
    const res = await resolve(game.joinCode);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("This Game is already over");
  });

  it("is freed when the Game finishes: a new Game can reuse it and then resolves to the new Game", async () => {
    const quiz = await createQuiz();
    const old = await startGame(quiz);
    await finish(quiz, old.id);
    const fresh = await startGame(quiz);
    db.prepare("UPDATE games SET join_code = ? WHERE id = ?").run(old.joinCode, fresh.id); // reuse is allowed by the database
    expect(await (await resolve(old.joinCode)).json()).toEqual({ gameId: fresh.id });
  });

  it("ignores spaces around a typed code", async () => {
    const game = await startGame(await createQuiz());
    expect((await resolve(`%20${game.joinCode}%20`)).status).toBe(200);
  });

  it("rate-limits failed attempts per client, and a valid code still works for another client", async () => {
    const game = await startGame(await createQuiz());
    for (let i = 0; i < 10; i++) expect((await resolve("000001")).status).toBe(404);
    const blocked = await resolve("000001");
    expect(blocked.status).toBe(429);
    expect(((await blocked.json()) as { error: string }).error).toMatch(/Too many/);
    // Even the right code is refused while blocked, but another client is not affected.
    expect((await resolve(game.joinCode)).status).toBe(429);
    expect((await resolve(game.joinCode, {}, "10.0.0.2")).status).toBe(200);
  });

  it("behind a trusted proxy tells clients apart by the address the proxy appended, not by what the client claims", async () => {
    const proxied = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test", trustProxy: true });
    const ask = (forwarded: string) =>
      proxied.request("/api/games/by-code/000001", { headers: { "x-forwarded-for": forwarded } }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } });
    // The client forges a new leading entry each time; the proxy's own entry stays the same, so the limit still bites.
    for (let i = 0; i < 10; i++) expect((await ask(`6.6.6.${i}, 9.9.9.9`)).status).toBe(404);
    expect((await ask("7.7.7.7, 9.9.9.9")).status).toBe(429);
    expect((await ask("7.7.7.7, 8.8.8.8")).status).toBe(404);
  });

  it("ignores X-Forwarded-For unless a proxy is trusted", async () => {
    const forged = (i: number) => resolve("000001", { "x-forwarded-for": `6.6.6.${i}` });
    for (let i = 0; i < 10; i++) expect((await forged(i)).status).toBe(404);
    expect((await forged(11)).status).toBe(429);
  });

  it("does not count successful lookups against the limit", async () => {
    const game = await startGame(await createQuiz());
    for (let i = 0; i < 25; i++) expect((await resolve(game.joinCode)).status).toBe(200);
  });
});

describe("Join Code migration", () => {
  it("gives unfinished Games of an older database a code and leaves finished ones empty", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "join-code-")), "old.db");
    const old = openDatabase(path);
    const oldApp = createApp({ db: old, hub: new TickHub(old), baseUrl: "http://party.test" });
    const call = (method: string, p: string, body?: unknown, token?: string) =>
      oldApp.request(p, {
        method,
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const q = (await (await call("POST", "/api/quizzes", { title: "T", password: "cake1234" })).json()) as { id: string; token: string };
    await call("POST", `/api/quizzes/${q.id}/questions`, { text: "Q?", options: ["a", "b"], correctIndex: 0 }, q.token);
    const live = (await (await call("POST", `/api/quizzes/${q.id}/games`, {}, q.token)).json()) as { id: string };
    const done = (await (await call("POST", `/api/quizzes/${q.id}/games`, {}, q.token)).json()) as { id: string };
    old.exec("DROP INDEX games_join_code");
    old.exec("ALTER TABLE games DROP COLUMN join_code");
    old.prepare("UPDATE games SET status = 'finished' WHERE id = ?").run(done.id);
    old.close();

    const migrated = openDatabase(path);
    const code = (id: string) => (migrated.prepare("SELECT join_code FROM games WHERE id = ?").get(id) as { join_code: string | null }).join_code;
    expect(code(live.id)).toMatch(/^\d{6}$/);
    expect(code(done.id)).toBeNull();
  });
});
