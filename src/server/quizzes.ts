import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import type { Alias } from "./alias-pool.ts";
import { inTransaction } from "./db.ts";
import { DEFAULT_LANGUAGE, type Language } from "./language.ts";

export interface QuizSummary {
  id: string;
  title: string;
}

export interface QuizDetails extends QuizSummary {
  language: Language;
  /** How many Ad Hoc Questions the Host may run in a Game of this Quiz. */
  adHocCount: number;
  /** How many Players the Host expects; the editor compares it with the number of authored Aliases. */
  expectedPlayers: number;
  aliases: Alias[];
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
// Async, so hashing does not block the event loop (and with it the live SSE streams).
const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;
const hashPassword = (password: string, salt: Buffer) => scryptAsync(password, salt, 32);

/** Quizzes, their per-Quiz Host password, and the Host tokens that unlock editing (ADR-0002). */
export class Quizzes {
  private db: DatabaseSync;
  private now: () => number;
  private timeoutMs: number;
  /** A token is only rewritten when its last use is older than this, so reads do not write. */
  private refreshAfterMs: number;

  constructor(db: DatabaseSync, options: { now?: () => number; timeoutMs?: number } = {}) {
    this.db = db;
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? 120 * 60_000;
    this.refreshAfterMs = Math.min(60_000, Math.floor(this.timeoutMs / 10));
    // Tokens issued before expiry existed count as just used.
    this.db.prepare("UPDATE host_sessions SET last_used_at = ? WHERE last_used_at IS NULL").run(this.now());
    this.purgeExpired();
  }

  /** Deletes Host tokens that have been idle longer than the timeout. */
  purgeExpired(): void {
    this.db.prepare("DELETE FROM host_sessions WHERE last_used_at < ?").run(this.now() - this.timeoutMs);
  }

  async create(title: string, password: string, language: Language = DEFAULT_LANGUAGE): Promise<{ id: string; token: string }> {
    const id = randomBytes(8).toString("hex");
    const salt = randomBytes(16);
    this.db
      .prepare("INSERT INTO quizzes (id, title, password_salt, password_hash, created_at, language) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, title, salt, await hashPassword(password, salt), new Date().toISOString(), language);
    return { id, token: this.issueToken(id) };
  }

  list(): QuizSummary[] {
    return this.db.prepare("SELECT id, title FROM quizzes ORDER BY created_at, id").all() as unknown as QuizSummary[];
  }

  find(id: string): QuizDetails | undefined {
    const row = this.db.prepare("SELECT id, title, adhoc_count, expected_players, language FROM quizzes WHERE id = ?").get(id) as
      | { id: string; title: string; adhoc_count: number; expected_players: number; language: Language }
      | undefined;
    return (
      row && {
        id: row.id,
        title: row.title,
        language: row.language,
        adHocCount: row.adhoc_count,
        expectedPlayers: row.expected_players,
        aliases: this.aliases(id),
      }
    );
  }

  aliases(id: string): Alias[] {
    return this.db
      .prepare("SELECT name, icon FROM quiz_aliases WHERE quiz_id = ? ORDER BY position, id")
      .all(id) as unknown as Alias[];
  }

  /** Replaces the Quiz's Host-authored Aliases with `aliases`, keeping their order. */
  setAliases(id: string, aliases: Alias[]): void {
    inTransaction(this.db, () => {
      this.db.prepare("DELETE FROM quiz_aliases WHERE quiz_id = ?").run(id);
      const insert = this.db.prepare("INSERT INTO quiz_aliases (quiz_id, position, name, icon) VALUES (?, ?, ?, ?)");
      aliases.forEach((a, position) => insert.run(id, position, a.name, a.icon));
    });
  }

  setExpectedPlayers(id: string, count: number): void {
    this.db.prepare("UPDATE quizzes SET expected_players = ? WHERE id = ?").run(count, id);
  }

  setLanguage(id: string, language: Language): void {
    this.db.prepare("UPDATE quizzes SET language = ? WHERE id = ?").run(language, id);
  }

  /** The Quiz's Language; English for an unknown Quiz. */
  languageOf(id: string): Language {
    const row = this.db.prepare("SELECT language FROM quizzes WHERE id = ?").get(id) as { language: Language } | undefined;
    return row?.language ?? DEFAULT_LANGUAGE;
  }

  rename(id: string, title: string): void {
    this.db.prepare("UPDATE quizzes SET title = ? WHERE id = ?").run(title, id);
  }

  setAdHocCount(id: string, count: number): void {
    this.db.prepare("UPDATE quizzes SET adhoc_count = ? WHERE id = ?").run(count, id);
  }

  /** Returns a new Host token when the password matches, otherwise undefined. */
  async login(id: string, password: string): Promise<string | undefined> {
    const row = this.db.prepare("SELECT password_salt, password_hash FROM quizzes WHERE id = ?").get(id) as
      | { password_salt: Uint8Array; password_hash: Uint8Array }
      | undefined;
    if (!row) return undefined;
    const candidate = await hashPassword(password, Buffer.from(row.password_salt));
    return timingSafeEqual(candidate, Buffer.from(row.password_hash)) ? this.issueToken(id) : undefined;
  }

  /** True when the token opens the Quiz and has not been idle too long; a successful check extends it. */
  tokenOpens(id: string, token: string): boolean {
    const hash = sha256(token);
    const row = this.db
      .prepare("SELECT last_used_at FROM host_sessions WHERE token_hash = ? AND quiz_id = ?")
      .get(hash, id) as { last_used_at: number } | undefined;
    if (!row) return false;
    const now = this.now();
    if (now - row.last_used_at > this.timeoutMs) return false;
    if (now - row.last_used_at > this.refreshAfterMs) {
      this.db.prepare("UPDATE host_sessions SET last_used_at = ? WHERE token_hash = ?").run(now, hash);
    }
    return true;
  }

  private issueToken(quizId: string): string {
    const token = randomBytes(32).toString("hex");
    this.db
      .prepare("INSERT INTO host_sessions (token_hash, quiz_id, created_at, last_used_at) VALUES (?, ?, ?, ?)")
      .run(sha256(token), quizId, new Date().toISOString(), this.now());
    return token;
  }
}
