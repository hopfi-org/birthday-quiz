import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as pathJoin } from "node:path";
import type { DatabaseSync } from "node:sqlite";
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

interface State {
  phase: string;
  position: number;
  questionCount: number;
  answeredCount: number;
  question: { text: string; options: string[]; timeLimitSeconds: number; correctIndex?: number } | null;
  leaderboard: { rank: number; alias: string; score: number }[] | null;
}

/** A Quiz with `count` Questions (20 s limit, option 0 correct), a started Game, and the Host token. */
async function setup(count = 2) {
  const quiz = (await (await json("POST", "/api/quizzes", { title: "Anna's 40th", password: "cake" })).json()) as {
    id: string;
    token: string;
  };
  for (let i = 1; i <= count; i++)
    await json("POST", `/api/quizzes/${quiz.id}/questions`, { text: `Question ${i}?`, options: ["a", "b", "c"], correctIndex: 0, timeLimitSeconds: 20 }, quiz.token);
  const game = (await (await json("POST", `/api/quizzes/${quiz.id}/games`, {}, quiz.token)).json()) as { id: string };
  return { gameId: game.id, host: quiz.token };
}

async function join(gameId: string) {
  return ((await (await json("POST", `/api/games/${gameId}/players`, {})).json()) as { token: string }).token;
}
const advance = (gameId: string, host: string) => json("POST", `/api/games/${gameId}/advance`, {}, host);
const answer = (gameId: string, token: string, choiceIndex: number) =>
  json("POST", `/api/games/${gameId}/answers`, { choiceIndex }, token);
const state = async (gameId: string) => (await (await json("GET", `/api/games/${gameId}/state`)).json()) as State;
const me = async (gameId: string, token: string) =>
  (await (await json("GET", `/api/games/${gameId}/players/me`, undefined, token)).json()) as any;

async function toPhase(gameId: string, host: string, phases: string[]) {
  for (const phase of phases) {
    expect(((await (await advance(gameId, host)).json()) as State).phase).toBe(phase);
  }
}

describe("stepping through a Question", () => {
  it("moves question → closed → revealed → leaderboard → next Question → finished, only for the Host", async () => {
    const { gameId, host } = await setup(2);
    expect((await state(gameId)).phase).toBe("lobby");
    expect((await advance(gameId, "")).status).toBe(401);
    expect((await json("POST", `/api/games/${gameId}/advance`, {})).status).toBe(401);

    await toPhase(gameId, host, ["question", "closed", "revealed", "leaderboard", "question"]);
    expect((await state(gameId)).position).toBe(2);
    expect((await json("GET", `/api/games/${gameId}`)).status).toBe(200);
    await toPhase(gameId, host, ["closed", "revealed", "leaderboard", "finished"]);
    expect((await advance(gameId, host)).status).toBe(409);
    expect(((await (await json("GET", `/api/games/${gameId}`)).json()) as { status: string }).status).toBe("finished");
  });

  it("refuses a repeated click on a phase that is already over, so one action never moves the Game twice", async () => {
    const { gameId, host } = await setup(1);
    const seen = { phase: "lobby", position: 0 };
    expect((await json("POST", `/api/games/${gameId}/advance`, seen, host)).status).toBe(200);
    expect((await json("POST", `/api/games/${gameId}/advance`, seen, host)).status).toBe(409);
    expect((await state(gameId)).phase).toBe("question");
  });

  it("hides the correct answer until the reveal", async () => {
    const { gameId, host } = await setup(1);
    await toPhase(gameId, host, ["question"]);
    expect((await state(gameId)).question).toMatchObject({ text: "Question 1?", options: ["a", "b", "c"], timeLimitSeconds: 20 });
    expect((await state(gameId)).question).not.toHaveProperty("correctIndex");
    await toPhase(gameId, host, ["closed"]);
    expect((await state(gameId)).question).not.toHaveProperty("correctIndex");
    await toPhase(gameId, host, ["revealed"]);
    expect((await state(gameId)).question?.correctIndex).toBe(0);
  });
});

