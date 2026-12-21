import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Opens the single SQLite database (ADR-0001). Use ":memory:" in tests. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
  // One row holding the latest value, so the database does not grow with every tick.
  db.exec(`CREATE TABLE IF NOT EXISTS live_value (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value INTEGER NOT NULL
  )`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS quizzes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      password_salt BLOB NOT NULL,
      password_hash BLOB NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'multiple_choice',
      text TEXT NOT NULL,
      options TEXT NOT NULL,
      correct_index INTEGER NOT NULL,
      time_limit_seconds INTEGER NOT NULL DEFAULT 20,
      image BLOB,
      image_type TEXT,
      image_id TEXT
    );
    CREATE INDEX IF NOT EXISTS questions_by_quiz ON questions (quiz_id, position);
    -- Host-authored Aliases of a Quiz (authoring comes with its own editor); copied into each Game.
    CREATE TABLE IF NOT EXISTS quiz_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      name TEXT NOT NULL,
      icon TEXT NOT NULL
    );
    -- A Game is a copy of a Quiz made when the Host starts it; later Quiz edits never reach it.
    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id),
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'running', 'finished')),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      options TEXT NOT NULL,
      correct_index INTEGER NOT NULL,
      time_limit_seconds INTEGER NOT NULL,
      image BLOB,
      image_type TEXT,
      image_id TEXT
    );
    CREATE INDEX IF NOT EXISTS game_questions_by_game ON game_questions (game_id, position);
    CREATE TABLE IF NOT EXISTS game_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      name TEXT NOT NULL,
      icon TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      alias_name TEXT NOT NULL,
      alias_icon TEXT NOT NULL,
      is_team INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      UNIQUE (game_id, alias_name)
    );
    CREATE TABLE IF NOT EXISTS host_sessions (
      token_hash TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
  `);
  return db;
}

/** Records one tick and returns its number: the skeleton's live server-pushed value. */
export function recordTick(db: DatabaseSync): number {
  const row = db
    .prepare(
      `INSERT INTO live_value (id, value) VALUES (1, 1)
       ON CONFLICT (id) DO UPDATE SET value = value + 1
       RETURNING value`,
    )
    .get() as { value: number };
  return row.value;
}

export function latestTick(db: DatabaseSync): number {
  const row = db.prepare("SELECT COALESCE(MAX(value), 0) AS n FROM live_value").get() as { n: number };
  return row.n;
}

/** Runs `work` as one SQLite transaction: all of its writes happen, or none. */
export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
