import { randomBytes } from "node:crypto";
import { randomHex } from "./random.ts";
import type { DatabaseSync } from "node:sqlite";
import { freeJoinCode, inTransaction } from "./db.ts";
import type { Language } from "./language.ts";

export type GameStatus = "lobby" | "running" | "finished";

export interface GameInfo {
  id: string;
  title: string;
  status: GameStatus;
  quizId: string;
  /** Copied from the Quiz when the Game started; later Quiz edits never change it. */
  language: Language;
  joinUrl: string;
  /** The short address without a Game id (`BASE_URL/play`), where the Join Code is typed. */
  shortUrl: string;
  /** 6 digits; null for a Game that finished before Join Codes existed. */
  joinCode: string | null;
  questionCount: number;
}

/** Games: one live run of a Quiz, created as a copy of it. */
export class Games {
  private db: DatabaseSync;
  private baseUrl: string;

  constructor(db: DatabaseSync, baseUrl: string) {
    this.db = db;
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  /** Copies the Quiz's Questions (with images) and Host-authored Aliases into a new Game. Undefined if the Quiz has no Questions. */
  start(quizId: string): { id: string; joinUrl: string } | undefined {
    const quiz = this.db.prepare("SELECT title, adhoc_count, language FROM quizzes WHERE id = ?").get(quizId) as
      | { title: string; adhoc_count: number; language: Language }
      | undefined;
    if (!quiz) return undefined;
    const questions = this.db
      .prepare(
        `SELECT kind, text, options, correct_index, time_limit_seconds, image, image_type, image_id
         FROM questions WHERE quiz_id = ? ORDER BY position, id`,
      )
      .all(quizId) as Record<string, any>[];
    if (questions.length === 0) return undefined;

    const id = randomHex(6);
    inTransaction(this.db, () => {
      this.db
        .prepare("INSERT INTO games (id, quiz_id, title, created_at, adhoc_total, language, join_code) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(id, quizId, quiz.title, new Date().toISOString(), quiz.adhoc_count, quiz.language, freeJoinCode(this.db));
      const insertQuestion = this.db.prepare(
        `INSERT INTO game_questions
           (game_id, position, kind, text, options, correct_index, time_limit_seconds, image, image_type, image_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      questions.forEach((q, i) =>
        insertQuestion.run(
          id, i + 1, q.kind, q.text, q.options, q.correct_index, q.time_limit_seconds,
          q.image, q.image_type,
          // The Quiz's image id stops working when the Host replaces the image, so the Game gets its own.
          q.image_id ? randomBytes(12).toString("hex") : null,
        ),
      );
      this.db
        .prepare(
          `INSERT INTO game_aliases (game_id, position, name, icon)
           SELECT ?, position, name, icon FROM quiz_aliases WHERE quiz_id = ? ORDER BY position, id`,
        )
        .run(id, quizId);
    });
    return { id, joinUrl: this.joinUrl(id) };
  }

  find(id: string): GameInfo | undefined {
    const row = this.db
      .prepare(
        `SELECT g.id, g.title, g.status, g.quiz_id, g.language, g.join_code,
                (SELECT COUNT(*) FROM game_questions WHERE game_id = g.id AND position > 0) AS question_count
         FROM games g WHERE g.id = ?`,
      )
      .get(id) as { id: string; title: string; status: GameStatus; quiz_id: string; language: Language; join_code: string | null; question_count: number } | undefined;
    return (
      row && {
        id: row.id,
        title: row.title,
        status: row.status,
        quizId: row.quiz_id,
        language: row.language,
        joinUrl: this.joinUrl(row.id),
        shortUrl: `${this.baseUrl}/play`,
        joinCode: row.join_code,
        questionCount: row.question_count,
      }
    );
  }

  /** What a typed Join Code leads to: the Game's id, or that the Game is over. Undefined if no Game has the code. */
  resolveJoinCode(code: string): { id: string; finished: boolean } | undefined {
    if (!/^\d{6}$/.test(code)) return undefined;
    // An unfinished Game owns the code; otherwise the latest finished one that had it.
    const row = this.db
      .prepare("SELECT id, status FROM games WHERE join_code = ? ORDER BY (status != 'finished') DESC, created_at DESC LIMIT 1")
      .get(code) as { id: string; status: GameStatus } | undefined;
    return row && { id: row.id, finished: row.status === "finished" };
  }

  joinUrl(id: string): string {
    return `${this.baseUrl}/play/${id}`;
  }
}
