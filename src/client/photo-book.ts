/**
 * Photo-book layout of a Question's Pictures on the 16:9 Presenter Screen (and its preview in the Question form).
 *
 * Pure and deterministic: the same Pictures (size and seed) always give the same arrangement, so a reload, crash
 * recovery and the Host preview all show it alike. The question text, timer and answer options get one column (the
 * content box); prints are placed in columns beside it and, even tilted, never reach into it. Prints may overlap each
 * other a little.
 */

/** What the layout needs of a Picture: its pixel size (for the orientation) and its seed (for tilt and place). */
export interface PictureShape {
  width: number;
  height: number;
  seed: number;
}

/** A rectangle in percent of the stage's width (left, width) and height (top, height). */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A print: its untilted outer box (white border included) and its tilt about its centre, in degrees. */
export interface Print extends Box {
  rotate: number;
}

export interface PhotoBookLayout {
  /** Where the question text, timer and answer options go. */
  content: Box;
  /** One print per Picture, in the Pictures' order. */
  prints: Print[];
  /** Width of a print's white border, in percent of the stage's width. */
  border: number;
}

// Work in 1600 × 900 units (16:9), converted to percent at the end.
const W = 1600;
const H = 900;
/** Free space between the stage edge, the columns and the prints. */
const MARGIN = 24;
/** Gap between a picture column and the content column. */
const GUTTER = 24;
const BORDER = 12;
/** A single Picture gets a wide column; with more, each side gets a narrower one. */
const SINGLE_COLUMN = 640;
const SIDE_COLUMN = 368;
const MIN_TILT = 2;
const MAX_TILT = 6;
/** Two prints stacked in a column may each take this share of its height, so they overlap by at most the excess. */
const STACKED_SHARE = 0.55;
/** A print alone in a side column leaves room around it, so it looks placed rather than fitted. */
const ALONE_SHARE = 0.8;

interface Column {
  x0: number;
  x1: number;
  pictures: { shape: PictureShape; index: number }[];
}

