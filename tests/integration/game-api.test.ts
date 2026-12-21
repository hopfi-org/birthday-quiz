import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.ts";
import { openDatabase } from "../../src/server/db.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

let app: ReturnType<typeof createApp>;
let db: DatabaseSync;

beforeEach(() => {
  db = openDatabase(":memory:");
  app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test" });
});

const json = (method: string, path: string, body?: unknown, token?: string) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function createQuiz(withQuestions = 2) {
  const created = (await (await json("POST", "/api/quizzes", { title: "Anna's 40th", password: "cake" })).json()) as {
    id: string;
    token: string;
  };
  for (let i = 1; i <= withQuestions; i++)
    await json("POST", `/api/quizzes/${created.id}/questions`, { text: `Question ${i}?`, options: ["a", "b"], correctIndex: 0 }, created.token);
  return created;
}

async function startGame(quizId: string, token: string) {
  const res = await json("POST", `/api/quizzes/${quizId}/games`, {}, token);
  return { res, game: (await res.json()) as { id: string; joinUrl: string } };
}

interface Joined {
  token: string;
  player: { alias: string; icon: string; isTeam: boolean; score: number };
}
async function join(gameId: string, body: object = {}) {
  const res = await json("POST", `/api/games/${gameId}/players`, body);
  return { res, joined: (await res.json()) as Joined };
}

describe("starting a Game", () => {
  it("creates a Game from the Quiz and returns the join URL for the QR code", async () => {
    const quiz = await createQuiz();
    const { res, game } = await startGame(quiz.id, quiz.token);
    expect(res.status).toBe(201);
    expect(game.joinUrl).toBe(`http://party.test/play/${game.id}`);

    const info = await (await json("GET", `/api/games/${game.id}`)).json();
    expect(info).toEqual({
      id: game.id,
      title: "Anna's 40th",
      status: "lobby",
      quizId: quiz.id,
      language: "en",
      joinUrl: game.joinUrl,
      shortUrl: "http://party.test/play",
      joinCode: expect.stringMatching(/^\d{6}$/),
      questionCount: 2,
    });
  });

  it("needs the Host password of that Quiz", async () => {
    const quiz = await createQuiz();
    const other = await createQuiz();
    expect((await json("POST", `/api/quizzes/${quiz.id}/games`, {})).status).toBe(401);
    expect((await json("POST", `/api/quizzes/${quiz.id}/games`, {}, other.token)).status).toBe(401);
  });

  it("refuses a Quiz without Questions", async () => {
    const quiz = await createQuiz(0);
    expect((await startGame(quiz.id, quiz.token)).res.status).toBe(400);
  });

  it("is a copy: editing the Quiz afterwards does not change the Game", async () => {
    const quiz = await createQuiz(2);
    const { game } = await startGame(quiz.id, quiz.token);
    const { questions } = (await (await json("GET", `/api/quizzes/${quiz.id}`, undefined, quiz.token)).json()) as {
      questions: { id: number }[];
    };
    await json("DELETE", `/api/quizzes/${quiz.id}/questions/${questions[0].id}`, undefined, quiz.token);
    await json("POST", `/api/quizzes/${quiz.id}/questions`, { text: "New?", options: ["a", "b"], correctIndex: 1 }, quiz.token);
    await json("POST", `/api/quizzes/${quiz.id}/questions`, { text: "Newer?", options: ["a", "b"], correctIndex: 1 }, quiz.token);
    await json("PATCH", `/api/quizzes/${quiz.id}`, { title: "Renamed" }, quiz.token);

    const info = (await (await json("GET", `/api/games/${game.id}`)).json()) as { questionCount: number; title: string };
    expect(info.questionCount).toBe(2);
    expect(info.title).toBe("Anna's 40th");
  });

  it("answers 404 for an unknown Game", async () => {
    expect((await json("GET", "/api/games/nope")).status).toBe(404);
  });
});

async function newGame() {
  const quiz = await createQuiz();
  const { game } = await startGame(quiz.id, quiz.token);
  return { quiz, gameId: game.id };
}

const me = (gameId: string, token?: string) =>
  json("GET", `/api/games/${gameId}/players/me`, undefined, token);

