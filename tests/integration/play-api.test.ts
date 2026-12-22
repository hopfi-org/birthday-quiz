import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as pathJoin } from "node:path";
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

interface State {
  phase: string;
  position: number;
  questionCount: number;
  answeredCount: number;
  question: { text: string; options: string[]; timeLimitSeconds: number; correctIndex?: number } | null;
  leaderboard: { rank: number; previousRank: number | null; gained: number; alias: string; score: number }[] | null;
  adHoc: { slot: number; total: number } | null;
  adHocLeft: number;
}

/** A Quiz with `count` Questions (20 s limit, option 0 correct), a started Game, and the Host token. */
async function setup(count = 2, adHocCount = 0) {
  const quiz = (await (await json("POST", "/api/quizzes", { title: "Anna's 40th", password: "cake" })).json()) as {
    id: string;
    token: string;
  };
  for (let i = 1; i <= count; i++)
    await json("POST", `/api/quizzes/${quiz.id}/questions`, { text: `Question ${i}?`, options: ["a", "b", "c"], correctIndex: 0, timeLimitSeconds: 20 }, quiz.token);
  if (adHocCount) await json("PATCH", `/api/quizzes/${quiz.id}`, { adHocCount }, quiz.token);
  const game = (await (await json("POST", `/api/quizzes/${quiz.id}/games`, {}, quiz.token)).json()) as { id: string };
  return { gameId: game.id, host: quiz.token };
}

async function join(gameId: string) {
  return ((await (await json("POST", `/api/games/${gameId}/players`, {})).json()) as { token: string }).token;
}
const advance = (gameId: string, host: string, body: object = {}) => json("POST", `/api/games/${gameId}/advance`, body, host);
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

