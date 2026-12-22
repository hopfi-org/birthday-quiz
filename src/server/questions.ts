import type { DatabaseSync } from "node:sqlite";
import { inTransaction } from "./db.ts";
import type { StoredImage } from "./images.ts";
import { type Picture, Pictures } from "./pictures.ts";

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
  pictures: Picture[];
}

interface Row {
  id: number;
  kind: QuestionKind;
  text: string;
  options: string;
  correct_index: number;
  time_limit_seconds: number;
}

const toQuestion = (r: Row, pictures: Picture[]): Question => ({
  id: r.id,
  kind: r.kind,
  text: r.text,
  options: JSON.parse(r.options),
  correctIndex: r.correct_index,
  timeLimitSeconds: r.time_limit_seconds,
  pictures,
});

const COLUMNS = "id, kind, text, options, correct_index, time_limit_seconds";

/** A Quiz's Questions, in the Host's chosen order. Every method is scoped to one Quiz. */
export class Questions {
  private db: DatabaseSync;
  private pictures: Pictures;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.pictures = new Pictures(db);
  }

  private withPictures = (r: Row): Question => toQuestion(r, this.pictures.of("question", r.id));

  list(quizId: string): Question[] {
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM questions WHERE quiz_id = ? ORDER BY position, id`)
      .all(quizId) as unknown as Row[];
    return rows.map(this.withPictures);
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
    return row && this.withPictures(row);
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

  /** Adds a Picture to the Question: "full" when it already has the most allowed, undefined if there is no such Question. */
  addPicture(quizId: string, id: number, image: StoredImage, seed?: number): Question | "full" | undefined {
    if (!this.get(quizId, id)) return undefined;
    return this.pictures.add(id, image, seed) ? this.get(quizId, id) : "full";
  }

  /** Removes one Picture; false unless it belongs to this Question of this Quiz. */
  removePicture(quizId: string, id: number, pictureId: string): boolean {
    return !!this.get(quizId, id) && this.pictures.remove(id, pictureId);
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