describe("joining a Game", () => {
  it("gives a Player an Alias (name and icon), no typed name needed, and 0 points", async () => {
    const { gameId } = await newGame();
    const { res, joined } = await join(gameId);
    expect(res.status).toBe(201);
    expect(joined.token).toMatch(/^[0-9a-f]{64}$/);
    expect(joined.player).toMatchObject({ isTeam: false, score: 0 });
    expect(joined.player.alias.length).toBeGreaterThan(0);
    expect(joined.player.icon.length).toBeGreaterThan(0);
  });

  it("lets a Player join as a Team, which is still a single Player", async () => {
    const { gameId } = await newGame();
    const { joined } = await join(gameId, { isTeam: true });
    expect(joined.player.isTeam).toBe(true);
    const lobby = (await (await json("GET", `/api/games/${gameId}/lobby`)).json()) as { players: unknown[] };
    expect(lobby.players).toHaveLength(1);
  });

  it("shows joined Players by Alias and icon in the lobby, without their tokens", async () => {
    const { gameId } = await newGame();
    const a = (await join(gameId)).joined;
    const b = (await join(gameId, { isTeam: true })).joined;
    const lobby = await (await json("GET", `/api/games/${gameId}/lobby`)).json();
    expect(lobby).toEqual({
      status: "lobby",
      players: [
        { alias: a.player.alias, icon: a.player.icon, isTeam: false },
        { alias: b.player.alias, icon: b.player.icon, isTeam: true },
      ],
    });
  });

  it("a reconnecting token gets the same Alias back", async () => {
    const { gameId } = await newGame();
    const { joined } = await join(gameId);
    const again = await me(gameId, joined.token);
    expect(again.status).toBe(200);
    expect(((await again.json()) as Joined["player"])).toMatchObject(joined.player);
  });

  it("does not accept an unknown token, or a token from another Game", async () => {
    const first = await newGame();
    const second = await newGame();
    const { joined } = await join(first.gameId);
    expect((await me(first.gameId)).status).toBe(401);
    expect((await me(first.gameId, "0".repeat(64))).status).toBe(401);
    expect((await me(second.gameId, joined.token)).status).toBe(401);
  });

  it("answers 404 when joining an unknown Game", async () => {
    expect((await json("POST", "/api/games/nope/players", {})).status).toBe(404);
  });

  it("lets late joiners in mid-Game with 0 points, but not once the Game is finished", async () => {
    const { gameId } = await newGame();
    db.prepare("UPDATE games SET status = 'running' WHERE id = ?").run(gameId);
    const late = await join(gameId);
    expect(late.res.status).toBe(201);
    expect(late.joined.player.score).toBe(0);

    db.prepare("UPDATE games SET status = 'finished' WHERE id = ?").run(gameId);
    expect((await join(gameId)).res.status).toBe(409);
    // A Player who already joined can still look at the finished Game.
    expect((await me(gameId, late.joined.token)).status).toBe(200);
  });
});

