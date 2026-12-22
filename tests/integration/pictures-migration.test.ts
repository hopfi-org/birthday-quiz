import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.ts";
import { openDatabase } from "../../src/server/db.ts";
import { Play } from "../../src/server/play.ts";
import { Questions } from "../../src/server/questions.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A JPEG as the old upload code stored it. */
const jpeg = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#2864c8" } }).jpeg().toBuffer();

/** A database from before Pictures had their own tables: one image column set per Question and Game Question. */
async function oldDatabase() {
  const dir = mkdtempSync(join(tmpdir(), "bq-pictures-"));
  dirs.push(dir);
  const path = join(dir, "quiz.db");
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE quizzes (id TEXT PRIMARY KEY, title TEXT NOT NULL, password_salt BLOB NOT NULL, password_hash BLOB NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      position INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'multiple_choice', text TEXT NOT NULL, options TEXT NOT NULL,
      correct_index INTEGER NOT NULL, time_limit_seconds INTEGER NOT NULL DEFAULT 20, image BLOB, image_type TEXT, image_id TEXT
    );
    CREATE TABLE games (id TEXT PRIMARY KEY, quiz_id TEXT NOT NULL REFERENCES quizzes(id), title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'lobby', created_at TEXT NOT NULL);
    CREATE TABLE game_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      position INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, options TEXT NOT NULL, correct_index INTEGER NOT NULL,
      time_limit_seconds INTEGER NOT NULL, image BLOB, image_type TEXT, image_id TEXT
    );
    INSERT INTO quizzes VALUES ('q1', 'Old quiz', x'00', x'00', '2020-01-01');
    INSERT INTO games (id, quiz_id, title, status, created_at) VALUES ('g1', 'q1', 'Old quiz', 'finished', '2020-01-01');
  `);
  const portrait = await jpeg(600, 800);
  const landscape = await jpeg(1600, 900);
  const question = old.prepare(
    "INSERT INTO questions (quiz_id, position, text, options, correct_index, image, image_type, image_id) VALUES ('q1', ?, ?, '[\"a\",\"b\"]', 0, ?, ?, ?)",
  );
  question.run(1, "With picture?", portrait, "image/jpeg", "quizimage1");
  question.run(2, "Without picture?", null, null, null);
  old
    .prepare(
      `INSERT INTO game_questions (game_id, position, kind, text, options, correct_index, time_limit_seconds, image, image_type, image_id)
       VALUES ('g1', 1, 'multiple_choice', 'With picture?', '["a","b"]', 0, 20, ?, 'image/jpeg', 'gameimage1')`,
    )
    .run(landscape);
  old.close();
  return { path, portrait, landscape };
}

describe("Migration to Picture tables", () => {
  it("makes every Question image the Question's first Picture, at the same URL id, in the Quiz and in finished Games", async () => {
    const { path, portrait, landscape } = await oldDatabase();
    const db = openDatabase(path);
    const app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test" });

    const [withPicture, without] = new Questions(db).list("q1");
    expect(withPicture.pictures).toEqual([
      { id: "quizimage1", url: "/api/pictures/quizimage1", width: 600, height: 800, seed: expect.any(Number) },
    ]);
    expect(without.pictures).toEqual([]);
    const served = await app.request("/api/pictures/quizimage1");
    expect(served.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await served.arrayBuffer())).toEqual(portrait);

    // A finished Game's Question keeps its Picture.
    db.exec("UPDATE games SET status = 'running', phase = 'question', position = 1, question_opened_at = 0 WHERE id = 'g1'");
    expect(new Play(db).state("g1").question?.pictures).toEqual([
      { id: "gameimage1", url: "/api/pictures/gameimage1", width: 1600, height: 900, seed: expect.any(Number) },
    ]);
    expect(Buffer.from(await (await app.request("/api/pictures/gameimage1")).arrayBuffer())).toEqual(landscape);
    db.close();
  });

  it("gives a Game started before the upgrade the same arrangement as its Quiz", async () => {
    const { path } = await oldDatabase();
    const old = new DatabaseSync(path);
    old.exec("UPDATE game_questions SET image = (SELECT image FROM questions WHERE image_id = 'quizimage1')");
    old.close();
    const db = openDatabase(path);
    db.exec("UPDATE games SET status = 'running', phase = 'question', position = 1, question_opened_at = 0 WHERE id = 'g1'");
    const inQuiz = new Questions(db).list("q1")[0].pictures[0];
    const inGame = new Play(db).state("g1").question!.pictures[0];
    expect(inGame.seed).toBe(inQuiz.seed);
    db.close();
  });

  it("drops the old image columns, and opening again changes nothing", async () => {
    const { path } = await oldDatabase();
    openDatabase(path).close();
    const db = openDatabase(path);
    for (const table of ["questions", "game_questions"]) {
      const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
      expect(columns, table).not.toContain("image");
      expect(columns, table).not.toContain("image_id");
    }
    expect(new Questions(db).list("q1")[0].pictures).toHaveLength(1);
    db.close();
  });
});
