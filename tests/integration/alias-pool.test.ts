import { describe, expect, it } from "vitest";
import { GERMAN_ANIMALS, GERMAN_POOL, ENGLISH_POOL, pickAlias } from "../../src/server/alias-pool.ts";

describe("built-in Alias pools", () => {
  it("the German pool is as big as the English one (30 x 30)", () => {
    expect(GERMAN_POOL).toHaveLength(ENGLISH_POOL.length);
  });

  it("has no duplicate names in the German pool", () => {
    expect(new Set(GERMAN_POOL.map((a) => a.name)).size).toBe(GERMAN_POOL.length);
  });

  it("every German name agrees with the animal's gender", () => {
    const ending = { m: "er", f: "e", n: "es" } as const;
    const byName = new Map(GERMAN_ANIMALS.map(([name, , gender]) => [name, gender]));
    for (const { name } of GERMAN_POOL) {
      const [adjective, animal] = name.split(" ");
      expect(adjective.endsWith(ending[byName.get(animal)!]), name).toBe(true);
    }
  });

  it("spot-checks the issue's examples", () => {
    const names = GERMAN_POOL.map((a) => a.name);
    expect(names).toContain("Frecher Otter");
    expect(names).toContain("Freches Faultier");
    expect(names).toContain("Freche Eule");
  });

  it("shares icons with the English pool", () => {
    expect(new Set(GERMAN_POOL.map((a) => a.icon))).toEqual(new Set(ENGLISH_POOL.map((a) => a.icon)));
  });

  it("draws German Games from the German pool and English from the English pool", () => {
    expect(GERMAN_POOL.map((a) => a.name)).toContain(pickAlias([], new Set(), "de").name);
    expect(ENGLISH_POOL.map((a) => a.name)).toContain(pickAlias([], new Set(), "en").name);
  });

  it("prefers Host-authored Aliases over the pool", () => {
    expect(pickAlias([{ name: "Oma", icon: "👵" }], new Set(), "de").name).toBe("Oma");
  });

  it("never refuses a join when the German pool is exhausted", () => {
    const taken = new Set(GERMAN_POOL.map((a) => a.name));
    const alias = pickAlias([], taken, "de");
    expect(taken.has(alias.name)).toBe(false);
    expect(GERMAN_POOL.map((a) => a.name)).toContain(alias.name.replace(/ 2$/, ""));
    expect(alias.name).toMatch(/ 2$/);
  });
});