/** A number in [0, 1) from a seed and a salt (mulberry32 step), so each use of a seed varies independently. */
function random(seed: number, salt: number): number {
  let t = (Math.imul(seed | 0, 0x9e3779b1) + Math.imul(salt, 0x85ebca6b) + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const percent = (x0: number, y0: number, x1: number, y1: number): Box => ({
  left: (x0 / W) * 100,
  top: (y0 / H) * 100,
  width: ((x1 - x0) / W) * 100,
  height: ((y1 - y0) / H) * 100,
});

/** Splits the Pictures into the picture columns and returns them with the content box between them. */
function columns(pictures: PictureShape[]): { content: [number, number]; columns: Column[] } {
  const entries = pictures.map((shape, index) => ({ shape, index }));
  if (entries.length === 0) return { content: [W * 0.1, W * 0.9], columns: [] };
  // Which side gets the single Picture, or the second one of three, is the first Picture's to decide.
  const leftFirst = random(pictures[0].seed, 1) < 0.5;
  if (entries.length === 1) {
    return leftFirst
      ? { content: [SINGLE_COLUMN + GUTTER, W - MARGIN], columns: [{ x0: 0, x1: SINGLE_COLUMN, pictures: entries }] }
      : { content: [MARGIN, W - SINGLE_COLUMN - GUTTER], columns: [{ x0: W - SINGLE_COLUMN, x1: W, pictures: entries }] };
  }
  const leftCount = entries.length === 3 ? (leftFirst ? 2 : 1) : entries.length / 2;
  return {
    content: [SIDE_COLUMN + GUTTER, W - SIDE_COLUMN - GUTTER],
    columns: [
      { x0: 0, x1: SIDE_COLUMN, pictures: entries.slice(0, leftCount) },
      { x0: W - SIDE_COLUMN, x1: W, pictures: entries.slice(leftCount) },
    ],
  };
}

/** The largest print of this Picture whose tilted footprint fits `maxWidth` × `maxHeight`. */
function fit(shape: PictureShape, rotate: number, maxWidth: number, maxHeight: number) {
  const a = (Math.abs(rotate) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  // The outer box is the picture scaled by s plus the border on each side; its footprint must fit both limits.
  const s = Math.min(
    (maxWidth - 2 * BORDER * (cos + sin)) / (shape.width * cos + shape.height * sin),
    (maxHeight - 2 * BORDER * (sin + cos)) / (shape.width * sin + shape.height * cos),
  );
  const width = shape.width * s + 2 * BORDER;
  const height = shape.height * s + 2 * BORDER;
  return { width, height, footWidth: width * cos + height * sin, footHeight: width * sin + height * cos };
}

/** Places a column's one or two prints: tilted, nudged off-centre, the pair stacked with a little overlap. */
function placeColumn(column: Column, alone: boolean): { index: number; print: Print }[] {
  const innerWidth = column.x1 - column.x0 - 2 * MARGIN;
  const innerHeight = H - 2 * MARGIN;
  const stacked = column.pictures.length === 2;
  const share = stacked ? STACKED_SHARE : alone ? 1 : ALONE_SHARE;
  return column.pictures.map(({ shape, index }, slot) => {
    const sign = random(shape.seed, 2) < 0.5 ? -1 : 1;
    const rotate = sign * (MIN_TILT + random(shape.seed, 3) * (MAX_TILT - MIN_TILT));
    const size = fit(shape, rotate, innerWidth, innerHeight * share);
    // Centre ranges that keep the footprint inside the column (and, stacked, in its own half or so).
    const xMin = column.x0 + MARGIN + size.footWidth / 2;
    const xMax = column.x1 - MARGIN - size.footWidth / 2;
    let yMin = MARGIN + size.footHeight / 2;
    let yMax = H - MARGIN - size.footHeight / 2;
    if (stacked && slot === 0) yMax = Math.max(yMin, Math.min(yMax, H / 2 - size.footHeight / 4));
    if (stacked && slot === 1) yMin = Math.min(yMax, Math.max(yMin, H / 2 + size.footHeight / 4));
    // Stacked prints start at the column's ends; a print alone starts at the middle. Either way it is nudged a bit.
    const cx = xMin + (xMax - xMin) * random(shape.seed, 4);
    const start = stacked ? (slot === 0 ? 0 : 1) : 0.5;
    const cy = yMin + (yMax - yMin) * (start + (random(shape.seed, 5) - 0.5) * (stacked ? 0.6 : 0.5));
    const clampedY = Math.min(Math.max(cy, yMin), yMax);
    return {
      index,
      print: {
        ...percent(cx - size.width / 2, clampedY - size.height / 2, cx + size.width / 2, clampedY + size.height / 2),
        rotate,
      },
    };
  });
}

/** A collage print may grow this much beyond its grid cell, so neighbours overlap like prints strewn on a table. */
const COLLAGE_OVERLAP = 1.12;
/** How far a collage print's centre may stray from its cell's centre, as a share of the cell. */
const COLLAGE_JITTER = 0.15;

/** Rows of the collage grid for `count` prints: one row for a few, three for many, so cells stay near 4:3. */
const collageRows = (count: number) => (count <= 3 ? 1 : count <= 8 ? 2 : 3);

/**
 * The collage behind the Podium: the Pictures strewn over the whole 16:9 stage, one per cell of a grid (row by row,
 * a short last row centred), each tilted and nudged by its seed and a little larger than its cell, so they overlap.
 * Pure and deterministic, like arrangePictures: the same Pictures always give the same collage.
 */
export function arrangeCollage(pictures: PictureShape[]): { prints: Print[]; border: number } {
  const rows = collageRows(pictures.length);
  const cols = Math.ceil(pictures.length / rows);
  const [cellWidth, cellHeight] = [W / cols, H / rows];
  const prints = pictures.map((shape, i) => {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, pictures.length - row * cols);
    const rowLeft = (W - inRow * cellWidth) / 2;
    const sign = random(shape.seed, 2) < 0.5 ? -1 : 1;
    const rotate = sign * (MIN_TILT + random(shape.seed, 3) * (MAX_TILT - MIN_TILT));
    const size = fit(shape, rotate, Math.min(cellWidth * COLLAGE_OVERLAP, W - 2 * MARGIN), Math.min(cellHeight * COLLAGE_OVERLAP, H - 2 * MARGIN));
    const nudge = (salt: number) => (random(shape.seed, salt) - 0.5) * 2 * COLLAGE_JITTER;
    const cx = rowLeft + cellWidth * ((i % cols) + 0.5 + nudge(6));
    const cy = cellHeight * (row + 0.5 + nudge(7));
    // Kept on the stage, tilted footprint included.
    const x = Math.min(Math.max(cx, MARGIN + size.footWidth / 2), W - MARGIN - size.footWidth / 2);
    const y = Math.min(Math.max(cy, MARGIN + size.footHeight / 2), H - MARGIN - size.footHeight / 2);
    return { ...percent(x - size.width / 2, y - size.height / 2, x + size.width / 2, y + size.height / 2), rotate };
  });
  return { prints, border: (BORDER / W) * 100 };
}

/** Arranges up to 4 Pictures around the question text on a 16:9 stage. */
export function arrangePictures(pictures: PictureShape[]): PhotoBookLayout {
  const layout = columns(pictures);
  const prints: Print[] = new Array(pictures.length);
  for (const column of layout.columns)
    for (const { index, print } of placeColumn(column, pictures.length === 1)) prints[index] = print;
  return {
    content: percent(layout.content[0], MARGIN, layout.content[1], H - MARGIN),
    prints,
    border: (BORDER / W) * 100,
  };
}
