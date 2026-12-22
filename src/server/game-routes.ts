import { type Context, Hono } from "hono";
import QRCode from "qrcode";
import { requestLanguage } from "./language.ts";
import { type Messages, messages } from "./messages.ts";
import type { GameHub } from "./game-hub.ts";
import type { Games } from "./games.ts";
import type { AdvanceOptions, Phase, Play, Seen } from "./play.ts";
import type { Players } from "./players.ts";
import type { Quizzes } from "./quizzes.ts";
import { AttemptLimiter } from "./attempt-limiter.ts";
import { streamLatest } from "./sse.ts";

/** Players one Game can hold. Far above any party; it only stops a script from growing the database without end. */
const MAX_PLAYERS_PER_GAME = 2000;

/** Wrong Join Codes allowed per client per minute; a 6-digit code is only brute-forceable without this. */
const MAX_FAILED_CODES = 10;
const CODE_WINDOW_MS = 60_000;

export interface GameRoutesOptions {
  /** The app sits behind a reverse proxy that sets X-Forwarded-For; only then is that header believed. */
  trustProxy?: boolean;
}

export function gameRoutes(
  games: Games,
  players: Players,
  hub: GameHub,
  quizzes: Quizzes,
  play: Play,
  { trustProxy = false }: GameRoutesOptions = {},
): Hono {
  const routes = new Hono();
  /** A Game's messages are in the Game's Language; for an unknown Game, in the browser's. */
  const gameMessages = (c: Context, gameId?: string): Messages => {
    const game = games.find(gameId ?? c.req.param("gameId") ?? "");
    return messages(game?.language ?? requestLanguage(c.req.raw.headers));
  };

  const codeAttempts = new AttemptLimiter(MAX_FAILED_CODES, CODE_WINDOW_MS);

  /**
   * Who is asking, for rate limiting: the socket address, or behind a trusted proxy the address that proxy appended
   * (the last X-Forwarded-For entry; earlier ones are whatever the client claimed).
   */
  const clientOf = (c: Context): string => {
    if (trustProxy) {
      const forwarded = c.req.header("x-forwarded-for")?.split(",").pop()?.trim();
      if (forwarded) return forwarded;
    }
    return (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress ?? "unknown";
  };

  /** Typed Join Code → Game id. No Game exists yet for the caller, so messages follow the browser's language. */
  routes.get("/by-code/:code", (c) => {
    const m = gameMessages(c);
    const client = clientOf(c);
    if (codeAttempts.blocked(client)) return c.json({ error: m.tooManyCodeAttempts }, 429);
    const found = games.resolveJoinCode(c.req.param("code").trim());
    if (!found) {
      codeAttempts.fail(client);
      return c.json({ error: m.noGameWithCode }, 404);
    }
    if (found.finished) return c.json({ error: m.gameOver }, 409);
    return c.json({ gameId: found.id });
  });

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
      | { phase?: Phase; position?: number; podiumRevealed?: number; to?: AdvanceOptions["to"]; correctIndex?: number }
      | null;
    const seen: Seen | undefined =
      body && typeof body.phase === "string" && typeof body.position === "number"
        ? { phase: body.phase, position: body.position, ...(typeof body.podiumRevealed === "number" ? { podiumRevealed: body.podiumRevealed } : {}) }
        : undefined;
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
