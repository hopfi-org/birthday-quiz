import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.ts";
import { openDatabase } from "../../src/server/db.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

let app: ReturnType<typeof createApp>;
const dirs: string[] = [];

beforeEach(() => {
  const db = openDatabase(":memory:");
  app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test" });
});
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const json = (method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

type Quiz = { id: string; token: string };

async function createQuiz(language?: string): Promise<Quiz> {
  const res = await json("POST", "/api/quizzes", { title: "Annas 40.", password: "kuchen", language });
  expect(res.status).toBe(201);
  return (await res.json()) as Quiz;
}

async function startGame(quiz: Quiz): Promise<{ id: string }> {
  await json("POST", `/api/quizzes/${quiz.id}/questions`, { kind: "true_false", text: "Stimmt?", correctIndex: 0 }, quiz.token);
  return (await (await json("POST", `/api/quizzes/${quiz.id}/games`, {}, quiz.token)).json()) as { id: string };
}

const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;

describe("Quiz Language", () => {
  it("a Quiz is English unless created otherwise, and the create form's choice is stored", async () => {
    const en = await createQuiz();
    const de = await createQuiz("de");
    const get = async (q: Quiz) => (await json("GET", `/api/quizzes/${q.id}`, undefined, q.token)).json();
    expect(await get(en)).toMatchObject({ language: "en" });
    expect(await get(de)).toMatchObject({ language: "de" });
  });

  it("refuses a Language other than English or German", async () => {
    expect((await json("POST", "/api/quizzes", { title: "x", password: "kuchen", language: "fr" })).status).toBe(400);
    const quiz = await createQuiz();
    expect((await json("PATCH", `/api/quizzes/${quiz.id}`, { language: "fr" }, quiz.token)).status).toBe(400);
  });

  it("the Language can be edited afterwards", async () => {
    const quiz = await createQuiz();
    const res = await json("PATCH", `/api/quizzes/${quiz.id}`, { language: "de" }, quiz.token);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ language: "de" });
    expect(await (await json("GET", `/api/quizzes/${quiz.id}`, undefined, quiz.token)).json()).toMatchObject({ language: "de" });
  });
});

describe("Language of a Game", () => {
  it("starting a Game copies the Quiz's Language", async () => {
    const game = await startGame(await createQuiz("de"));
    expect(await (await json("GET", `/api/games/${game.id}`)).json()).toMatchObject({ language: "de" });
  });

  it("changing the Quiz's Language never affects a Game already started", async () => {
    const quiz = await createQuiz("de");
    const game = await startGame(quiz);
    await json("PATCH", `/api/quizzes/${quiz.id}`, { language: "en" }, quiz.token);
    expect(await (await json("GET", `/api/games/${game.id}`)).json()).toMatchObject({ language: "de" });
    const later = (await (await json("POST", `/api/quizzes/${quiz.id}/games`, {}, quiz.token)).json()) as { id: string };
    expect(await (await json("GET", `/api/games/${later.id}`)).json()).toMatchObject({ language: "en" });
  });

  it("a German Game's True/False options and built-in Aliases are German, whatever the browser asks for", async () => {
    const quiz = await createQuiz("de");
    const game = await startGame(quiz);
    const joined = await json("POST", `/api/games/${game.id}/players`, {}, undefined, { "accept-language": "en-US" });
    const { player } = (await joined.json()) as { player: { alias: string } };
    expect(player.alias).toMatch(/^[A-ZÄÖÜ][a-zäöüß]+(er|e|es) [A-ZÄÖÜ]/);
    expect(player.alias).not.toMatch(/Sneaky|Walrus/);
    await json("POST", `/api/games/${game.id}/advance`, {}, quiz.token);
    const state = (await (await json("GET", `/api/games/${game.id}/state`, undefined, undefined, { "accept-language": "en" })).json()) as {
      question: { options: string[] };
    };
    expect(state.question.options).toEqual(["Wahr", "Falsch"]);
  });

  it("an English Game keeps English options", async () => {
    const quiz = await createQuiz("en");
    const game = await startGame(quiz);
    await json("POST", `/api/games/${game.id}/advance`, {}, quiz.token);
    const state = (await (await json("GET", `/api/games/${game.id}/state`)).json()) as { question: { options: string[] } };
    expect(state.question.options).toEqual(["True", "False"]);
  });
});

describe("Server messages", () => {
  it("outside a Quiz they follow Accept-Language, falling back to English", async () => {
    const msg = async (headers: Record<string, string>) =>
      errorOf(await json("POST", "/api/quizzes", { title: "", password: "kuchen" }, undefined, headers));
    expect(await msg({ "accept-language": "de-DE,de;q=0.9,en;q=0.8" })).toBe("Ein Titel ist erforderlich");
    expect(await msg({ "accept-language": "fr-FR" })).toBe("A title is required");
    expect(await msg({})).toBe("A title is required");
    expect(await msg({ "accept-language": "de;q=0.5, en;q=0.9" })).toBe("A title is required");
  });

  it("inside a Quiz they use the Quiz's Language", async () => {
    const quiz = await createQuiz("de");
    const res = await json("PATCH", `/api/quizzes/${quiz.id}`, {}, quiz.token, { "accept-language": "en" });
    expect(await errorOf(res)).toBe("Nichts zu ändern");
  });

  it("inside a Game they use the Game's Language", async () => {
    const game = await startGame(await createQuiz("de"));
    const res = await json("POST", `/api/games/${game.id}/answers`, { choiceIndex: 0 }, "nope", { "accept-language": "en" });
    expect(await errorOf(res)).toBe("Unbekannter Spieler");
  });

  it("the explicit x-language header wins over Accept-Language", async () => {
    const res = await json("POST", "/api/quizzes", { title: "", password: "kuchen" }, undefined, { "x-language": "de", "accept-language": "en" });
    expect(await errorOf(res)).toBe("Ein Titel ist erforderlich");
  });
});

describe("Migration", () => {
  it("adds the language columns to an older database; existing Quizzes and Games are English", () => {
    const dir = mkdtempSync(join(tmpdir(), "bq-lang-"));
    dirs.push(dir);
    const path = join(dir, "quiz.db");
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE quizzes (id TEXT PRIMARY KEY, title TEXT NOT NULL, password_salt BLOB NOT NULL, password_hash BLOB NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE games (id TEXT PRIMARY KEY, quiz_id TEXT NOT NULL REFERENCES quizzes(id), title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'lobby', created_at TEXT NOT NULL);
      INSERT INTO quizzes VALUES ('q1', 'Old quiz', x'00', x'00', '2020-01-01');
      INSERT INTO games (id, quiz_id, title, created_at) VALUES ('g1', 'q1', 'Old quiz', '2020-01-01');
    `);
    old.close();

    const db = openDatabase(path);
    expect(db.prepare("SELECT language FROM quizzes WHERE id = 'q1'").get()).toEqual({ language: "en" });
    expect(db.prepare("SELECT language FROM games WHERE id = 'g1'").get()).toEqual({ language: "en" });
    db.close();
    openDatabase(path).close(); // opening again is a no-op
  });
});
