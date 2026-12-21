import { randomBytes, randomInt as cryptoRandomInt } from "node:crypto";

let seeded: (() => number) | undefined;

/**
 * Test-only: makes every random choice that shapes what the screens show (Join Code, Alias, Game id) a
 * repeatable sequence, so generated documentation screenshots do not change between runs. `undefined` restores
 * real randomness. Never used in normal operation.
 */
export function seedRandom(seed: number | undefined): void {
  if (seed === undefined) {
    seeded = undefined;
    return;
  }
  // mulberry32
  let state = seed >>> 0;
  seeded = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random integer in [0, max). */
export const randomInt = (max: number): number => (seeded ? Math.floor(seeded() * max) : cryptoRandomInt(max));

/** `bytes` random bytes as hex. */
export const randomHex = (bytes: number): string =>
  seeded
    ? Array.from({ length: bytes }, () => randomInt(256).toString(16).padStart(2, "0")).join("")
    : randomBytes(bytes).toString("hex");
