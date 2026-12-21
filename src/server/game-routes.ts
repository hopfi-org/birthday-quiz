import { Hono } from "hono";
import QRCode from "qrcode";
import type { GameHub } from "./game-hub.ts";
import type { Games } from "./games.ts";
import type { Players } from "./players.ts";
import type { Quizzes } from "./quizzes.ts";
import { streamLatest } from "./sse.ts";

/** Players one Game can hold. Far above any party; it only stops a script from growing the database without end. */
const MAX_PLAYERS_PER_GAME = 2000;

export function gameRoutes(games: Games, players: Players, hub: GameHub, quizzes: Quizzes): Hono {
  const routes = new Hono();

  routes.get("/:gameId", (c) => {
    const game = games.find(c.req.param("gameId"));
    return game ? c.json(game) : c.json({ error: "Game not found" }, 404);
  });

  /** The Presenter Screen's entry point: like the public Game info, but only for a Host token of the Game's Quiz. */
  routes.get("/:gameId/presenter", (c) => {
    const game = games.find(c.req.param("gameId"));
    if (!game) return c.json({ error: "Game not found" }, 404);
    const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!token || !quizzes.tokenOpens(game.quizId, token)) return c.json({ error: "Host password required" }, 401);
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

  routes.get("/:gameId/lobby", (c) => {
    const state = lobby(c.req.param("gameId"));
    return state ? c.json(state) : c.json({ error: "Game not found" }, 404);
  });

  routes.get("/:gameId/stream", (c) => {
    const gameId = c.req.param("gameId");
    if (!games.find(gameId)) return c.json({ error: "Game not found" }, 404);
    return streamLatest(c, {
      event: "lobby",
      current: () => lobby(gameId),
      subscribe: (notify) => hub.subscribe(gameId, notify),
    });
  });

  routes.get("/:gameId/qr.svg", async (c) => {
    const game = games.find(c.req.param("gameId"));
    if (!game) return c.json({ error: "Game not found" }, 404);
    const svg = await QRCode.toString(game.joinUrl, { type: "svg", margin: 2, errorCorrectionLevel: "M" });
    return c.body(svg, 200, { "content-type": "image/svg+xml", "cache-control": "no-cache" });
  });

  routes.post("/:gameId/players", async (c) => {
    const game = games.find(c.req.param("gameId"));
    if (!game) return c.json({ error: "Game not found" }, 404);
    if (game.status === "finished") return c.json({ error: "This Game is already over" }, 409);
    if (players.count(game.id) >= MAX_PLAYERS_PER_GAME) return c.json({ error: "This Game is full" }, 409);
    const body = await c.req.json().catch(() => null);
    const isTeam = !!body && typeof body === "object" && (body as { isTeam?: unknown }).isTeam === true;
    const joined = players.join(game.id, isTeam);
    hub.publish(game.id);
    return c.json(joined, 201);
  });

  routes.get("/:gameId/players/me", (c) => {
    const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    const player = token ? players.byToken(c.req.param("gameId"), token) : undefined;
    return player ? c.json(player) : c.json({ error: "Unknown Player" }, 401);
  });

  return routes;
}
