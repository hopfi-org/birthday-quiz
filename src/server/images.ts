import sharp from "sharp";

/** Uploads above this are refused before decoding (ADR-0001: uploads are capped). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** Pictures are shown as prints beside the question text, never full screen, so 1280 px on the longest edge is plenty. */
const MAX_EDGE = 1280;
/** Refuses decompression bombs: a small file that decodes to a huge bitmap. */
const ALLOWED_FORMATS = ["jpeg", "png", "webp", "gif"];
const MAX_INPUT_PIXELS = 50_000_000;

export interface StoredImage {
  data: Buffer;
  type: "image/jpeg";
  /** Pixel size after resizing; the Presenter Screen lays Pictures out by it before they load. */
  width: number;
  height: number;
}

/** Resizes to 1280 px on the longest edge (never enlarging), applies EXIF rotation and re-encodes as JPEG. Throws if not an image. */
export async function processImage(upload: Buffer): Promise<StoredImage> {
  const input = sharp(upload, { limitInputPixels: MAX_INPUT_PIXELS });
  // Allow-list: sharp would also decode SVG and other exotic formats.
  const { format } = await input.metadata();
  if (!format || !ALLOWED_FORMATS.includes(format)) throw new Error(`Unsupported image format: ${format}`);
  const { data, info } = await input
    .rotate()
    .resize(MAX_EDGE, MAX_EDGE, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { data, type: "image/jpeg", width: info.width, height: info.height };
}

/**
 * Width and height of a baseline or progressive JPEG, read from its frame header without decoding it; undefined if
 * none is found. Synchronous, for the database migration (every stored image is a JPEG this module wrote, with the
 * EXIF rotation already applied).
 */
export function jpegSize(data: Uint8Array): { width: number; height: number } | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 4 || view.getUint16(0) !== 0xffd8) return undefined;
  let offset = 2;
  while (offset + 9 <= data.length) {
    if (data[offset] !== 0xff) return undefined;
    const marker = data[offset + 1];
    // SOF0..SOF15 hold the frame size; C4 (DHT), C8 (JPG) and CC (DAC) share the range but are not frames.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    offset += 2 + view.getUint16(offset + 2);
  }
  return undefined;
}
