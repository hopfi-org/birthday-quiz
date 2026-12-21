import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { serve } from "@hono/node-server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.ts";
import { openDatabase } from "../../src/server/db.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

let server: Server;
let hub: TickHub;
let url: string;

beforeEach(async () => {
  const db = openDatabase(":memory:");
  hub = new TickHub(db);
  const app = createApp({ db, hub, baseUrl: "http://party.test:3000" });
  server = serve({ fetch: app.fetch, port: 0 }) as Server;
  await new Promise((r) => server.once("listening", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

describe("HTTP endpoints", () => {
  it("reports health", async () => {
    const res = await fetch(`${url}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("exposes the configured BASE_URL", async () => {
    const res = await fetch(`${url}/api/config`);
    expect(await res.json()).toEqual({ baseUrl: "http://party.test:3000" });
  });
});

describe("SSE stream", () => {
  it("sends the current value, then every pushed value", async () => {
    const controller = new AbortController();
    const res = await fetch(`${url}/api/stream`, { signal: controller.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let received = "";
    const readUntil = async (needle: string) => {
      while (!received.includes(needle)) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`stream ended before ${needle}`);
        received += decoder.decode(value);
      }
    };

    await readUntil('"tick":0');
    hub.tick();
    await readUntil('"tick":1');
    hub.tick();
    await readUntil('"tick":2');
    expect(received).toContain("event: tick");
    controller.abort();
  });
});
