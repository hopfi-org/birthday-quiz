import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Opens the single SQLite database (ADR-0001). Use ":memory:" in tests. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
  db.exec(`CREATE TABLE IF NOT EXISTS ticks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL
  )`);
  return db;
}

/** Records one tick and returns its number: the skeleton's live server-pushed value. */
export function recordTick(db: DatabaseSync): number {
  const result = db.prepare("INSERT INTO ticks (at) VALUES (?)").run(new Date().toISOString());
  return Number(result.lastInsertRowid);
}

export function latestTick(db: DatabaseSync): number {
  const row = db.prepare("SELECT COALESCE(MAX(id), 0) AS n FROM ticks").get() as { n: number };
  return row.n;
}
