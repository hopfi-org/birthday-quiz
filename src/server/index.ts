import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { hostTokenTimeoutMs } from "./config.ts";
import { openDatabase } from "./db.ts";
import { pickLanIp } from "./lan-ip.ts";
import { TickHub } from "./tick-hub.ts";

const port = Number(process.env.PORT ?? 3000);
const dataDir = resolve(process.env.DATA_DIR ?? "data");
const baseUrl = process.env.BASE_URL || `http://${pickLanIp(networkInterfaces())}:${port}`;

let tokenTimeoutMs: number;
try {
  tokenTimeoutMs = hostTokenTimeoutMs(process.env.HOST_TOKEN_TIMEOUT_MINUTES);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const db = openDatabase(resolve(dataDir, "quiz.db"));
const hub = new TickHub(db);
const app = createApp({ db, hub, baseUrl, clientDir: resolve("dist/client"), hostTokenTimeoutMs: tokenTimeoutMs, trustProxy: ["1", "true"].includes(process.env.TRUST_PROXY ?? "") });

hub.start(Number(process.env.TICK_MS ?? 1000));
const server = serve({ fetch: app.fetch, port }, () =>
  console.log(`Birthday Quiz listening on ${baseUrl}`),
) as Server;

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    hub.stop();
    server.close(() => process.exit(0));
    server.closeAllConnections();
  });
}
