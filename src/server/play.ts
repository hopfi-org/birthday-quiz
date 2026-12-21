import type { DatabaseSync } from "node:sqlite";
import { inTransaction } from "./db.ts";

export type Phase = "lobby" | "question" | "closed" | "revealed" | "leaderboard" | "finished";

export const MAX_POINTS = 1000;
export const MIN_POINTS = 500;

/** Correct = 1000 points falling linearly to 500 at the time limit; wrong = 0. */
export function pointsFor(correct: boolean, elapsedMs: number, timeLimitSeconds: number): number {
  if (!correct) return 0;
  const fraction = Math.min(Math.max(elapsedMs / (timeLimitSeconds * 1000), 0), 1);
  return Math.round(MAX_POINTS - (MAX_POINTS - MIN_POINTS) * fraction);
}

export interface LeaderboardRow {
  rank: number;
  alias: string;
  icon: string;
  isTeam: boolean;
  score: number;
}

export interface PlayState {
  phase: Phase;
  /** 1-based number of the current Question; 0 in the lobby. */
  position: number;
  questionCount: number;
  /** Server time in ms, so screens can run the countdown on the server's clock. */
  serverNow: number;
  question: {
    text: string;
    options: string[];
    imageUrl: string | null;
    timeLimitSeconds: number;
    openedAt: number;
    /** Only from the reveal on. */
    correctIndex?: number;
  } | null;
  answeredCount: number;
  /** Only while the Leaderboard is shown, and after the last Question. */
  leaderboard: LeaderboardRow[] | null;
}

export interface PlayerPlay {
  answer: { choiceIndex: number } | null;
  /** Only from the reveal on. */
  result?: { correct: boolean; points: number; rank: number };
}

export type AnswerOutcome = "accepted" | "invalid-choice" | "not-open" | "already-answered";

interface GameRow {
  phase: Phase;
  position: number;
  question_opened_at: number | null;
}

interface QuestionRow {
  id: number;
  text: string;
  options: string;
  correct_index: number;
  time_limit_seconds: number;
  image_id: string | null;
}

const NEXT: Record<Phase, Phase | undefined> = {
  lobby: "question",
  question: "closed",
  closed: "revealed",
  revealed: "leaderboard",
  leaderboard: "question",
  finished: undefined,
};

/** Runs a Game's Questions: the Host-stepped phases, answers with server timestamps, scoring and ranks. */
export class Play {
  private db: DatabaseSync;
  private now: () => number;

  constructor(db: DatabaseSync, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
  }

  private game(gameId: string): GameRow {
    return this.db.prepare("SELECT phase, position, question_opened_at FROM games WHERE id = ?").get(gameId) as unknown as GameRow;
  }

  private question(gameId: string, position: number): QuestionRow | undefined {
    return this.db
      .prepare(
        `SELECT id, text, options, correct_index, time_limit_seconds, image_id
         FROM game_questions WHERE game_id = ? AND position = ?`,
      )
      .get(gameId, position) as QuestionRow | undefined;
  }

  private questionCount(gameId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM game_questions WHERE game_id = ?").get(gameId) as { n: number }).n;
  }

  /**
   * The next phase. Refused (`"over"`, or `"stale"` when the caller saw an older phase, such as a double-click)
   * so that one Host action never moves the Game twice. Points are added to Scores at the reveal.
   */
  advance(gameId: string, seen?: { phase: Phase; position: number }): PlayState | "over" | "stale" {
    const game = this.game(gameId);
    if (seen && (seen.phase !== game.phase || seen.position !== game.position)) return "stale";
    let next = NEXT[game.phase];
    if (!next) return "over";
    let position = game.position;
    if (next === "question") {
      position += 1;
      if (position > this.questionCount(gameId)) next = "finished";
    }
    inTransaction(this.db, () => {
      if (next === "revealed") this.applyPoints(gameId, this.question(gameId, game.position)!.id);
      if (next === "question")
        this.db.prepare("UPDATE games SET phase = ?, position = ?, question_opened_at = ?, status = 'running' WHERE id = ?").run(next, position, this.now(), gameId);
      else
        this.db
          .prepare("UPDATE games SET phase = ?, status = ? WHERE id = ?")
          .run(next, next === "finished" ? "finished" : "running", gameId);
    });
    return this.state(gameId);
  }

