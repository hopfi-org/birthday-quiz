import { describe, expect, it } from "vitest";
import { arrangePictures, type Box, type PictureShape } from "../../src/client/photo-book.ts";

/** The stage is 16:9; layout boxes are in percent of its width and height. Measure in 1600 × 900 units. */
const W = 1600;
const H = 900;

const toUnits = (b: Box) => ({ x0: (b.left * W) / 100, y0: (b.top * H) / 100, x1: ((b.left + b.width) * W) / 100, y1: ((b.top + b.height) * H) / 100 });

/** The screen area a print covers once tilted about its centre. */
function footprint(print: Box & { rotate: number }) {
  const { x0, y0, x1, y1 } = toUnits(print);
  const [cx, cy, w, h] = [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0];
  const a = (Math.abs(print.rotate) * Math.PI) / 180;
  const bw = w * Math.cos(a) + h * Math.sin(a);
  const bh = w * Math.sin(a) + h * Math.cos(a);
  return { x0: cx - bw / 2, y0: cy - bh / 2, x1: cx + bw / 2, y1: cy + bh / 2 };
}

type Rect = ReturnType<typeof footprint>;
const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const area = (r: Rect) => (r.x1 - r.x0) * (r.y1 - r.y0);

const SHAPES: Record<string, [number, number]> = {
  portrait: [960, 1280],
  landscape: [1280, 960],
  wide: [1280, 720],
  square: [1000, 1000],
  panorama: [1280, 320],
  tall: [400, 1280],
};
const SEEDS = [0, 1, 7, 42, 1234, 99991, 2 ** 31 - 1, 31337, 555, 8080];

/** Every combination of 1–4 Pictures from the shapes above, with several seeds each. */
function* cases(): Generator<PictureShape[]> {
  const names = Object.keys(SHAPES);
  for (let count = 1; count <= 4; count++)
    for (let i = 0; i < names.length ** count; i++)
      for (const seed of SEEDS.slice(0, count === 4 ? 2 : 4)) {
        const shapes: PictureShape[] = [];
        for (let k = 0, rest = i; k < count; k++, rest = Math.floor(rest / names.length)) {
          const [width, height] = SHAPES[names[rest % names.length]];
          shapes.push({ width, height, seed: seed + k * 7919 });
        }
        yield shapes;
      }
}

describe("photo-book layout", () => {
  it("never lets a tilted print cover the question text, timer and options, and keeps every print on the screen", () => {
    let checked = 0;
    for (const pictures of cases()) {
      const { content, prints } = arrangePictures(pictures);
      expect(prints).toHaveLength(pictures.length);
      const text = toUnits(content);
      for (const print of prints) {
        const f = footprint(print);
        expect(overlapArea(f, text), JSON.stringify(pictures)).toBe(0);
        expect(f.x0).toBeGreaterThanOrEqual(0);
        expect(f.y0).toBeGreaterThanOrEqual(0);
        expect(f.x1).toBeLessThanOrEqual(W);
        expect(f.y1).toBeLessThanOrEqual(H);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it("tilts every print slightly, by at most 6°", () => {
    for (const pictures of cases())
      for (const { rotate } of arrangePictures(pictures).prints) {
        expect(Math.abs(rotate)).toBeLessThanOrEqual(6);
        expect(Math.abs(rotate)).toBeGreaterThan(0.5);
      }
  });

  it("lets prints overlap each other only a little", () => {
    for (const pictures of cases()) {
      const footprints = arrangePictures(pictures).prints.map(footprint);
      for (let i = 0; i < footprints.length; i++)
        for (let j = i + 1; j < footprints.length; j++)
          expect(overlapArea(footprints[i], footprints[j])).toBeLessThanOrEqual(
            0.25 * Math.min(area(footprints[i]), area(footprints[j])),
          );
    }
  });

  it("keeps each Picture's proportions inside its white border", () => {
    for (const pictures of cases()) {
      const { prints, border } = arrangePictures(pictures);
      prints.forEach((p, i) => {
        const { x0, y0, x1, y1 } = toUnits(p);
        const borderUnits = (border * W) / 100;
        const inner = (x1 - x0 - 2 * borderUnits) / (y1 - y0 - 2 * borderUnits);
        expect(inner).toBeCloseTo(pictures[i].width / pictures[i].height, 2);
      });
    }
  });

  it("shows a single Picture large, beside the text", () => {
    for (const [width, height] of [SHAPES.portrait, SHAPES.landscape])
      for (const seed of SEEDS) {
        const { content, prints } = arrangePictures([{ width, height, seed }]);
        const f = footprint(prints[0]);
        expect(area(f)).toBeGreaterThan(0.15 * W * H);
        const text = toUnits(content);
        expect(f.x1 <= text.x0 || f.x0 >= text.x1).toBe(true);
      }
  });

  it("scatters 2 to 4 Pictures around the text, on both sides", () => {
    for (const pictures of cases()) {
      if (pictures.length < 2) continue;
      const { content, prints } = arrangePictures(pictures);
      const text = toUnits(content);
      const centres = prints.map(footprint).map((f) => (f.x0 + f.x1) / 2);
      expect(centres.some((x) => x < text.x0)).toBe(true);
      expect(centres.some((x) => x > text.x1)).toBe(true);
    }
  });

  it("gives the text a wide column when there are no Pictures", () => {
    const { content, prints } = arrangePictures([]);
    expect(prints).toEqual([]);
    expect(content.width).toBeGreaterThanOrEqual(80);
  });

  it("arranges the same Pictures the same way every time, and other seeds differently", () => {
    const pictures = [
      { width: 960, height: 1280, seed: 11 },
      { width: 1280, height: 960, seed: 12 },
      { width: 1280, height: 720, seed: 13 },
    ];
    expect(arrangePictures(pictures)).toEqual(arrangePictures(pictures.map((p) => ({ ...p }))));
    const reseeded = arrangePictures(pictures.map((p) => ({ ...p, seed: p.seed + 1000 })));
    expect(reseeded.prints.map((p) => p.rotate)).not.toEqual(arrangePictures(pictures).prints.map((p) => p.rotate));
  });
});