describe("answering and speed scoring", () => {
  async function scoreAfter(elapsedMs: number, choice: number) {
    const { gameId, host } = await setup(1);
    const token = await join(gameId);
    await toPhase(gameId, host, ["question"]);
    clock += elapsedMs;
    expect((await answer(gameId, token, choice)).status).toBe(201);
    await toPhase(gameId, host, ["closed", "revealed"]);
    return (await me(gameId, token)).result as { correct: boolean; points: number };
  }

  it("scores 1000 at the start, 750 halfway and 500 at the time limit", async () => {
    expect((await scoreAfter(0, 0)).points).toBe(1000);
    expect((await scoreAfter(10_000, 0)).points).toBe(750);
    expect((await scoreAfter(20_000, 0)).points).toBe(500);
  });

  it("scores 0 for a wrong answer and for no answer", async () => {
    expect(await scoreAfter(1000, 1)).toEqual({ correct: false, points: 0, rank: 1 });
    const { gameId, host } = await setup(1);
    const token = await join(gameId);
    await toPhase(gameId, host, ["question", "closed", "revealed"]);
    expect((await me(gameId, token)).result).toEqual({ correct: false, points: 0, rank: 1 });
  });

  it("keeps the first answer: a second tap is refused and changes nothing", async () => {
    const { gameId, host } = await setup(1);
    const token = await join(gameId);
    await toPhase(gameId, host, ["question"]);
    expect((await answer(gameId, token, 1)).status).toBe(201);
    clock += 1000;
    expect((await answer(gameId, token, 0)).status).toBe(409);
    expect((await state(gameId)).answeredCount).toBe(1);
    await toPhase(gameId, host, ["closed", "revealed"]);
    expect((await me(gameId, token)).result).toMatchObject({ correct: false, points: 0 });
  });

  it("refuses an answer after the Host closed answers, or after the time limit", async () => {
    const { gameId, host } = await setup(1);
    const token = await join(gameId);
    const slow = await join(gameId);
    await toPhase(gameId, host, ["question"]);
    clock += 20_001;
    expect((await answer(gameId, slow, 0)).status).toBe(409);
    clock = 1_000_000 + 1000;
    await toPhase(gameId, host, ["closed"]);
    expect((await answer(gameId, token, 0)).status).toBe(409);
    await toPhase(gameId, host, ["revealed"]);
    expect((await me(gameId, token)).result).toMatchObject({ points: 0 });
  });

  it("refuses unknown Players, bad choices and answers outside a Question", async () => {
    const { gameId, host } = await setup(1);
    const token = await join(gameId);
    expect((await answer(gameId, token, 0)).status).toBe(409);
    await toPhase(gameId, host, ["question"]);
    expect((await answer(gameId, "nope", 0)).status).toBe(401);
    expect((await answer(gameId, token, 3)).status).toBe(400);
    expect((await answer(gameId, token, -1)).status).toBe(400);
    expect((await json("POST", `/api/games/${gameId}/answers`, { choiceIndex: "0" }, token)).status).toBe(400);
  });

  it("counts answers for the Presenter Screen without saying who answered what", async () => {
    const { gameId, host } = await setup(1);
    const [a, b] = [await join(gameId), await join(gameId)];
    await toPhase(gameId, host, ["question"]);
    await answer(gameId, a, 0);
    expect((await state(gameId)).answeredCount).toBe(1);
    expect(await me(gameId, b)).toMatchObject({ answer: null });
    expect(await me(gameId, a)).toMatchObject({ answer: { choiceIndex: 0 } });
  });
});

