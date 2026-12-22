import type { DatabaseSync } from "node:sqlite";
import { inTransaction } from "./db.ts";
import type { Language } from "./language.ts";
import { messages } from "./messages.ts";
import { type Picture, Pictures } from "./pictures.ts";

export type Phase = "lobby" | "question" | "closed" | "revealed" | "leaderboard" | "finished";

export const MAX_POINTS = 1000;
export const MIN_POINTS = 500;
/** Ad Hoc voting window: the Host reads the question aloud first, and closes voting by hand anyway. */
export const AD_HOC_TIME_LIMIT_SECONDS = 30;
const AD_HOC_OPTIONS = ["True", "False"];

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
  /** Rank on the previous Leaderboard (Score minus `gained`, ties 1, 1, 3); null on the first Leaderboard. */
  previousRank: number | null;
  /** Points gained in the last Question: the most recently revealed one, prepared or Ad Hoc. */
  gained: number;
}

/**
 * The top three places of the final Leaderboard, revealed by the Host one place at a time, third first. Places follow
 * the Leaderboard's ranks (ties 1, 1, 3), so a tie leaves the place below it empty; empty places are left out, and
 * so are Players without a point.
 */
export interface Podium {
  /** The occupied places in reveal order (3rd, 2nd, 1st), each with its Players. */
  places: { place: number; players: LeaderboardRow[] }[];
  /** How many of them the Host has revealed. */
  revealed: number;
}

export const PODIUM_PLACES = 3;

/** The Podium's places from a final Leaderboard. */
function podiumPlaces(rows: LeaderboardRow[]): Podium["places"] {
  const places: Podium["places"] = [];
  for (let place = PODIUM_PLACES; place >= 1; place--) {
    const players = rows.filter((r) => r.rank === place && r.score > 0);
    if (players.length) places.push({ place, players });
  }
  return places;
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
    /** Empty for an Ad Hoc Question. */
    pictures: Picture[];
    timeLimitSeconds: number;
    openedAt: number;
    /** Only from the reveal on. */
    correctIndex?: number;
  } | null;
  answeredCount: number;
  /** The Ad Hoc slot on screen, while the Host is in Ad Hoc mode. */
  adHoc: { slot: number; total: number } | null;
  /** Ad Hoc slots the Host has not used yet. */
  adHocLeft: number;
  /** Only while the Leaderboard is shown, and after the last Question. */
  leaderboard: LeaderboardRow[] | null;
  /** Only once the Game is finished. */
  podium: Podium | null;
  /** The Pictures behind the Podium (Pictures.collage); only once the Game is finished. */
  collage: Picture[] | null;
}

export interface PlayerPlay {
  answer: { choiceIndex: number } | null;
  /** Only from the reveal on. */
  result?: {
    correct: boolean;
    points: number;
    rank: number;
    previousRank: number | null;
    /** The correct answer of the Question the result is about (the last revealed one). */
    correctIndex: number;
    correctOption: string;
  };
}

export type AnswerOutcome = "accepted" | "invalid-choice" | "not-open" | "already-answered";

interface GameRow {
  phase: Phase;
  position: number;
  question_opened_at: number | null;
  adhoc_total: number;
  adhoc_used: number;
  adhoc_slot: number;
  podium_revealed: number;
  language: Language;
}

/** The Game's phase and position as the Host's screen saw them; the Podium reveal step counts on the final screen. */
export interface Seen {
  phase: Phase;
  position: number;
  podiumRevealed?: number;
}

/** What the Host can ask `advance` to do besides "the next phase". */
export interface AdvanceOptions {
  /** From a Leaderboard: enter Ad Hoc mode, or (inside it) go back to the Quiz. */
  to?: "adhoc" | "quiz";
  /** Closing voting on an Ad Hoc Question: the Host marks the correct answer (0 = True, 1 = False). */
  correctIndex?: number;
}

