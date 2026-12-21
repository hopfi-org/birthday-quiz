import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Opens the single SQLite database (ADR-0001). Use ":memory:" in tests. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
  // One row holding the latest value, so the database does not grow with every tick.
  db.exec(`CREATE TABLE IF NOT EXISTS live_value (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    value INTEGER NOT NULL
  )`);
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
