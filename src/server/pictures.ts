import type { DatabaseSync } from "node:sqlite";
import type { StoredImage } from "./images.ts";
import { randomHex, randomInt } from "./random.ts";

/** How many Pictures a Question can have. */
export const MAX_PICTURES_PER_QUESTION = 4;
/** How many Pictures the collage behind the Podium holds. */
export const MAX_COLLAGE_PICTURES = 12;

/**
 * A Picture as the screens see it. `seed` picks its tilt and place in the photo-book layout; the Game copy keeps it,
 * so the Host preview and the Presenter Screen arrange a Question the same way.
 */
export interface Picture {
  id: string;
  url: string;
  width: number;
  height: number;
  seed: number;
}

/** The Picture tables: one for the Quiz's Questions, one for each Game's copy. */
export type PictureOwner = "question" | "game_question";

const TABLES: Record<PictureOwner, { table: string; key: string }> = {
  question: { table: "question_pictures", key: "question_id" },
  game_question: { table: "game_question_pictures", key: "game_question_id" },
};

interface Row {
  id: string;
  width: number;
  height: number;
  seed: number;
}

/** A fresh unguessable Picture id: the URL is public, so knowing it is what lets a screen show the Picture. */
const newPictureId = () => randomHex(12);
/** Layout seeds are whole numbers from 0 to 2^31 - 1. */
const SEED_RANGE = 2 ** 31;
export const newPictureSeed = () => randomInt(SEED_RANGE);
export const isPictureSeed = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < SEED_RANGE;

const toPicture = (r: Row): Picture => ({ id: r.id, url: `/api/pictures/${r.id}`, width: r.width, height: r.height, seed: r.seed });

/** Pictures of Questions and of Game Questions, stored as BLOBs in SQLite (ADR-0001), in upload order. */
export class Pictures {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** The Pictures of one Question (or Game Question), in upload order. */
  of(owner: PictureOwner, ownerId: number): Picture[] {
    const { table, key } = TABLES[owner];
    const rows = this.db
      .prepare(`SELECT id, width, height, seed FROM ${table} WHERE ${key} = ? ORDER BY position, rowid`)
      .all(ownerId) as unknown as Row[];
    return rows.map(toPicture);
  }

  /**
   * Adds a Picture to a Question; false when it already has the most Pictures allowed. `seed` is the one a preview
   * already used (the new-Question form picks it before the Question exists); otherwise a fresh one.
   */
  add(questionId: number, image: StoredImage, seed: number = newPictureSeed()): boolean {
    const { n, next } = this.db
      .prepare("SELECT COUNT(*) AS n, COALESCE(MAX(position), 0) + 1 AS next FROM question_pictures WHERE question_id = ?")
      .get(questionId) as { n: number; next: number };
    if (n >= MAX_PICTURES_PER_QUESTION) return false;
    this.db
      .prepare(
        "INSERT INTO question_pictures (id, question_id, position, data, type, width, height, seed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(newPictureId(), questionId, next, image.data, image.type, image.width, image.height, seed);
    return true;
  }

  remove(questionId: number, pictureId: string): boolean {
    return (
      this.db.prepare("DELETE FROM question_pictures WHERE question_id = ? AND id = ?").run(questionId, pictureId).changes > 0
    );
  }

  /** Copies a Question's Pictures to its Game copy, under new ids: removing a Picture from the Quiz must not reach the Game. */
  copyToGame(questionId: number, gameQuestionId: number): void {
    const rows = this.db
      .prepare("SELECT position, data, type, width, height, seed FROM question_pictures WHERE question_id = ? ORDER BY position, rowid")
      .all(questionId) as Record<string, any>[];
    const insert = this.db.prepare(
      `INSERT INTO game_question_pictures (id, game_question_id, position, data, type, width, height, seed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const r of rows) insert.run(newPictureId(), gameQuestionId, r.position, r.data, r.type, r.width, r.height, r.seed);
  }

  /**
   * The Pictures of a Game's collage, behind the Podium: the first Picture of each Question in Quiz order, then the
   * second of each, and so on, up to MAX_COLLAGE_PICTURES. Ad Hoc slots have none. Always the same for a Game.
   */
  collage(gameId: string): Picture[] {
    const rows = this.db
      .prepare(
        `SELECT p.id, p.width, p.height, p.seed,
                ROW_NUMBER() OVER (PARTITION BY p.game_question_id ORDER BY p.position, p.rowid) AS nth
         FROM game_question_pictures p JOIN game_questions q ON q.id = p.game_question_id
         WHERE q.game_id = ? AND q.position > 0
         ORDER BY nth, q.position LIMIT ?`,
      )
      .all(gameId, MAX_COLLAGE_PICTURES) as unknown as Row[];
    return rows.map(toPicture);
  }

  /** The stored bytes of any Picture, Quiz or Game, by its public id. */
  file(pictureId: string): { data: Uint8Array; type: string } | undefined {
    const row = this.db
      .prepare(
        `SELECT data, type FROM question_pictures WHERE id = ?1
         UNION ALL SELECT data, type FROM game_question_pictures WHERE id = ?1`,
      )
      .get(pictureId) as { data: Uint8Array; type: string } | undefined;
    return row && { data: row.data, type: row.type };
  }
}