describe("Pictures in a Game", () => {
  const png = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: "#c82864" } }).png().toBuffer();

  /** A Quiz whose first Question has a landscape and a portrait Picture, and a started Game. */
  async function gameWithPictures() {
    const quiz = (await (await json("POST", "/api/quizzes", { title: "Anna's 40th", password: "cake" })).json()) as { id: string; token: string };
    const question = (await (
      await json("POST", `/api/quizzes/${quiz.id}/questions`, { text: "Where?", options: ["a", "b"], correctIndex: 0 }, quiz.token)
    ).json()) as { id: number };
    let pictures: { id: string; url: string; width: number; height: number; seed: number }[] = [];
    for (const [w, h] of [[600, 400], [300, 450]]) {
      const res = await app.request(`/api/quizzes/${quiz.id}/questions/${question.id}/pictures`, {
        method: "POST",
        headers: { "content-type": "image/png", authorization: `Bearer ${quiz.token}` },
        body: new Uint8Array(await png(w, h)),
      });
      pictures = ((await res.json()) as { pictures: typeof pictures }).pictures;
    }
    const game = (await (await json("POST", `/api/quizzes/${quiz.id}/games`, {}, quiz.token)).json()) as { id: string };
    return { quiz, question, pictures, gameId: game.id };
  }

  it("shows the Game's own copies of the Pictures, with the Quiz's sizes and seeds, from question to revealed", async () => {
    const { quiz, pictures, gameId } = await gameWithPictures();
    for (const phase of ["question", "closed", "revealed"]) {
      const shown = ((await (await advance(gameId, quiz.token)).json()) as any).question.pictures as typeof pictures;
      expect(shown.map(({ width, height, seed }) => ({ width, height, seed })), phase).toEqual(
        pictures.map(({ width, height, seed }) => ({ width, height, seed })),
      );
      for (const [i, p] of shown.entries()) {
        expect(p.url).not.toBe(pictures[i].url);
        expect((await app.request(p.url)).status).toBe(200);
      }
    }
  });

  it("keeps showing a Picture the Host removes from the Quiz after the Game started", async () => {
    const { quiz, question, pictures, gameId } = await gameWithPictures();
    await json("DELETE", `/api/quizzes/${quiz.id}/questions/${question.id}/pictures/${pictures[0].id}`, undefined, quiz.token);
    const shown = ((await (await advance(gameId, quiz.token)).json()) as any).question.pictures as typeof pictures;
    expect(shown).toHaveLength(2);
    expect((await app.request(shown[0].url)).status).toBe(200);
  });

  it("shows no Pictures for an Ad Hoc Question", async () => {
    const { gameId, host } = await setup(1, 1);
    await toPhase(gameId, host, ["question", "closed", "revealed", "leaderboard"]);
    const adHoc = (await (await advance(gameId, host, { to: "adhoc" })).json()) as any;
    expect(adHoc.adHoc).not.toBeNull();
    expect(adHoc.question.pictures).toEqual([]);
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
    expect(await scoreAfter(1000, 1)).toEqual({ correct: false, points: 0, rank: 1, previousRank: null, correctIndex: 0, correctOption: "a" });
    const { gameId, host } = await setup(1);
    const token = await join(gameId);
    await toPhase(gameId, host, ["question", "closed", "revealed"]);
    expect((await me(gameId, token)).result).toEqual({ correct: false, points: 0, rank: 1, previousRank: null, correctIndex: 0, correctOption: "a" });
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
    expect((await me(gameId, fast)).result).toEqual({ correct: true, points: 1000, rank: 1, previousRank: null, correctIndex: 0, correctOption: "a" });
    expect((await me(gameId, tied)).result).toEqual({ correct: true, points: 750, rank: 2, previousRank: null, correctIndex: 0, correctOption: "a" });
    expect((await me(gameId, wrong)).result).toEqual({ correct: false, points: 0, rank: 3, previousRank: null, correctIndex: 0, correctOption: "a" });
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
    expect((await me(gameId, fast)).result).toEqual({ correct: false, points: 0, rank: 2, previousRank: 1, correctIndex: 0, correctOption: "a" });
    expect((await me(gameId, wrong)).result).toMatchObject({ points: 1000, rank: 2, previousRank: 3 });
    await toPhase(gameId, host, ["leaderboard"]);
    // Movement compares the shared ranks: 1, 2, 3 before, 1, 2, 2 now.
    expect((await state(gameId)).leaderboard!.map((r) => [r.score, r.previousRank, r.rank, r.gained])).toEqual([
      [1750, 2, 1, 1000],
      [1000, 1, 2, 0],
      [1000, 3, 2, 1000],
    ]);
  });

  it("on the first Leaderboard has no previous rank, and shows the points gained, 0 for a Player who did not answer", async () => {
    const { gameId, host } = await setup(2);
    const [a, b, silent] = [await join(gameId), await join(gameId), await join(gameId)];
    await toPhase(gameId, host, ["question"]);
    await answer(gameId, a, 0);
    await answer(gameId, b, 1);
    await toPhase(gameId, host, ["closed", "revealed", "leaderboard"]);
    expect((await state(gameId)).leaderboard!.map((r) => [r.rank, r.previousRank, r.gained, r.score])).toEqual([
      [1, null, 1000, 1000],
      [2, null, 0, 0],
      [2, null, 0, 0],
    ]);
    expect((await me(gameId, silent)).result).toMatchObject({ rank: 2, previousRank: null });
  });

  it("keeps the first Leaderboard's ★ on the final Leaderboard of a one-Question Game", async () => {
    const { gameId, host } = await setup(1);
    const [a] = [await join(gameId), await join(gameId)];
    await toPhase(gameId, host, ["question"]);
    await answer(gameId, a, 0);
    await toPhase(gameId, host, ["closed", "revealed", "leaderboard", "finished"]);
    expect((await state(gameId)).leaderboard!.map((r) => r.previousRank)).toEqual([null, null]);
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

describe("Ad Hoc mode", () => {
  const body = async (res: Response) => (await res.json()) as State;
  /** Question 1 played through to its Leaderboard; Player `a` answered right (1000), `b` wrong. */
  async function atFirstLeaderboard(adHocCount: number, questions = 2) {
    const { gameId, host } = await setup(questions, adHocCount);
    const [a, b] = [await join(gameId), await join(gameId)];
    await toPhase(gameId, host, ["question"]);
    await answer(gameId, a, 0);
    await answer(gameId, b, 1);
    await toPhase(gameId, host, ["closed", "revealed", "leaderboard"]);
    return { gameId, host, a, b };
  }
  const enter = (gameId: string, host: string) => advance(gameId, host, { to: "adhoc" });
  const back = (gameId: string, host: string) => advance(gameId, host, { to: "quiz" });
  const reveal = (gameId: string, host: string, correctIndex?: number) =>
    advance(gameId, host, correctIndex === undefined ? {} : { correctIndex });

  it("is entered from a Leaderboard, only while slots are left", async () => {
    const none = await atFirstLeaderboard(0);
    expect((await enter(none.gameId, none.host)).status).toBe(400);

    const { gameId, host } = await setup(2, 2);
    expect((await enter(gameId, host)).status).toBe(400); // still in the lobby
    await toPhase(gameId, host, ["question"]);
    expect((await enter(gameId, host)).status).toBe(400); // mid-Question

    const game = await atFirstLeaderboard(2);
    const state = await body(await enter(game.gameId, game.host));
    expect(state).toMatchObject({ phase: "question", position: 1, questionCount: 2, adHoc: { slot: 1, total: 2 }, adHocLeft: 1 });
    expect(state.question).toMatchObject({ text: "", options: ["True", "False"] });
    expect(state.question!.correctIndex).toBeUndefined();
  });

  it("takes votes, lets the Host mark the correct answer after voting closes, then scores by speed", async () => {
    const { gameId, host, a, b } = await atFirstLeaderboard(1);
    await enter(gameId, host);
    clock += 5000;
    expect((await answer(gameId, a, 0)).status).toBe(201);
    expect((await answer(gameId, b, 1)).status).toBe(201);
    expect((await answer(gameId, a, 1)).status).toBe(409);
    expect((await state(gameId)).answeredCount).toBe(2);
    expect((await state(gameId)).question!.correctIndex).toBeUndefined();

    await toPhase(gameId, host, ["closed"]);
    expect((await answer(gameId, b, 0)).status).toBe(409);
    expect((await me(gameId, a)).result).toBeUndefined();
    expect((await reveal(gameId, host)).status).toBe(400); // the correct answer is needed
    expect((await reveal(gameId, host, 2)).status).toBe(400);
    expect((await state(gameId)).phase).toBe("closed");

    const revealed = await body(await reveal(gameId, host, 0));
    expect(revealed).toMatchObject({ phase: "revealed", position: 1 });
    expect(revealed.question!.correctIndex).toBe(0);
    expect((await me(gameId, a)).result).toMatchObject({ correct: true, points: 917, rank: 1 }); // 1000 − 500·5/30, rounded: Ad Hoc voting has 30 s
    expect((await me(gameId, a)).score).toBe(1917);
    expect((await me(gameId, b)).result).toMatchObject({ correct: false, points: 0, rank: 2 });
    expect((await me(gameId, b)).score).toBe(0);

    await toPhase(gameId, host, ["leaderboard"]);
    expect((await state(gameId)).leaderboard!.map((r) => r.score)).toEqual([1917, 0]);
  });

  it("goes on to the next slot, and leaving early returns to the Leaderboard with the other slots still unused", async () => {
    const { gameId, host } = await atFirstLeaderboard(3);
    await enter(gameId, host);
    await toPhase(gameId, host, ["closed"]);
    await reveal(gameId, host, 1);
    await toPhase(gameId, host, ["leaderboard"]);
    expect((await state(gameId)).adHoc).toEqual({ slot: 1, total: 3 });

    const second = await body(await advance(gameId, host));
    expect(second).toMatchObject({ phase: "question", adHoc: { slot: 2, total: 3 }, adHocLeft: 1 });
    expect(second.answeredCount).toBe(0);
    await toPhase(gameId, host, ["closed"]);
    await reveal(gameId, host, 0);
    await toPhase(gameId, host, ["leaderboard"]);

    const left = await body(await back(gameId, host));
    expect(left).toMatchObject({ phase: "leaderboard", position: 1, adHoc: null, adHocLeft: 1 });
    expect(left.question!.text).toBe("Question 1?");
    expect(await body(await advance(gameId, host))).toMatchObject({ phase: "question", position: 2, adHoc: null });
  });

  it("can be entered again at a later Leaderboard, continuing with the next unused slot", async () => {
    const { gameId, host } = await atFirstLeaderboard(2);
    await enter(gameId, host);
    await toPhase(gameId, host, ["closed"]);
    await reveal(gameId, host, 0);
    await toPhase(gameId, host, ["leaderboard"]);
    await back(gameId, host);
    await toPhase(gameId, host, ["question", "closed", "revealed", "leaderboard"]);
    expect(await body(await enter(gameId, host))).toMatchObject({ phase: "question", position: 2, adHoc: { slot: 2, total: 2 }, adHocLeft: 0 });
    await toPhase(gameId, host, ["closed"]);
    await reveal(gameId, host, 0);
    await toPhase(gameId, host, ["leaderboard"]);
    expect((await enter(gameId, host)).status).toBe(400); // already in Ad Hoc mode, and no slot left
  });

  it("returns to the quiz by itself after the last slot, and the Game can finish after Ad Hoc mode", async () => {
    const { gameId, host, a } = await atFirstLeaderboard(1, 1);
    await enter(gameId, host);
    clock += 1000;
    await answer(gameId, a, 0);
    await toPhase(gameId, host, ["closed"]);
    await reveal(gameId, host, 0);
    await toPhase(gameId, host, ["leaderboard"]);
    expect(await body(await advance(gameId, host))).toMatchObject({ phase: "leaderboard", position: 1, adHoc: null, adHocLeft: 0 });
    const finished = await body(await advance(gameId, host));
    expect(finished.phase).toBe("finished");
    expect(finished.leaderboard![0].score).toBe(1000 + 983);
    expect(finished.questionCount).toBe(1);
  });

  it("shows the Movement and points of the Ad Hoc Question, also after going back to the Quiz and after finishing", async () => {
    const { gameId, host, a, b } = await atFirstLeaderboard(1, 1); // a 1000, b 0
    expect((await state(gameId)).leaderboard!.map((r) => r.previousRank)).toEqual([null, null]);
    await enter(gameId, host);
    await answer(gameId, b, 1); // right and fast: 1000, a tie with a
    await answer(gameId, a, 0);
    await toPhase(gameId, host, ["closed"]);
    await reveal(gameId, host, 1);
    expect((await me(gameId, b)).result).toMatchObject({ points: 1000, rank: 1, previousRank: 2 });
    await toPhase(gameId, host, ["leaderboard"]);
    const board = (await state(gameId)).leaderboard!.map((r) => [r.score, r.previousRank, r.rank, r.gained]);
    expect(board).toEqual([
      [1000, 1, 1, 0],
      [1000, 2, 1, 1000],
    ]);
    // After the last slot the Game goes back to the Quiz on its own: the same Leaderboard, not the one of Question 1.
    await advance(gameId, host);
    expect((await state(gameId)).leaderboard!.map((r) => [r.score, r.previousRank, r.rank, r.gained])).toEqual(board);
    // The phones still show the result of the Ad Hoc Question, not a mix of it and Question 1.
    expect((await me(gameId, a)).result).toEqual({ correct: false, points: 0, rank: 1, previousRank: 1, correctIndex: 1, correctOption: "False" });
    expect((await me(gameId, b)).result).toEqual({ correct: true, points: 1000, rank: 1, previousRank: 2, correctIndex: 1, correctOption: "False" });
    await advance(gameId, host);
    expect((await state(gameId)).phase).toBe("finished");
    expect((await state(gameId)).leaderboard!.map((r) => [r.score, r.previousRank, r.rank, r.gained])).toEqual(board);
  });

  it("does not count Ad Hoc slots as Questions of the Game", async () => {
    const { gameId, host } = await atFirstLeaderboard(2);
    await enter(gameId, host);
    expect((await state(gameId)).questionCount).toBe(2);
    expect(((await (await json("GET", `/api/games/${gameId}`)).json()) as { questionCount: number }).questionCount).toBe(2);
  });

  it("resumes in Ad Hoc mode after a restart", async () => {
    const dir = mkdtempSync(pathJoin(tmpdir(), "adhoc-"));
    let open: DatabaseSync | undefined;
    const start = () => {
      open?.close();
      open = openDatabase(pathJoin(dir, "quiz.db"));
      app = createApp({ db: open, hub: new TickHub(open), baseUrl: "http://party.test", now: () => clock });
    };
    try {
      start();
      const { gameId, host, a } = await atFirstLeaderboard(2);
      await enter(gameId, host);
      await answer(gameId, a, 0);
      await toPhase(gameId, host, ["closed"]);
      const before = await state(gameId);
      start();
      expect(await state(gameId)).toMatchObject({ ...before, serverNow: clock });
      expect(await body(await reveal(gameId, host, 0))).toMatchObject({ phase: "revealed", adHoc: { slot: 1, total: 2 } });
    } finally {
      open?.close();
      rmSync(dir, { recursive: true, force: true });
    }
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

describe("finishing a Game", () => {
  /** A one-Question Game where `a` and `b` both answer right at the same instant and `c` answers wrong. */
  async function finishedWithTie() {
    const { gameId, host } = await setup(1);
    const [a, b, c] = [await join(gameId), await join(gameId), await join(gameId)];
    await toPhase(gameId, host, ["question"]);
    await answer(gameId, a, 0);
    await answer(gameId, b, 0);
    await answer(gameId, c, 1);
    await toPhase(gameId, host, ["closed", "revealed", "leaderboard", "finished"]);
    return { gameId, host, a, b, c };
  }

  it("shows tied top Scores as co-winners on the final Leaderboard", async () => {
    const { gameId } = await finishedWithTie();
    const final = (await state(gameId)).leaderboard!;
    expect(final.map((r) => r.rank)).toEqual([1, 1, 3]);
    expect(final.filter((r) => r.rank === 1).map((r) => r.score)).toEqual([1000, 1000]);
  });

  it("is read-only once the Podium is revealed: answers, steps and new Players are refused and nothing changes", async () => {
    const { gameId, host, a, c } = await finishedWithTie();
    // The only step left on a finished Game: revealing its Podium (here one shared 1st place).
    expect((await advance(gameId, host)).status).toBe(200);
    const before = await state(gameId);
    expect((await answer(gameId, a, 0)).status).toBe(409);
    expect((await answer(gameId, c, 0)).status).toBe(409);
    expect((await advance(gameId, host)).status).toBe(409);
    expect((await advance(gameId, host, { to: "adhoc" })).status).toBe(409);
    expect((await json("POST", `/api/games/${gameId}/players`, {})).status).toBe(409);
    expect(await state(gameId)).toEqual({ ...before, serverNow: expect.any(Number) });
    expect((await me(gameId, c)).score).toBe(0);
  });

  it("starts a fresh copy when the same Quiz is started again", async () => {
    const { gameId, host } = await finishedWithTie();
    const quizId = ((await (await json("GET", `/api/games/${gameId}`)).json()) as { quizId: string }).quizId;
    const again = (await (await json("POST", `/api/quizzes/${quizId}/games`, {}, host)).json()) as { id: string };
    expect(again.id).not.toBe(gameId);
    expect(await state(again.id)).toMatchObject({ phase: "lobby", position: 0, leaderboard: null });
    expect((await state(gameId)).phase).toBe("finished");
  });
});