describe("Aliases", () => {
  const authorAliases = (quizId: string, aliases: [string, string][]) =>
    aliases.forEach(([name, icon], i) =>
      db.prepare("INSERT INTO quiz_aliases (quiz_id, position, name, icon) VALUES (?, ?, ?, ?)").run(quizId, i + 1, name, icon),
    );

  it("are drawn from the Host-authored list first, then from the built-in pool, and stay unique", async () => {
    const quiz = await createQuiz();
    authorAliases(quiz.id, [["Aunt Berta", "👵"], ["Captain Cake", "🎂"], ["Disco Dave", "🪩"]]);
    const { game } = await startGame(quiz.id, quiz.token);

    const players: Joined["player"][] = [];
    for (let i = 0; i < 10; i++) {
      const { res, joined } = await join(game.id);
      expect(res.status, `join #${i + 1}`).toBe(201);
      players.push(joined.player);
    }
    expect(players.slice(0, 3).map((p) => p.alias).sort()).toEqual(["Aunt Berta", "Captain Cake", "Disco Dave"]);
    expect(players.slice(0, 3).map((p) => p.icon).sort()).toEqual(["🎂", "👵", "🪩"]);
    expect(new Set(players.map((p) => p.alias)).size).toBe(10);
  });

  it("assigns the authored Aliases in random order", async () => {
    const orders = new Set<string>();
    for (let run = 0; run < 12; run++) {
      const quiz = await createQuiz();
      authorAliases(quiz.id, [["A", "1"], ["B", "2"], ["C", "3"], ["D", "4"]]);
      const { game } = await startGame(quiz.id, quiz.token);
      const names: string[] = [];
      for (let i = 0; i < 4; i++) names.push((await join(game.id)).joined.player.alias);
      orders.add(names.join(""));
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it("never refuse a join, even when the built-in pool is used up", async () => {
    const { gameId } = await newGame();
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const { res, joined } = await join(gameId);
      expect(res.status, `join #${i + 1}`).toBe(201);
      seen.add(joined.player.alias);
    }
    expect(seen.size).toBe(1000);
  });

  it("are unique per Game, so another Game may reuse an Alias", async () => {
    const quiz = await createQuiz();
    authorAliases(quiz.id, [["Only One", "🥇"]]);
    const first = (await startGame(quiz.id, quiz.token)).game;
    const second = (await startGame(quiz.id, quiz.token)).game;
    expect((await join(first.id)).joined.player.alias).toBe("Only One");
    expect((await join(second.id)).joined.player.alias).toBe("Only One");
  });
});

describe("lobby stream", () => {
  /** Reads an SSE response incrementally, in process. */
  function reader(res: Response) {
    const body = res.body!.getReader();
    const decoder = new TextDecoder();
    let received = "";
    return {
      async until(needle: string) {
        while (!received.includes(needle)) {
          const { value, done } = await body.read();
          if (done) throw new Error(`stream ended before ${needle}; got: ${received}`);
          received += decoder.decode(value);
        }
        return received;
      },
      close: () => body.cancel(),
    };
  }

  it("sends the current lobby, then pushes every new Player", async () => {
    const { gameId } = await newGame();
    const first = (await join(gameId)).joined.player;

    const res = await app.request(`/api/games/${gameId}/stream`);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const stream = reader(res);
    const initial = await stream.until("event: lobby");
    expect(initial).toContain(first.alias);

    const second = (await join(gameId, { isTeam: true })).joined.player;
    const pushed = await stream.until(second.alias);
    expect(pushed).toContain('"isTeam":true');
    await stream.close();
  });

  it("only tells a Game's own lobby", async () => {
    const a = await newGame();
    const b = await newGame();
    const stream = reader(await app.request(`/api/games/${a.gameId}/stream`));
    await stream.until("event: lobby");
    const other = (await join(b.gameId)).joined.player;
    const mine = (await join(a.gameId)).joined.player;
    const seen = await stream.until(mine.alias);
    expect(seen).not.toContain(other.alias);
    await stream.close();
  });

  it("answers 404 for an unknown Game", async () => {
    expect((await app.request("/api/games/nope/stream")).status).toBe(404);
  });
});

describe("QR code", () => {
  it("is an SVG for the Game's join URL, different for every Game", async () => {
    const a = await newGame();
    const b = await newGame();
    const qr = (id: string) => app.request(`/api/games/${id}/qr.svg`);
    const res = await qr(a.gameId);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    const svg = await res.text();
    expect(svg).toContain("<svg");
    expect(await (await qr(a.gameId)).text()).toBe(svg);
    expect(await (await qr(b.gameId)).text()).not.toBe(svg);
  });

  it("answers 404 for an unknown Game", async () => {
    expect((await app.request("/api/games/nope/qr.svg")).status).toBe(404);
  });
});

describe("Presenter Screen access", () => {
  const presenter = (gameId: string, token?: string) =>
    json("GET", `/api/games/${gameId}/presenter`, undefined, token);

  it("is opened with a Host token for the Game's Quiz, and a stale token is rejected", async () => {
    const quiz = await createQuiz();
    const other = await createQuiz();
    const { game } = await startGame(quiz.id, quiz.token);
    expect((await presenter(game.id)).status).toBe(401);
    expect((await presenter(game.id, "stale")).status).toBe(401);
    expect((await presenter(game.id, other.token)).status).toBe(401);
    const ok = await presenter(game.id, quiz.token);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ id: game.id, title: "Anna's 40th", quizId: quiz.id });
  });

  it("answers 404 for an unknown Game", async () => {
    expect((await presenter("nope", "any")).status).toBe(404);
  });
});

describe("limits and edge cases", () => {
  it("stops a runaway number of joins in one Game", async () => {
    const { gameId } = await newGame();
    const insert = db.prepare(
      "INSERT INTO players (game_id, token_hash, alias_name, alias_icon, joined_at) VALUES (?, ?, ?, '🎈', '')",
    );
    for (let i = 0; i < 2000; i++) insert.run(gameId, `hash${i}`, `Seed ${i}`);
    expect((await join(gameId)).res.status).toBe(409);
  });

  it("copes with the same Alias authored twice", async () => {
    const quiz = await createQuiz();
    for (const position of [1, 2])
      db.prepare("INSERT INTO quiz_aliases (quiz_id, position, name, icon) VALUES (?, ?, 'Aunt Berta', '👵')").run(quiz.id, position);
    const { game } = await startGame(quiz.id, quiz.token);
    const names: string[] = [];
    for (let i = 0; i < 4; i++) {
      const { res, joined } = await join(game.id);
      expect(res.status).toBe(201);
      names.push(joined.player.alias);
    }
    expect(new Set(names).size).toBe(4);
  });
});
