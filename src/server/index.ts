import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { hostTokenTimeoutMs } from "./config.ts";
import { openDatabase } from "./db.ts";
import { pickLanIp } from "./lan-ip.ts";
import { seedRandom } from "./random.ts";
import { TickHub } from "./tick-hub.ts";

const DEMO_CLOCK = Date.UTC(2026, 0, 1, 18, 0, 0);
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

// Test-only, for the documentation screenshots: repeatable Join Codes, Aliases and Game ids, and a stopped clock
// (so every correct answer earns the full 1000 points and the scores do not depend on how fast the script was).
const demoSeed = process.env.DEMO_SEED;
if (demoSeed) seedRandom(Number(demoSeed));

const db = openDatabase(resolve(dataDir, "quiz.db"));
const hub = new TickHub(db);
const app = createApp({ db, hub, baseUrl, clientDir: resolve("dist/client"), helpDir: resolve("src/client/help"), now: demoSeed ? () => DEMO_CLOCK : undefined, hostTokenTimeoutMs: tokenTimeoutMs, trustProxy: ["1", "true"].includes(process.env.TRUST_PROXY ?? "") });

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