interface QuestionRow {
  id: number;
  kind: string;
  text: string;
  options: string;
  correct_index: number;
  time_limit_seconds: number;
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
  private pictures: Pictures;

  constructor(db: DatabaseSync, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
    this.pictures = new Pictures(db);
  }

  private game(gameId: string): GameRow {
    return this.db
      .prepare("SELECT phase, position, question_opened_at, adhoc_total, adhoc_used, adhoc_slot, podium_revealed, language FROM games WHERE id = ?")
      .get(gameId) as unknown as GameRow;
  }

  /** The Question on screen: an Ad Hoc slot (stored at position −slot) or the Quiz's Question at the Game's position. */
  private current(gameId: string, game: GameRow): QuestionRow | undefined {
    if (game.adhoc_slot > 0) return this.question(gameId, -game.adhoc_slot);
    return game.position > 0 ? this.question(gameId, game.position) : undefined;
  }

  private question(gameId: string, position: number): QuestionRow | undefined {
    return this.db
      .prepare(
        `SELECT id, kind, text, options, correct_index, time_limit_seconds
         FROM game_questions WHERE game_id = ? AND position = ?`,
      )
      .get(gameId, position) as QuestionRow | undefined;
  }

  private questionCount(gameId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM game_questions WHERE game_id = ? AND position > 0").get(gameId) as { n: number }).n;
  }

  /**
   * The next phase. Refused (`"over"`, `"invalid"` for a move the Game's phase does not allow, or `"stale"` when the
   * caller saw an older phase, such as a double-click) so that one Host action never moves the Game twice.
   * Points are added to Scores at the reveal. Once finished, each step reveals the next Podium place.
   */
  advance(gameId: string, seen?: Seen, options: AdvanceOptions = {}): PlayState | "over" | "stale" | "invalid" {
    const game = this.game(gameId);
    if (seen && (seen.phase !== game.phase || seen.position !== game.position)) return "stale";
    if (seen?.podiumRevealed !== undefined && seen.podiumRevealed !== game.podium_revealed) return "stale";
    if (game.phase === "finished") {
      if (options.to !== undefined || game.podium_revealed >= podiumPlaces(this.leaderboard(gameId)).length) return "over";
      this.db.prepare("UPDATE games SET podium_revealed = podium_revealed + 1 WHERE id = ?").run(gameId);
      return this.state(gameId);
    }
    const inAdHoc = game.adhoc_slot > 0;
    const { to } = options;
    if (to !== undefined && to !== "adhoc" && to !== "quiz") return "invalid";
    if (to === "adhoc" && (inAdHoc || game.phase !== "leaderboard" || game.adhoc_used >= game.adhoc_total)) return "invalid";
    if (to === "quiz" && (!inAdHoc || game.phase !== "leaderboard")) return "invalid";

    if (to === "adhoc") return this.openAdHoc(gameId, game.adhoc_used + 1);
    if (inAdHoc && game.phase === "leaderboard") {
      if (to === "quiz" || game.adhoc_used >= game.adhoc_total) {
        this.db.prepare("UPDATE games SET adhoc_slot = 0 WHERE id = ?").run(gameId);
        return this.state(gameId);
      }
      return this.openAdHoc(gameId, game.adhoc_used + 1);
    }
    if (inAdHoc && game.phase === "closed") {
      const { correctIndex } = options;
      if (correctIndex !== 0 && correctIndex !== 1) return "invalid";
      inTransaction(this.db, () => {
        const question = this.current(gameId, game)!;
        this.db.prepare("UPDATE game_questions SET correct_index = ? WHERE id = ?").run(correctIndex, question.id);
        // Speed points were stored for every vote while the correct answer was still unknown: the wrong ones earn nothing.
        this.db.prepare("UPDATE answers SET points = 0 WHERE game_question_id = ? AND choice_index != ?").run(question.id, correctIndex);
        this.applyPoints(gameId, question.id);
        this.db.prepare("UPDATE games SET phase = 'revealed' WHERE id = ?").run(gameId);
      });
      return this.state(gameId);
    }

    let next = NEXT[game.phase]!;
    let position = game.position;
    if (next === "question") {
      position += 1;
      if (position > this.questionCount(gameId)) next = "finished";
    }
    inTransaction(this.db, () => {
      if (next === "revealed") this.applyPoints(gameId, this.current(gameId, game)!.id);
      if (next === "question")
        this.db.prepare("UPDATE games SET phase = ?, position = ?, question_opened_at = ?, status = 'running' WHERE id = ?").run(next, position, this.now(), gameId);
      else
        this.db
          .prepare("UPDATE games SET phase = ?, status = ? WHERE id = ?")
          .run(next, next === "finished" ? "finished" : "running", gameId);
    });
    return this.state(gameId);
  }

