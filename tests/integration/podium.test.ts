import type { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.ts";
import { openDatabase } from "../../src/server/db.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

let app: ReturnType<typeof createApp>;
let db: DatabaseSync;
let clock: number;

beforeEach(() => {
  clock = 1_000_000;
  db = openDatabase(":memory:");
  app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test", now: () => clock });
});

const json = (method: string, path: string, body?: unknown, token?: string) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

interface Podium {
  places: { place: number; players: { alias: string; score: number }[] }[];
  revealed: number;
}
interface State {
  phase: string;
  position: number;
  leaderboard: { alias: string; rank: number; score: number }[] | null;
  podium: Podium | null;
  collage: { url: string; width: number; height: number; seed: number }[] | null;
}

async function setup(count = 1) {
  const quiz = (await (await json("POST", "/api/quizzes", { title: "Anna's 40th", password: "cake" })).json()) as { id: string; token: string };
  for (let i = 1; i <= count; i++)
    await json("POST", `/api/quizzes/${quiz.id}/questions`, { text: `Question ${i}?`, options: ["a", "b"], correctIndex: 0, timeLimitSeconds: 20 }, quiz.token);
  const game = (await (await json("POST", `/api/quizzes/${quiz.id}/games`, {}, quiz.token)).json()) as { id: string };
  return { gameId: game.id, host: quiz.token, quizId: quiz.id };
}
const join = async (gameId: string) =>
  (await (await json("POST", `/api/games/${gameId}/players`, {})).json()) as { token: string; player: { alias: string } };
const advance = (gameId: string, host: string, body: object = {}) => json("POST", `/api/games/${gameId}/advance`, body, host);
const answer = (gameId: string, token: string, choiceIndex: number) => json("POST", `/api/games/${gameId}/answers`, { choiceIndex }, token);
const state = async (gameId: string) => (await (await json("GET", `/api/games/${gameId}/state`)).json()) as State;
async function steps(gameId: string, host: string, n: number) {
  for (let i = 0; i < n; i++) expect((await advance(gameId, host)).status).toBe(200);
}

/**
 * One Question: `a` and `b` answer right at once (1000 each, sharing 1st place), `c` right but later (875: 3rd
 * place, as 2nd is taken by the tie) and `d` wrong (0 points: never on the Podium). The Game is then finished.
 */
async function finishedWithTie() {
  const { gameId, host } = await setup(1);
  const [a, b, c, d] = [await join(gameId), await join(gameId), await join(gameId), await join(gameId)];
  await steps(gameId, host, 1);
  await answer(gameId, a.token, 0);
  await answer(gameId, b.token, 0);
  clock += 5000;
  await answer(gameId, c.token, 0);
  await answer(gameId, d.token, 1);
  await steps(gameId, host, 4);
  const alias = (p: { player: { alias: string } }) => p.player.alias;
  return { gameId, host, a: alias(a), b: alias(b), c: alias(c), d: alias(d) };
}

const placesOf = (podium: Podium) => podium.places.map((p) => ({ place: p.place, aliases: p.players.map((r) => r.alias).sort() }));

describe("the Podium", () => {
  it("holds the occupied places among the top three in reveal order (3rd first); tied Players share a place", async () => {
    const { gameId, a, b, c } = await finishedWithTie();
    const { phase, podium } = await state(gameId);
    expect(phase).toBe("finished");
    expect(podium!.revealed).toBe(0);
    expect(placesOf(podium!)).toEqual([
      { place: 3, aliases: [c] },
      { place: 1, aliases: [a, b].sort() },
    ]);
  });

  it("is revealed one Host step per occupied place, then the Game is over", async () => {
    const { gameId, host } = await finishedWithTie();
    expect((await (await advance(gameId, host)).json()).podium.revealed).toBe(1);
    expect((await state(gameId)).podium!.revealed).toBe(1);
    expect((await (await advance(gameId, host)).json()).podium.revealed).toBe(2);
    expect((await advance(gameId, host)).status).toBe(409);
    expect((await state(gameId)).podium!.revealed).toBe(2);
  });

  it("refuses a repeated step for a reveal the Host's screen did not see", async () => {
    const { gameId, host } = await finishedWithTie();
    const seen = { phase: "finished", position: 1, podiumRevealed: 0 };
    expect((await advance(gameId, host, seen)).status).toBe(200);
    expect((await advance(gameId, host, seen)).status).toBe(409);
    expect((await state(gameId)).podium!.revealed).toBe(1);
  });

  it("keeps the reveal step when the app starts again on the same database", async () => {
    const { gameId, host } = await finishedWithTie();
    await steps(gameId, host, 1);
    app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test", now: () => clock });
    expect((await state(gameId)).podium!.revealed).toBe(1);
  });

  it("puts one Player on each of the three places when nobody ties", async () => {
    const { gameId, host } = await setup(1);
    const players = [await join(gameId), await join(gameId), await join(gameId), await join(gameId)];
    await steps(gameId, host, 1);
    for (const p of players) {
      await answer(gameId, p.token, 0);
      clock += 1000;
    }
    await steps(gameId, host, 4);
    const { podium } = await state(gameId);
    expect(placesOf(podium!)).toEqual([3, 2, 1].map((place) => ({ place, aliases: [players[place - 1].player.alias] })));
  });

  it("is empty when nobody scored", async () => {
    const { gameId, host } = await setup(1);
    await join(gameId);
    await steps(gameId, host, 5);
    expect((await state(gameId)).podium).toEqual({ places: [], revealed: 0 });
    expect((await advance(gameId, host)).status).toBe(409);
  });

  it("is only there once the Game is finished", async () => {
    const { gameId, host } = await setup(1);
    await join(gameId);
    expect((await state(gameId)).podium).toBeNull();
    await steps(gameId, host, 4);
    expect((await state(gameId)).phase).toBe("leaderboard");
    expect((await state(gameId)).podium).toBeNull();
  });
});

describe("the collage behind the Podium", () => {
  const png = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#c82864" } }).png().toBuffer();

  /**
   * A finished Game of a Quiz whose Questions have the given numbers of Pictures. Each Picture is told apart by its
   * width: 300 + 100 × Question + 10 × Picture (both counted from 1).
   */
  async function finishedWithPictures(pictureCounts: number[]) {
    const quiz = (await (await json("POST", "/api/quizzes", { title: "Anna's 40th", password: "cake" })).json()) as { id: string; token: string };
    for (const [q, count] of pictureCounts.entries()) {
      const question = (await (
        await json("POST", `/api/quizzes/${quiz.id}/questions`, { text: `Question ${q + 1}?`, options: ["a", "b"], correctIndex: 0 }, quiz.token)
      ).json()) as { id: number };
      for (let k = 1; k <= count; k++)
        await app.request(`/api/quizzes/${quiz.id}/questions/${question.id}/pictures`, {
          method: "POST",
          headers: { "content-type": "image/png", authorization: `Bearer ${quiz.token}` },
          body: new Uint8Array(await png(300 + 100 * (q + 1) + 10 * k, 300)),
        });
    }
    const game = (await (await json("POST", `/api/quizzes/${quiz.id}/games`, {}, quiz.token)).json()) as { id: string };
    await join(game.id);
    await steps(game.id, quiz.token, 4 * pictureCounts.length + 1);
    expect((await state(game.id)).phase).toBe("finished");
    return game.id;
  }
  const tag = (width: number) => `Q${Math.floor((width - 300) / 100)}P${(width - 300) % 100 / 10}`;
  const collageOf = async (gameId: string) => (await state(gameId)).collage!.map((p) => tag(p.width));

  it("takes the first Picture of each Question in Quiz order, then fills up with the others", async () => {
    const gameId = await finishedWithPictures([4, 0, 2, 1]);
    expect(await collageOf(gameId)).toEqual(["Q1P1", "Q3P1", "Q4P1", "Q1P2", "Q3P2", "Q1P3", "Q1P4"]);
  });

  it("holds at most 12 Pictures", async () => {
    const gameId = await finishedWithPictures([4, 4, 4, 4]);
    expect(await collageOf(gameId)).toEqual(["Q1P1", "Q2P1", "Q3P1", "Q4P1", "Q1P2", "Q2P2", "Q3P2", "Q4P2", "Q1P3", "Q2P3", "Q3P3", "Q4P3"]);
  });

  it("is empty for a Quiz without Pictures", async () => {
    const gameId = await finishedWithPictures([0, 0]);
    expect((await state(gameId)).collage).toEqual([]);
  });

  it("is only there once the Game is finished", async () => {
    const { gameId } = await setup(1);
    expect((await state(gameId)).collage).toBeNull();
  });
});
