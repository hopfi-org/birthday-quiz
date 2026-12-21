import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { latestTick } from "./db.ts";
import { quizRoutes } from "./quiz-routes.ts";
import { Questions } from "./questions.ts";
import { Quizzes } from "./quizzes.ts";
import type { TickHub } from "./tick-hub.ts";

export interface AppOptions {
  db: DatabaseSync;
  hub: TickHub;
  baseUrl: string;
  /** Directory with the built front end; omitted in tests. */
  clientDir?: string;
}

const HEARTBEAT_MS = 15_000;
const VIEW_PATHS = ["/host", "/present", "/play"];

export function createApp({ db, hub, baseUrl, clientDir }: AppOptions): Hono {
  const app = new Hono();

  app.get("/api/health", (c) => {
    db.prepare("SELECT 1").get();
    return c.json({ status: "ok" });
  });

  const questions = new Questions(db);
  app.route("/api/quizzes", quizRoutes(new Quizzes(db), questions));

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

  // The single SSE stream endpoint: sends the current value, then every new one.
  app.get("/api/stream", (c) =>
    streamSSE(c, async (stream) => {
      // Keep only the latest value per client: a slow client skips ticks instead of growing a backlog.
      let pending: number | undefined = latestTick(db);
      let wake: (() => void) | undefined;
      const unsubscribe = hub.subscribe((n) => {
        pending = n;
        wake?.();
      });
      let open = true;
      stream.onAbort(() => {
        open = false;
        wake?.();
      });
      try {
        while (open) {
          if (pending === undefined) {
            // Wait for the next value, or send a heartbeat so idle proxies keep the stream open.
            const timer = setTimeout(() => wake?.(), HEARTBEAT_MS);
            await new Promise<void>((resolve) => (wake = resolve));
            clearTimeout(timer);
            wake = undefined;
            if (open && pending === undefined) await stream.write(": ping\n\n");
            continue;
          }
          const n = pending;
          pending = undefined;
          await stream.writeSSE({ event: "tick", data: JSON.stringify({ tick: n }) });
        }
      } finally {
        unsubscribe();
      }
    }),
  );

  if (clientDir && existsSync(join(clientDir, "index.html"))) {
    const indexHtml = readFileSync(join(clientDir, "index.html"), "utf8");
    app.use("/assets/*", serveStatic({ root: clientDir }));
    app.get("/", (c) => c.html(indexHtml));
    for (const path of VIEW_PATHS) app.get(path, (c) => c.html(indexHtml));
    app.get("/host/*", (c) => c.html(indexHtml)); // /host/:quizId
  }

  return app;
}
