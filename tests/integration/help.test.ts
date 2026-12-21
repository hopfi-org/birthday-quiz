import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/server/app.ts";
import { pickAlias, ENGLISH_POOL } from "../../src/server/alias-pool.ts";
import { freeJoinCode, openDatabase } from "../../src/server/db.ts";
import { seedRandom } from "../../src/server/random.ts";
import { TickHub } from "../../src/server/tick-hub.ts";

const helpDir = resolve("src/client/help");

function appWith(options: { helpDir?: string } = {}) {
  const db = openDatabase(":memory:");
  return createApp({ db, hub: new TickHub(db), baseUrl: "http://party.test", ...options });
}

describe("Host guide", () => {
  it("serves the English and the German guide as HTML", async () => {
    const app = appWith({ helpDir });
    for (const [language, lang] of [["en", "en"], ["de", "de"]]) {
      const res = await app.request(`/help/${language}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/html");
      expect(await res.text()).toContain(`<html lang="${lang}"`);
    }
  });

  it("answers 404 for other languages and when no guide is installed", async () => {
    expect((await appWith({ helpDir }).request("/help/fr")).status).toBe(404);
    expect((await appWith().request("/help/en")).status).toBe(404);
  });

  it("serves every screenshot each guide shows", async () => {
    const app = appWith({ helpDir });
    for (const language of ["en", "de"]) {
      const html = await (await app.request(`/help/${language}`)).text();
      const images = [...html.matchAll(/src="(\/help\/img\/[^"]+)"/g)].map((m) => m[1]);
      expect(images.length).toBeGreaterThan(5);
      for (const src of images) {
        expect(src).toContain(`/img/${language}/`);
        const res = await app.request(src);
        expect(res.status, src).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/png");
      }
    }
  });

  it("shows every screenshot in the repo, so none goes stale unnoticed", async () => {
    const app = appWith({ helpDir });
    for (const language of ["en", "de"]) {
      const html = await (await app.request(`/help/${language}`)).text();
      const files = readdirSync(resolve(helpDir, "img", language)).filter((f) => f.endsWith(".png"));
      for (const file of files) expect(html, file).toContain(`/help/img/${language}/${file}`);
    }
  });

  it("refuses to read outside the image folder", async () => {
    const app = appWith({ helpDir });
    expect((await app.request("/help/img/en/..%2F..%2Fen.html")).status).toBe(404);
    expect((await app.request("/help/img/xx/a.png")).status).toBe(404);
  });
});

describe("seeded randomness", () => {
  afterEach(() => seedRandom(undefined));

  it("repeats Join Codes and Aliases for the same seed, and differs for another", () => {
    const draw = (seed: number) => {
      seedRandom(seed);
      const db = openDatabase(":memory:");
      return [freeJoinCode(db), pickAlias([], new Set()).name, pickAlias([], new Set(ENGLISH_POOL.slice(0, 5).map((a) => a.name))).name];
    };
    expect(draw(1)).toEqual(draw(1));
    expect(draw(1)).not.toEqual(draw(2));
  });
});
