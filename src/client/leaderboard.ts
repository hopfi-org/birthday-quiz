import type { LeaderboardRow } from "./api.ts";

/** How many rows the Presenter Screen shows; the callouts still look at everyone. */
export const LEADERBOARD_SIZE = 10;

/** Places risen (positive) or fallen (negative) because of the last Question; null on the first Leaderboard. */
export function movement({ rank, previousRank }: Pick<LeaderboardRow, "rank" | "previousRank">): number | null {
  return previousRank === null ? null : previousRank - rank;
}

/** The Score before the last Question. */
export const previousScore = (row: LeaderboardRow): number => row.score - row.gained;

export interface Callouts {
  /** Rose the most places in the last Question (at least one). */
  climber?: LeaderboardRow;
  /** Gained the most points in the last Question (more than 0). */
  mostPoints?: LeaderboardRow;
}

/** The "Biggest climber" and "Most points" of the last Question; none qualifies on the first Leaderboard. Ties go to the better-placed row. */
export function callouts(rows: LeaderboardRow[]): Callouts {
  if (rows.some((r) => r.previousRank === null)) return {};
  const result: Callouts = {};
  for (const r of rows) {
    const rose = movement(r)!;
    if (rose > 0 && (!result.climber || rose > movement(result.climber)!)) result.climber = r;
    if (r.gained > 0 && (!result.mostPoints || r.gained > result.mostPoints.gained)) result.mostPoints = r;
  }
  return result;
}

/** The rows as they stood before the last Question: by previous Score, the current order kept among equals. */
export function previousOrder(rows: LeaderboardRow[]): LeaderboardRow[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((x, y) => previousScore(y.r) - previousScore(x.r) || x.i - y.i)
    .map(({ r }) => r);
}