  private applyPoints(gameId: string, gameQuestionId: number): void {
    this.db
      .prepare(
        `UPDATE players SET score = score + COALESCE(
           (SELECT points FROM answers WHERE game_question_id = ? AND player_id = players.id), 0)
         WHERE game_id = ?`,
      )
      .run(gameQuestionId, gameId);
  }

  /** Records a Player's first answer to the open Question, timestamped by the server. */
  answer(gameId: string, playerId: number, choiceIndex: number): AnswerOutcome {
    const game = this.game(gameId);
    if (game.phase !== "question") return "not-open";
    const question = this.question(gameId, game.position)!;
    const options = JSON.parse(question.options) as string[];
    if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= options.length) return "invalid-choice";
    const answeredAt = this.now();
    const elapsed = answeredAt - game.question_opened_at!;
    if (elapsed > question.time_limit_seconds * 1000) return "not-open";
    const points = pointsFor(choiceIndex === question.correct_index, elapsed, question.time_limit_seconds);
    const result = this.db
      .prepare(
        `INSERT OR IGNORE INTO answers (game_question_id, player_id, choice_index, answered_at, points)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(question.id, playerId, choiceIndex, answeredAt, points);
    return result.changes === 1 ? "accepted" : "already-answered";
  }

  state(gameId: string): PlayState {
    const game = this.game(gameId);
    const revealed = game.phase === "revealed" || game.phase === "leaderboard";
    const question = game.position > 0 ? this.question(gameId, game.position) : undefined;
    const answeredCount = question
      ? (this.db.prepare("SELECT COUNT(*) AS n FROM answers WHERE game_question_id = ?").get(question.id) as { n: number }).n
      : 0;
    return {
      phase: game.phase,
      position: game.position,
      questionCount: this.questionCount(gameId),
      serverNow: this.now(),
      question:
        question && game.phase !== "finished"
          ? {
              text: question.text,
              options: JSON.parse(question.options),
              imageUrl: question.image_id ? `/api/images/${question.image_id}` : null,
              timeLimitSeconds: question.time_limit_seconds,
              openedAt: game.question_opened_at!,
              ...(revealed ? { correctIndex: question.correct_index } : {}),
            }
          : null,
      answeredCount,
      leaderboard: game.phase === "leaderboard" || game.phase === "finished" ? this.leaderboard(gameId) : null,
    };
  }

  /** Players by Score, best first; equal Scores share a rank (1, 1, 3). */
  leaderboard(gameId: string): LeaderboardRow[] {
    const rows = this.db
      .prepare("SELECT alias_name, alias_icon, is_team, score FROM players WHERE game_id = ? ORDER BY score DESC, id")
      .all(gameId) as { alias_name: string; alias_icon: string; is_team: number; score: number }[];
    return rows.map((r) => ({
      rank: 1 + rows.filter((o) => o.score > r.score).length,
      alias: r.alias_name,
      icon: r.alias_icon,
      isTeam: r.is_team === 1,
      score: r.score,
    }));
  }

  /** What one Player did on the current Question; the outcome appears only once the answer is revealed. */
  forPlayer(gameId: string, playerId: number): PlayerPlay {
    const game = this.game(gameId);
    const question = game.position > 0 ? this.question(gameId, game.position) : undefined;
    const row =
      question &&
      (this.db
        .prepare("SELECT choice_index, points FROM answers WHERE game_question_id = ? AND player_id = ?")
        .get(question.id, playerId) as { choice_index: number; points: number } | undefined);
    const play: PlayerPlay = { answer: row ? { choiceIndex: row.choice_index } : null };
    if (question && (game.phase === "revealed" || game.phase === "leaderboard" || game.phase === "finished")) {
      const score = (this.db.prepare("SELECT score FROM players WHERE id = ?").get(playerId) as { score: number }).score;
      const rank =
        1 + (this.db.prepare("SELECT COUNT(*) AS n FROM players WHERE game_id = ? AND score > ?").get(gameId, score) as { n: number }).n;
      play.result = { correct: !!row && row.choice_index === question.correct_index, points: row?.points ?? 0, rank };
    }
    return play;
  }
}
