import { describe, expect, it } from "vitest";
import { arrangeCollage, type Print, type PictureShape } from "../../src/client/photo-book.ts";

/** The stage is 16:9; boxes are in percent of its width and height. Measure in 1600 × 900 units. */
const W = 1600;
const H = 900;

/** Centre and the screen area a print covers once tilted about its centre. */
function footprint(p: Print) {
  const [x0, y0, x1, y1] = [(p.left * W) / 100, (p.top * H) / 100, ((p.left + p.width) * W) / 100, ((p.top + p.height) * H) / 100];
  const [cx, cy, w, h] = [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0];
  const a = (Math.abs(p.rotate) * Math.PI) / 180;
  const bw = w * Math.cos(a) + h * Math.sin(a);
  const bh = w * Math.sin(a) + h * Math.cos(a);
  return { cx, cy, x0: cx - bw / 2, y0: cy - bh / 2, x1: cx + bw / 2, y1: cy + bh / 2 };
}

const SIZES: [number, number][] = [[1280, 960], [960, 1280], [1280, 720], [1000, 1000], [1280, 320], [400, 1280]];
/** `count` Pictures of mixed shapes, their seeds varied by `salt`. */
const pictures = (count: number, salt = 0): PictureShape[] =>
  Array.from({ length: count }, (_, i) => {
    const [width, height] = SIZES[(i + salt) % SIZES.length];
    return { width, height, seed: (i + 1) * 7919 + salt * 104729 };
  });

describe("the collage layout", () => {
  it("has no prints without Pictures", () => {
    expect(arrangeCollage([]).prints).toEqual([]);
  });

  it("gives every Picture, up to 12, one print that stays on the stage even tilted", () => {
    for (let count = 1; count <= 12; count++)
      for (const salt of [0, 1, 2, 3, 5]) {
        const { prints } = arrangeCollage(pictures(count, salt));
        expect(prints).toHaveLength(count);
        for (const print of prints) {
          const f = footprint(print);
          expect(f.x0).toBeGreaterThanOrEqual(-0.01);
          expect(f.y0).toBeGreaterThanOrEqual(-0.01);
          expect(f.x1).toBeLessThanOrEqual(W + 0.01);
          expect(f.y1).toBeLessThanOrEqual(H + 0.01);
          expect(print.rotate).not.toBe(0);
        }
      }
  });

  it("spreads the prints over the stage instead of piling them up", () => {
    for (let count = 2; count <= 12; count++) {
      const centres = arrangeCollage(pictures(count)).prints.map(footprint);
      for (const [i, a] of centres.entries())
        for (const b of centres.slice(i + 1)) expect(Math.hypot(a.cx - b.cx, a.cy - b.cy)).toBeGreaterThan(W / 10);
      // The prints together reach from the left half into the right half, and from the top half into the bottom.
      if (count >= 4) {
        expect(Math.min(...centres.map((c) => c.cx))).toBeLessThan(W / 2);
        expect(Math.max(...centres.map((c) => c.cx))).toBeGreaterThan(W / 2);
        expect(Math.min(...centres.map((c) => c.cy))).toBeLessThan(H / 2);
        expect(Math.max(...centres.map((c) => c.cy))).toBeGreaterThan(H / 2);
      }
    }
  });

  it("depends only on the Pictures: the same ones give the same collage, other seeds another", () => {
    expect(arrangeCollage(pictures(9))).toEqual(arrangeCollage(pictures(9)));
    const reseeded = pictures(9).map((p) => ({ ...p, seed: p.seed + 1 }));
    expect(arrangeCollage(reseeded).prints).not.toEqual(arrangeCollage(pictures(9)).prints);
  });
});
