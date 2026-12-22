import { describe, expect, it } from "vitest";
import { callouts, movement, previousOrder } from "../../src/client/leaderboard.ts";

/** A Leaderboard row as the server sends it; only what the callouts look at varies. */
const row = (alias: string, rank: number, previousRank: number | null, gained: number, score: number) => ({
  alias,
  icon: "🎈",
  isTeam: false,
  rank,
  previousRank,
  gained,
  score,
});

describe("Movement", () => {
  it("counts places risen as positive, fallen as negative, and is unknown on the first Leaderboard", () => {
    expect(movement(row("a", 1, 3, 900, 1800))).toBe(2);
    expect(movement(row("a", 4, 3, 0, 900))).toBe(-1);
    expect(movement(row("a", 2, 2, 0, 900))).toBe(0);
    expect(movement(row("a", 1, null, 900, 900))).toBeNull();
  });
});

describe("callouts", () => {
  it("name the Biggest climber and who scored Most points in the last Question", () => {
    const rows = [row("Ann", 1, 1, 500, 2500), row("Ben", 2, 4, 1000, 2000), row("Cid", 3, 2, 0, 1500), row("Dee", 4, 3, 0, 1000)];
    expect(callouts(rows)).toEqual({ climber: rows[1], mostPoints: rows[1] });
  });

  it("pick the better-placed Player on a tie", () => {
    const rows = [row("Ann", 1, 3, 1000, 2000), row("Ben", 2, 4, 1000, 1900), row("Cid", 3, 1, 0, 1800), row("Dee", 4, 2, 0, 1700)];
    expect(callouts(rows)).toEqual({ climber: rows[0], mostPoints: rows[0] });
  });

  it("are left out when nothing qualifies: nobody rose, nobody scored, or on the first Leaderboard", () => {
    expect(callouts([row("Ann", 1, 1, 0, 1000), row("Ben", 2, 2, 0, 0)])).toEqual({});
    expect(callouts([row("Ann", 1, 1, 800, 1800), row("Ben", 2, 2, 0, 0)])).toEqual({ mostPoints: expect.objectContaining({ alias: "Ann" }) });
    expect(callouts([row("Ann", 1, null, 1000, 1000), row("Ben", 2, null, 0, 0)])).toEqual({});
  });

  it("may name a climber outside the top 10", () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(`P${i + 1}`, i + 1, i + 1, 0, 1000 - i));
    rows[11] = row("P12", 12, 20, 300, 989);
    expect(callouts(rows).climber?.alias).toBe("P12");
  });
});

describe("previous order", () => {
  it("lists the rows as they stood on the previous Leaderboard, keeping the current order among equals", () => {
    const rows = [row("Ann", 1, 2, 1000, 1500), row("Ben", 2, 1, 0, 1000), row("Cid", 3, 3, 0, 0), row("Dee", 3, 3, 0, 0)];
    expect(previousOrder(rows).map((r) => r.alias)).toEqual(["Ben", "Ann", "Cid", "Dee"]);
  });
});
