import { type Context, Hono } from "hono";
import QRCode from "qrcode";
import { requestLanguage } from "./language.ts";
import { type Messages, messages } from "./messages.ts";
import type { GameHub } from "./game-hub.ts";
import type { Games } from "./games.ts";
import type { AdvanceOptions, Phase, Play } from "./play.ts";
import type { Players } from "./players.ts";
import type { Quizzes } from "./quizzes.ts";
import { streamLatest } from "./sse.ts";

/** Players one Game can hold. Far above any party; it only stops a script from growing the database without end. */
const MAX_PLAYERS_PER_GAME = 2000;

export function gameRoutes(games: Games, players: Players, hub: GameHub, quizzes: Quizzes, play: Play): Hono {
  const routes = new Hono();
  /** A Game's messages are in the Game's Language; for an unknown Game, in the browser's. */
  const gameMessages = (c: Context, gameId?: string): Messages => {
    const game = games.find(gameId ?? c.req.param("gameId") ?? "");
    return messages(game?.language ?? requestLanguage(c.req.raw.headers));
  };

  routes.get("/:gameId", (c) => {
    const game = games.find(c.req.param("gameId"));
    return game ? c.json(game) : c.json({ error: gameMessages(c).gameNotFound }, 404);
  });

  /** The Presenter Screen's entry point: like the public Game info, but only for a Host token of the Game's Quiz. */
  routes.get("/:gameId/presenter", (c) => {
    const game = games.find(c.req.param("gameId"));
    if (!game) return c.json({ error: gameMessages(c).gameNotFound }, 404);
    const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!token || !quizzes.tokenOpens(game.quizId, token)) return c.json({ error: gameMessages(c).hostPasswordRequired }, 401);
    return c.json(game);
  });

  /** Who is in the Game: Alias and icon only. Public, because the Presenter Screen shows it to the whole room. */
  const lobby = (gameId: string) => {
    const game = games.find(gameId);
    return (
      game && {
        status: game.status,
        players: players.list(game.id).map(({ alias, icon, isTeam }) => ({ alias, icon, isTeam })),
      }
    );
  };

  /** Everything the screens show: the lobby plus the current Question phase. Public, like the lobby. */
  const live = (gameId: string) => {
    const state = lobby(gameId);
    return state && { ...state, play: play.state(gameId) };
  };

  routes.get("/:gameId/state", (c) => {
    const gameId = c.req.param("gameId");
    return games.find(gameId) ? c.json(play.state(gameId)) : c.json({ error: gameMessages(c).gameNotFound }, 404);
  });

  /** The Host steps the Game by hand: show Question, close answers, reveal, Leaderboard, next. */
  routes.post("/:gameId/advance", async (c) => {
    const game = games.find(c.req.param("gameId"));
    if (!game) return c.json({ error: gameMessages(c).gameNotFound }, 404);
    const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!token || !quizzes.tokenOpens(game.quizId, token)) return c.json({ error: gameMessages(c).hostPasswordRequired }, 401);
    // The phase the Host's screen showed: a repeated click or a second Presenter tab must not skip a phase.
    const body = (await c.req.json().catch(() => null)) as
      | { phase?: Phase; position?: number; to?: AdvanceOptions["to"]; correctIndex?: number }
      | null;
    const seen = body && typeof body.phase === "string" && typeof body.position === "number" ? { phase: body.phase, position: body.position } : undefined;
    const state = play.advance(game.id, seen, { to: body?.to, correctIndex: body?.correctIndex });
    if (state === "over") return c.json({ error: gameMessages(c).gameOver }, 409);
    if (state === "invalid") return c.json({ error: gameMessages(c).gameCannotDoThat }, 400);
    if (state === "stale") return c.json({ error: gameMessages(c).gameMovedOn }, 409);
    hub.publish(game.id);
    return c.json(state);
  });

  routes.post("/:gameId/answers", async (c) => {
    const game = games.find(c.req.param("gameId"));
    if (!game) return c.json({ error: gameMessages(c).gameNotFound }, 404);
    const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    const playerId = token ? players.idByToken(game.id, token) : undefined;
    if (playerId === undefined) return c.json({ error: gameMessages(c).unknownPlayer }, 401);
    const body = (await c.req.json().catch(() => null)) as { choiceIndex?: unknown } | null;
    const outcome = play.answer(game.id, playerId, body?.choiceIndex as number);
    if (outcome === "invalid-choice") return c.json({ error: gameMessages(c).notAnOption }, 400);
    if (outcome === "not-open") return c.json({ error: gameMessages(c).answersClosed }, 409);
    if (outcome === "already-answered") return c.json({ error: gameMessages(c).alreadyAnswered }, 409);
    hub.publish(game.id);
    return c.json({ accepted: true }, 201);
  });

  routes.get("/:gameId/lobby", (c) => {
    const state = lobby(c.req.param("gameId"));
    return state ? c.json(state) : c.json({ error: gameMessages(c).gameNotFound }, 404);
  });

  routes.get("/:gameId/stream", (c) => {
    const gameId = c.req.param("gameId");
    if (!games.find(gameId)) return c.json({ error: gameMessages(c).gameNotFound }, 404);
    return streamLatest(c, {
      event: "lobby",
      current: () => live(gameId),
      subscribe: (notify) => hub.subscribe(gameId, notify),
    });
  });

  routes.get("/:gameId/qr.svg", async (c) => {
    const game = games.find(c.req.param("gameId"));
    if (!game) return c.json({ error: gameMessages(c).gameNotFound }, 404);
    const svg = await QRCode.toString(game.joinUrl, { type: "svg", margin: 2, errorCorrectionLevel: "M" });
    return c.body(svg, 200, { "content-type": "image/svg+xml", "cache-control": "no-cache" });
  });

  routes.post("/:gameId/players", async (c) => {
    const game = games.find(c.req.param("gameId"));
    if (!game) return c.json({ error: gameMessages(c).gameNotFound }, 404);
    if (game.status === "finished") return c.json({ error: gameMessages(c).gameOver }, 409);
    if (players.count(game.id) >= MAX_PLAYERS_PER_GAME) return c.json({ error: gameMessages(c).gameFull }, 409);
    const body = await c.req.json().catch(() => null);
    const isTeam = !!body && typeof body === "object" && (body as { isTeam?: unknown }).isTeam === true;
    const joined = players.join(game.id, isTeam);
    hub.publish(game.id);
    return c.json(joined, 201);
  });

  routes.get("/:gameId/players/me", (c) => {
    const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    const player = token ? players.byToken(c.req.param("gameId"), token) : undefined;
    if (!player) return c.json({ error: gameMessages(c).unknownPlayer }, 401);
    const gameId = c.req.param("gameId");
    return c.json({ ...player, ...play.forPlayer(gameId, players.idByToken(gameId, token)!) });
  });

  return routes;
}
