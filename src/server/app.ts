import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { latestTick } from "./db.ts";
import { GameHub } from "./game-hub.ts";
import { gameRoutes } from "./game-routes.ts";
import { Games } from "./games.ts";
import { Play } from "./play.ts";
import { Players } from "./players.ts";
import { quizRoutes } from "./quiz-routes.ts";
import { Questions } from "./questions.ts";
import { Quizzes } from "./quizzes.ts";
import { streamLatest } from "./sse.ts";
import type { TickHub } from "./tick-hub.ts";

export interface AppOptions {
  db: DatabaseSync;
  hub: TickHub;
  baseUrl: string;
  /** Clock in epoch ms; tests replace it to control answer timing. */
  now?: () => number;
  /** Directory with the built front end; omitted in tests. */
  clientDir?: string;
  /** How long a Host token may sit idle before it stops working, in ms (default 2 hours). */
  hostTokenTimeoutMs?: number;
  /** Believe X-Forwarded-For when telling clients apart (only behind a reverse proxy). */
  trustProxy?: boolean;
}

const PURGE_INTERVAL_MS = 10 * 60_000;

const VIEW_PATHS = ["/host", "/present", "/play"];

export function createApp({ db, hub, baseUrl, clientDir, now, hostTokenTimeoutMs, trustProxy }: AppOptions): Hono {
  const app = new Hono();

  app.get("/api/health", (c) => {
    db.prepare("SELECT 1").get();
    return c.json({ status: "ok" });
  });

  const questions = new Questions(db);
  const games = new Games(db, baseUrl);
  const quizzes = new Quizzes(db, { now, timeoutMs: hostTokenTimeoutMs });
  setInterval(() => quizzes.purgeExpired(), PURGE_INTERVAL_MS).unref();
  app.route("/api/quizzes", quizRoutes(quizzes, questions, games));
  app.route("/api/games", gameRoutes(games, new Players(db), new GameHub(), quizzes, new Play(db, now), { trustProxy }));

  // Image ids are unguessable and change on every upload, so the URL can be public and cached forever.
  app.get("/api/images/:imageId", (c) => {
    const image = questions.image(c.req.param("imageId"));
    if (!image) return c.json({ error: "Not found" }, 404);
    return c.body(image.data as Uint8Array<ArrayBuffer>, 200, {
      "content-type": image.type,
      "cache-control": "public, max-age=31536000, immutable",
    });
  });

  app.get("/api/config", (c) => c.json({ baseUrl }));

  // The skeleton's live value: sends the current value, then every new one.
  app.get("/api/stream", (c) =>
    streamLatest(c, {
      event: "tick",
      current: () => ({ tick: latestTick(db) }),
      subscribe: (notify) => hub.subscribe(() => notify()),
    }),
  );

  if (clientDir && existsSync(join(clientDir, "index.html"))) {
    const indexHtml = readFileSync(join(clientDir, "index.html"), "utf8");
    app.use("/assets/*", serveStatic({ root: clientDir }));
    app.get("/", (c) => c.html(indexHtml));
    for (const path of VIEW_PATHS) app.get(path, (c) => c.html(indexHtml));
    for (const prefix of ["/host", "/present", "/play"]) app.get(`${prefix}/*`, (c) => c.html(indexHtml)); // /host/:quizId, /present/:gameId, /play/:gameId
  }

  return app;
}
