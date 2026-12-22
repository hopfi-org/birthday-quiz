import { describe, expect, it } from "vitest";
import { ALIAS_SETS, addAliasSet } from "../../src/client/alias-sets.ts";
import { createApp } from "../../src/server/app.ts";
import { openDatabase } from "../../src/server/db.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

describe("Alias Sets", () => {
  it("include Allgäu with its 40 Aliases, in the order given", () => {
    const allgaeu = ALIAS_SETS.find((s) => s.id === "allgaeu");
    expect(allgaeu?.name).toBe("Allgäu");
    expect(allgaeu?.aliases).toHaveLength(40);
    expect(allgaeu?.aliases[0]).toEqual({ name: "Kuahglocka Schellerin", icon: "🐄" });
    expect(allgaeu?.aliases[7]).toEqual({ name: "Eich Hörnle", icon: "🐿️" });
    expect(allgaeu?.aliases[34]).toEqual({ name: "Kneipp Storch", icon: "🦶" });
    expect(allgaeu?.aliases[39]).toEqual({ name: "Kaffeekränzle Tante", icon: "☕" });
  });

  it("are added after the Quiz's own Aliases, skipping names it already has, ignoring case", () => {
    const set = { id: "test", name: "Test", aliases: [{ name: "Goißa Peter", icon: "🐐" }, { name: "Funka Hex", icon: "🔥" }] };
    const own = [{ name: "Captain Cake", icon: "🎂" }, { name: "goißa peter", icon: "🎩" }];
    expect(addAliasSet(own, set)).toEqual([
      { name: "Captain Cake", icon: "🎂" },
      { name: "goißa peter", icon: "🎩" },
      { name: "Funka Hex", icon: "🔥" },
    ]);
  });

  // Adding a set to a Quiz without Aliases of its own must never be refused by the server's rules for Aliases.
  it.each(ALIAS_SETS.map((s) => [s.id, s] as const))("%s is saved by the server as it is", async (_id, set) => {
    const db = openDatabase(":memory:");
    const app = createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test" });
    const request = (method: string, path: string, body?: unknown, token?: string) =>
      app.request(path, {
        method,
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const { id, token } = (await (await request("POST", "/api/quizzes", { title: "Sepp's 60th", password: "kaese" })).json()) as {
      id: string;
      token: string;
    };

    const res = await request("PUT", `/api/quizzes/${id}/aliases`, { aliases: addAliasSet([], set) }, token);
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    expect(((await (await request("GET", `/api/quizzes/${id}`, undefined, token)).json()) as { aliases: unknown }).aliases).toEqual(set.aliases);
  });
});
