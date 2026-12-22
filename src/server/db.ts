import { randomInt } from "./random.ts";
import { jpegSize } from "./images.ts";
import { createHash } from "node:crypto";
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
      time_limit_seconds INTEGER NOT NULL DEFAULT 20
    );
    CREATE INDEX IF NOT EXISTS questions_by_quiz ON questions (quiz_id, position);
    -- Host-authored Aliases of a Quiz (edited in the Quiz editor); copied into each Game.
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
      time_limit_seconds INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS game_questions_by_game ON game_questions (game_id, position);
    -- Pictures of a Question (up to 4, in upload order), and the Game's copies. The id is the public, unguessable URL part.
    CREATE TABLE IF NOT EXISTS question_pictures (
      id TEXT PRIMARY KEY,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      data BLOB NOT NULL,
      type TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      seed INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS question_pictures_by_question ON question_pictures (question_id, position);
    CREATE TABLE IF NOT EXISTS game_question_pictures (
      id TEXT PRIMARY KEY,
      game_question_id INTEGER NOT NULL REFERENCES game_questions(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      data BLOB NOT NULL,
      type TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      seed INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS game_question_pictures_by_question ON game_question_pictures (game_question_id, position);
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
    -- One row per Player per Question; the UNIQUE key makes the first tap final. Times are epoch milliseconds.
    CREATE TABLE IF NOT EXISTS answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_question_id INTEGER NOT NULL REFERENCES game_questions(id) ON DELETE CASCADE,
      player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      choice_index INTEGER NOT NULL,
      answered_at INTEGER NOT NULL,
      points INTEGER NOT NULL,
      UNIQUE (game_question_id, player_id)
    );
    CREATE TABLE IF NOT EXISTS host_sessions (
      token_hash TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      last_used_at INTEGER
    );
  `);
  moveImagesToPictures(db, "questions", "question_pictures", "question_id");
  moveImagesToPictures(db, "game_questions", "game_question_pictures", "game_question_id");
  // Play state of a Game, added after the first release: databases created earlier get the columns here.
  // Host tokens expire after an idle time (epoch ms of the last use; NULL on rows from before, see Quizzes).
  addColumn(db, "host_sessions", "last_used_at", "INTEGER");
  addColumn(db, "games", "phase", "TEXT NOT NULL DEFAULT 'lobby'");
  addColumn(db, "games", "position", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "games", "question_opened_at", "INTEGER");
  // Ad Hoc mode: the Quiz's number of slots, copied into each Game with how many were used and which one is on screen.
  addColumn(db, "quizzes", "adhoc_count", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "quizzes", "expected_players", "INTEGER NOT NULL DEFAULT 0");
  // Language of a Quiz ('en' or 'de'); a Game copies it when started. Existing rows are English.
  addColumn(db, "quizzes", "language", "TEXT NOT NULL DEFAULT 'en'");
  addColumn(db, "games", "language", "TEXT NOT NULL DEFAULT 'en'");
  addColumn(db, "games", "adhoc_total", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "games", "adhoc_used", "INTEGER NOT NULL DEFAULT 0");
  addColumn(db, "games", "adhoc_slot", "INTEGER NOT NULL DEFAULT 0");
  // Order in which a Game's Questions were revealed (1, 2, …; NULL until then): Ad Hoc slots and prepared Questions
  // interleave, so the Leaderboard needs it to know the last Question. Rankings themselves are derived, never stored.
  addColumn(db, "game_questions", "reveal_order", "INTEGER");
  // How many Podium places the Host has revealed on the finished Game's final screen (ADR-0001: the Game's position).
  addColumn(db, "games", "podium_revealed", "INTEGER NOT NULL DEFAULT 0");
  // Join Code: 6 digits, unique among unfinished Games only, so a finished Game's code is free again. Games from before
  // get a code if they are still unfinished; finished ones stay empty.
  addColumn(db, "games", "join_code", "TEXT");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS games_join_code ON games (join_code) WHERE status != 'finished'");
  const uncoded = db.prepare("SELECT id FROM games WHERE join_code IS NULL AND status != 'finished'").all() as { id: string }[];
  for (const { id } of uncoded) db.prepare("UPDATE games SET join_code = ? WHERE id = ?").run(freeJoinCode(db), id);
  return db;
}

/** A layout seed (31-bit, like newPictureSeed) derived from the image bytes. */
const seedOf = (data: Uint8Array): number => createHash("sha256").update(data).digest().readUInt32BE(0) & 0x7fffffff;

/** Fallback size for a stored image whose JPEG header cannot be read: a common landscape photo. */
const UNKNOWN_IMAGE_SIZE = { width: 1280, height: 960 };

/**
 * Databases from before several Pictures per Question kept one image in columns of the Question. Each becomes that
 * Question's first Picture, under the same id (so its URL id does not change), and the old columns are dropped.
 * The seed comes from the image bytes: a Game started before the upgrade holds the same bytes as its Quiz, so both
 * get the same arrangement.
 */
function moveImagesToPictures(db: DatabaseSync, questionTable: string, pictureTable: string, key: string): void {
  const columns = db.prepare(`PRAGMA table_info(${questionTable})`).all() as { name: string }[];
  if (!columns.some((c) => c.name === "image_id")) return;
  inTransaction(db, () => {
    const rows = db
      .prepare(`SELECT id, image, image_type, image_id FROM ${questionTable} WHERE image_id IS NOT NULL AND image IS NOT NULL`)
      .all() as { id: number; image: Uint8Array; image_type: string; image_id: string }[];
    const insert = db.prepare(
      `INSERT INTO ${pictureTable} (id, ${key}, position, data, type, width, height, seed) VALUES (?, ?, 1, ?, ?, ?, ?, ?)`,
    );
    for (const r of rows) {
      const { width, height } = jpegSize(r.image) ?? UNKNOWN_IMAGE_SIZE;
      insert.run(r.image_id, r.id, r.image, r.image_type, width, height, seedOf(r.image));
    }
    for (const column of ["image", "image_type", "image_id"]) db.exec(`ALTER TABLE ${questionTable} DROP COLUMN ${column}`);
  });
}

function addColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

/** A random 6-digit Join Code that no unfinished Game uses. */
export function freeJoinCode(db: DatabaseSync): string {
  const inUse = db.prepare("SELECT 1 FROM games WHERE join_code = ? AND status != 'finished'");
  for (;;) {
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    if (!inUse.get(code)) return code;
  }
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