describe("Leaderboard", () => {
  it("adds points at the reveal, ranks Players and gives ties the same rank", async () => {
    const { gameId, host } = await setup(2);
    const [fast, tied, wrong] = [await join(gameId), await join(gameId), await join(gameId)];
    await toPhase(gameId, host, ["question"]);
    await answer(gameId, fast, 0);
    clock += 10_000;
    await answer(gameId, tied, 0);
    await answer(gameId, wrong, 2);
    await toPhase(gameId, host, ["closed"]);
    expect((await me(gameId, fast)).score).toBe(0); // not before the reveal
    await toPhase(gameId, host, ["revealed"]);
    expect((await me(gameId, fast)).result).toEqual({ correct: true, points: 1000, rank: 1 });
    expect((await me(gameId, tied)).result).toEqual({ correct: true, points: 750, rank: 2 });
    expect((await me(gameId, wrong)).result).toEqual({ correct: false, points: 0, rank: 3 });
    expect((await state(gameId)).leaderboard).toBeNull();
    await toPhase(gameId, host, ["leaderboard"]);
    const board = (await state(gameId)).leaderboard!;
    expect(board.map((r) => [r.rank, r.score])).toEqual([[1, 1000], [2, 750], [3, 0]]);

    // Second Question: the wrong Player catches up to the first Player, so they tie for rank 2.
    clock += 1000;
    await toPhase(gameId, host, ["question"]);
    await answer(gameId, tied, 0);
    await answer(gameId, wrong, 0);
    await toPhase(gameId, host, ["closed", "revealed"]);
    expect((await me(gameId, tied)).score).toBe(1750);
    expect((await me(gameId, fast)).result).toEqual({ correct: false, points: 0, rank: 2 });
    expect((await me(gameId, wrong)).result).toMatchObject({ points: 1000, rank: 2 });
  });

  it("ranks equal scores equally", async () => {
    const { gameId, host } = await setup(1);
    const [a, b, c] = [await join(gameId), await join(gameId), await join(gameId)];
    await toPhase(gameId, host, ["question"]);
    await answer(gameId, a, 0);
    await answer(gameId, b, 0);
    await toPhase(gameId, host, ["closed", "revealed", "leaderboard"]);
    expect((await state(gameId)).leaderboard!.map((r) => r.rank)).toEqual([1, 1, 3]);
    expect((await me(gameId, c)).result.rank).toBe(3);
  });
});

describe("state stream", () => {
  it("pushes the new phase to everyone watching the Game", async () => {
    const { gameId, host } = await setup(1);
    const res = await app.request(`/api/games/${gameId}/stream`);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let received = "";
    const until = async (needle: string) => {
      while (!received.includes(needle)) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`stream ended before ${needle}; got: ${received}`);
        received += decoder.decode(value);
      }
    };
    await until('"phase":"lobby"');
    await advance(gameId, host);
    await until('"phase":"question"');
    await reader.cancel();
  });
});

describe("crash recovery", () => {
  /** Runs `scenario` on a database file, replacing the app (a fresh process on the same file) when `restart` is called. */
  async function withRestarts(scenario: (restart: () => void) => Promise<void>) {
    const dir = mkdtempSync(pathJoin(tmpdir(), "play-"));
    let open: DatabaseSync | undefined;
    const start = () => {
      open?.close();
      open = openDatabase(pathJoin(dir, "quiz.db"));
      app = createApp({ db: open, hub: new TickHub(open), baseUrl: "http://party.test", now: () => clock });
    };
    try {
      start();
      await scenario(start);
    } finally {
      open?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("resumes mid-Question with the answers given so far, and accepts the missing ones", async () => {
    await withRestarts(async (restart) => {
      const { gameId, host } = await setup(2);
      const [a, b] = [await join(gameId), await join(gameId)];
      await toPhase(gameId, host, ["question"]);
      await answer(gameId, a, 0);
      const before = await state(gameId);
      const mineBefore = await me(gameId, a);

      restart();

      const after = { ...(await state(gameId)) };
      expect(after).toMatchObject({ ...before, serverNow: clock });
      expect(await me(gameId, a)).toEqual(mineBefore);
      expect((await answer(gameId, a, 1)).status).toBe(409);
      expect((await answer(gameId, b, 0)).status).toBe(201);
      await toPhase(gameId, host, ["closed", "revealed"]);
      expect((await me(gameId, a)).score).toBe(1000);
    });
  });

  it("resumes mid-Leaderboard with identical Scores, and carries on to the next Question", async () => {
    await withRestarts(async (restart) => {
      const { gameId, host } = await setup(2);
      const [a, b] = [await join(gameId), await join(gameId)];
      await toPhase(gameId, host, ["question"]);
      clock += 5000;
      await answer(gameId, a, 0);
      await answer(gameId, b, 1);
      await toPhase(gameId, host, ["closed", "revealed", "leaderboard"]);
      const before = await state(gameId);
      const mineBefore = await me(gameId, a);

      restart();

      expect(await state(gameId)).toEqual(before);
      expect(await me(gameId, a)).toEqual(mineBefore);
      await toPhase(gameId, host, ["question"]);
      expect((await state(gameId)).position).toBe(2);
    });
  });
});
