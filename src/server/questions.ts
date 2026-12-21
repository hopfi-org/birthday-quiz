import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { inTransaction } from "./db.ts";
import type { StoredImage } from "./images.ts";

export type QuestionKind = "multiple_choice" | "true_false";

/** The fixed options of a true/false Question, as stored (screens show them in the Game's Language); the correct index is 0 for True, 1 for False. */
export const TRUE_FALSE_OPTIONS = ["True", "False"];

export interface QuestionInput {
  kind: QuestionKind;
  text: string;
  options: string[];
  correctIndex: number;
  timeLimitSeconds: number;
}

export interface Question extends QuestionInput {
  id: number;
  imageUrl: string | null;
}

interface Row {
  id: number;
  kind: QuestionKind;
  text: string;
  options: string;
  correct_index: number;
  time_limit_seconds: number;
  image_id: string | null;
}

const toQuestion = (r: Row): Question => ({
  id: r.id,
  kind: r.kind,
  text: r.text,
  options: JSON.parse(r.options),
  correctIndex: r.correct_index,
  timeLimitSeconds: r.time_limit_seconds,
  imageUrl: r.image_id ? `/api/images/${r.image_id}` : null,
});

const COLUMNS = "id, kind, text, options, correct_index, time_limit_seconds, image_id";

/** A Quiz's Questions, in the Host's chosen order. Every method is scoped to one Quiz. */
export class Questions {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  list(quizId: string): Question[] {
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM questions WHERE quiz_id = ? ORDER BY position, id`)
      .all(quizId) as unknown as Row[];
    return rows.map(toQuestion);
  }

  add(quizId: string, input: QuestionInput): Question {
    const { next } = this.db
      .prepare("SELECT COALESCE(MAX(position), 0) + 1 AS next FROM questions WHERE quiz_id = ?")
      .get(quizId) as { next: number };
    const result = this.db
      .prepare(
        "INSERT INTO questions (quiz_id, position, kind, text, options, correct_index, time_limit_seconds) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(quizId, next, input.kind, input.text, JSON.stringify(input.options), input.correctIndex, input.timeLimitSeconds);
    return this.get(quizId, Number(result.lastInsertRowid))!;
  }

  get(quizId: string, id: number): Question | undefined {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM questions WHERE quiz_id = ? AND id = ?`)
      .get(quizId, id) as Row | undefined;
    return row && toQuestion(row);
  }

  update(quizId: string, id: number, input: QuestionInput): Question | undefined {
    this.db
      .prepare(
        "UPDATE questions SET kind = ?, text = ?, options = ?, correct_index = ?, time_limit_seconds = ? WHERE quiz_id = ? AND id = ?",
      )
      .run(input.kind, input.text, JSON.stringify(input.options), input.correctIndex, input.timeLimitSeconds, quizId, id);
    return this.get(quizId, id);
  }

  remove(quizId: string, id: number): boolean {
    return this.db.prepare("DELETE FROM questions WHERE quiz_id = ? AND id = ?").run(quizId, id).changes > 0;
  }

  /** Stores the image under a fresh id, so a replaced image's old URL stops working. */
  setImage(quizId: string, id: number, image: StoredImage): Question | undefined {
    const imageId = randomBytes(12).toString("hex");
    this.db
      .prepare("UPDATE questions SET image = ?, image_type = ?, image_id = ? WHERE quiz_id = ? AND id = ?")
      .run(image.data, image.type, imageId, quizId, id);
    return this.get(quizId, id);
  }

  clearImage(quizId: string, id: number): boolean {
    return (
      this.db
        .prepare("UPDATE questions SET image = NULL, image_type = NULL, image_id = NULL WHERE quiz_id = ? AND id = ?")
        .run(quizId, id).changes > 0
    );
  }

  image(imageId: string): { data: Uint8Array; type: string } | undefined {
    const row = this.db
      .prepare(
        `SELECT image, image_type FROM questions WHERE image_id = ?1
         UNION ALL SELECT image, image_type FROM game_questions WHERE image_id = ?1`,
      )
      .get(imageId) as
      | { image: Uint8Array; image_type: string }
      | undefined;
    return row && { data: row.image, type: row.image_type };
  }

  /** Applies a new order; `order` must list exactly this Quiz's Question ids. Returns false otherwise. */
  reorder(quizId: string, order: number[]): boolean {
    const current = this.list(quizId).map((q) => q.id);
    if (order.length !== current.length || new Set(order).size !== order.length) return false;
    if (!order.every((id) => current.includes(id))) return false;
    const update = this.db.prepare("UPDATE questions SET position = ? WHERE quiz_id = ? AND id = ?");
    inTransaction(this.db, () => order.forEach((id, index) => update.run(index + 1, quizId, id)));
    return true;
  }
}
