import sharp from "sharp";

/** Uploads above this are refused before decoding (ADR-0001: uploads are capped). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** Background images are shown full screen on a beamer, so Full HD is plenty. */
const MAX_WIDTH = 1920;
const MAX_HEIGHT = 1080;
/** Refuses decompression bombs: a small file that decodes to a huge bitmap. */
const ALLOWED_FORMATS = ["jpeg", "png", "webp", "gif"];
const MAX_INPUT_PIXELS = 50_000_000;

export interface StoredImage {
  data: Buffer;
  type: "image/jpeg";
}

/** Resizes to fit Full HD (never enlarging), applies EXIF rotation and re-encodes as JPEG. Throws if not an image. */
export async function processImage(upload: Buffer): Promise<StoredImage> {
  const input = sharp(upload, { limitInputPixels: MAX_INPUT_PIXELS });
  // Allow-list: sharp would also decode SVG and other exotic formats.
  const { format } = await input.metadata();
  if (!format || !ALLOWED_FORMATS.includes(format)) throw new Error(`Unsupported image format: ${format}`);
  const data = await input
    .rotate()
    .resize(MAX_WIDTH, MAX_HEIGHT, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  return { data, type: "image/jpeg" };
}