  /** Puts Ad Hoc slot `slot` on screen with voting open. The question text is not stored: the Host reads it aloud. */
  private openAdHoc(gameId: string, slot: number): PlayState {
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO game_questions (game_id, position, kind, text, options, correct_index, time_limit_seconds)
           VALUES (?, ?, 'ad_hoc', '', ?, -1, ?)`,
        )
        .run(gameId, -slot, JSON.stringify(AD_HOC_OPTIONS), AD_HOC_TIME_LIMIT_SECONDS);
      this.db
        .prepare(
          "UPDATE games SET phase = 'question', question_opened_at = ?, adhoc_used = ?, adhoc_slot = ?, status = 'running' WHERE id = ?",
        )
        .run(this.now(), slot, slot, gameId);
    });
    return this.state(gameId);
  }

  /** Adds the Question's points to the Scores and records it as the latest revealed Question. */
  private applyPoints(gameId: string, gameQuestionId: number): void {
    this.db
      .prepare(
        `UPDATE game_questions SET reveal_order = 1 + (SELECT COALESCE(MAX(reveal_order), 0) FROM game_questions WHERE game_id = ?)
         WHERE id = ?`,
      )
      .run(gameId, gameQuestionId);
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
    const question = this.current(gameId, game)!;
    const options = JSON.parse(question.options) as string[];
    if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= options.length) return "invalid-choice";
    const answeredAt = this.now();
    const elapsed = answeredAt - game.question_opened_at!;
    if (elapsed > question.time_limit_seconds * 1000) return "not-open";
    // An Ad Hoc answer is not known yet: every vote gets its speed points, and the reveal takes them from the wrong ones.
    const points = pointsFor(question.kind === "ad_hoc" || choiceIndex === question.correct_index, elapsed, question.time_limit_seconds);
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
    const question = this.current(gameId, game);
    const leaderboard = game.phase === "leaderboard" || game.phase === "finished" ? this.leaderboard(gameId) : null;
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
              options: this.optionsOf(question, game.language),
              pictures: this.pictures.of("game_question", question.id),
              timeLimitSeconds: question.time_limit_seconds,
              openedAt: game.question_opened_at!,
              ...(revealed ? { correctIndex: question.correct_index } : {}),
            }
          : null,
      answeredCount,
      adHoc: game.adhoc_slot > 0 ? { slot: game.adhoc_slot, total: game.adhoc_total } : null,
      adHocLeft: game.adhoc_total - game.adhoc_used,
      leaderboard,
      podium: game.phase === "finished" ? { places: podiumPlaces(leaderboard!), revealed: game.podium_revealed } : null,
      collage: game.phase === "finished" ? this.pictures.collage(gameId) : null,
    };
  }

  /** The answer options as shown: the fixed True/False ones are in the Game's Language, Host-authored ones as written. */
  private optionsOf(question: QuestionRow, language: Language): string[] {
    if (question.kind === "true_false" || question.kind === "ad_hoc") {
      const m = messages(language);
      return [m.trueLabel, m.falseLabel];
    }
    return JSON.parse(question.options);
  }

  /**
   * Players by Score, best first; equal Scores share a rank (1, 1, 3). The previous ranking is derived from the saved
   * answers, never stored (ADR-0001): each Score minus the points of the last Question, ranked the same way.
   */
  leaderboard(gameId: string): LeaderboardRow[] {
    return this.standings(gameId).map(({ id: _, ...row }) => row);
  }

  private standings(gameId: string): (LeaderboardRow & { id: number })[] {
    const game = this.game(gameId);
    const last = this.lastRevealed(gameId) ?? this.current(gameId, game);
    const rows = this.db
      .prepare(
        `SELECT p.id, p.alias_name, p.alias_icon, p.is_team, p.score, COALESCE(a.points, 0) AS gained
         FROM players p LEFT JOIN answers a ON a.player_id = p.id AND a.game_question_id = ?
         WHERE p.game_id = ? ORDER BY p.score DESC, p.id`,
      )
      .all(last?.id ?? -1, gameId) as { id: number; alias_name: string; alias_icon: string; is_team: number; score: number; gained: number }[];
    // Only one Question revealed so far (finishing leaves position at the last Question): nothing to compare with.
    const firstLeaderboard = game.position + game.adhoc_used <= 1;
    const rankAmong = (scores: number[], score: number) => 1 + scores.filter((s) => s > score).length;
    const scores = rows.map((r) => r.score);
    const previousScores = rows.map((r) => r.score - r.gained);
    return rows.map((r, i) => ({
      id: r.id,
      rank: rankAmong(scores, r.score),
      alias: r.alias_name,
      icon: r.alias_icon,
      isTeam: r.is_team === 1,
      score: r.score,
      previousRank: firstLeaderboard ? null : rankAmong(previousScores, previousScores[i]),
      gained: r.gained,
    }));
  }

  /** The most recently revealed Question, prepared or Ad Hoc (undefined in a Game revealed before reveal_order existed). */
  private lastRevealed(gameId: string): QuestionRow | undefined {
    return this.db
      .prepare(
        `SELECT id, kind, text, options, correct_index, time_limit_seconds FROM game_questions
         WHERE game_id = ? AND reveal_order IS NOT NULL ORDER BY reveal_order DESC LIMIT 1`,
      )
      .get(gameId) as QuestionRow | undefined;
  }

  private answerOf(gameQuestionId: number, playerId: number): { choice_index: number; points: number } | undefined {
    return this.db
      .prepare("SELECT choice_index, points FROM answers WHERE game_question_id = ? AND player_id = ?")
      .get(gameQuestionId, playerId) as { choice_index: number; points: number } | undefined;
  }

  /**
   * What one Player did on the current Question; the outcome appears only once the answer is revealed. The result is
   * about the last revealed Question, like the Leaderboard: after Ad Hoc mode that is the Ad Hoc slot, not the
   * Quiz's Question the Game went back to.
   */
  forPlayer(gameId: string, playerId: number): PlayerPlay {
    const game = this.game(gameId);
    const question = this.current(gameId, game);
    const row = question && this.answerOf(question.id, playerId);
    const play: PlayerPlay = { answer: row ? { choiceIndex: row.choice_index } : null };
    if (question && (game.phase === "revealed" || game.phase === "leaderboard" || game.phase === "finished")) {
      const revealed = this.lastRevealed(gameId) ?? question;
      const answer = revealed.id === question.id ? row : this.answerOf(revealed.id, playerId);
      const mine = this.standings(gameId).find((r) => r.id === playerId)!;
      play.result = {
        correct: !!answer && answer.choice_index === revealed.correct_index,
        points: answer?.points ?? 0,
        rank: mine.rank,
        previousRank: mine.previousRank,
        correctIndex: revealed.correct_index,
        correctOption: this.optionsOf(revealed, game.language)[revealed.correct_index],
      };
    }
    return play;
  }
}
