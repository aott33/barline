import type { PhotoMediaType } from "../sync/backend";

/**
 * The photo, scaled on the device before it leaves it (M3-121.4). A phone
 * photographs a sheet at four thousand pixels and several megabytes; the
 * reader is handed 1600 pixels on the long edge as a JPEG, which is under a
 * megabyte, inside the route's cap on any phone, and every pixel the model
 * counts. The sheet's ink survives that many times over.
 *
 * The browser pieces (decoding the file, a canvas, the encoder) are behind
 * one small interface so the arithmetic and the pipeline are tested with a
 * fake, and the real one is the only thing this file cannot test.
 */

/** The longest edge the upload keeps. */
export const MAX_EDGE = 1600;
/** JPEG quality for the upload: ink on paper reads at this, and the file stays small. */
export const JPEG_QUALITY = 0.85;

/** What goes to the API: the base64 of the bytes and their type. */
export interface UploadImage {
  image: string;
  mediaType: PhotoMediaType;
}

/** The size a picture is scaled to: its edges kept in proportion, the longest at most `maxEdge`, never scaled up. */
export function fitWithin(width: number, height: number, maxEdge: number = MAX_EDGE): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest === 0) return { width, height };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A decoded picture the pipeline can draw: its size and a way to draw it scaled. */
export interface Picture {
  width: number;
  height: number;
  /** Draws the picture at the size given and hands back the JPEG bytes. */
  toJpeg(width: number, height: number, quality: number): Promise<Blob>;
  close(): void;
}

export type Decode = (file: Blob) => Promise<Picture>;

/** Bytes as base64, the way the API reads them. */
export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** The file as the upload: decoded, scaled to fit, encoded as JPEG, base64. */
export async function prepareUpload(file: Blob, decode: Decode = decodeInBrowser, maxEdge: number = MAX_EDGE): Promise<UploadImage> {
  const picture = await decode(file);
  try {
    const size = fitWithin(picture.width, picture.height, maxEdge);
    const jpeg = await picture.toJpeg(size.width, size.height, JPEG_QUALITY);
    return { image: await toBase64(jpeg), mediaType: "image/jpeg" };
  } finally {
    picture.close();
  }
}

/** The browser's own decoder and canvas. `createImageBitmap` honours the photo's orientation, so a sheet photographed in portrait arrives upright. */
export async function decodeInBrowser(file: Blob): Promise<Picture> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  return {
    width: bitmap.width,
    height: bitmap.height,
    async toJpeg(width, height, quality) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      // A JPEG has no transparency; a white ground under a PNG with some keeps the paper white.
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no jpeg"))), "image/jpeg", quality));
    },
    close() {
      bitmap.close();
    },
  };
}
