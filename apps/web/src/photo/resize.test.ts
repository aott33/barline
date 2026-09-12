import { describe, expect, it } from "vitest";
import { JPEG_QUALITY, MAX_EDGE, fitWithin, prepareUpload, toBase64, type Picture } from "./resize";

/**
 * The scaling arithmetic and the pipeline, with the browser's decoder faked:
 * jsdom has no canvas, and what is worth testing is the size chosen, the type
 * sent and that the picture is always closed.
 */

/** A picture of a given size that records what it was asked to draw. */
function fakePicture(width: number, height: number, bytes = new Uint8Array([1, 2, 3])) {
  const calls: { width: number; height: number; quality: number }[] = [];
  let closed = false;
  const picture: Picture = {
    width,
    height,
    async toJpeg(w, h, quality) {
      calls.push({ width: w, height: h, quality });
      return new Blob([bytes], { type: "image/jpeg" });
    },
    close() {
      closed = true;
    },
  };
  return { picture, calls, wasClosed: () => closed };
}

describe("fitWithin", () => {
  it("keeps a picture that already fits, in either orientation", () => {
    expect(fitWithin(1200, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(MAX_EDGE, 900)).toEqual({ width: MAX_EDGE, height: 900 });
  });

  it("scales the longest edge to the limit and keeps the proportions", () => {
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(8000, 100)).toEqual({ width: 1600, height: 20 });
  });

  it("never scales an edge away to nothing, and answers for a picture with no size", () => {
    expect(fitWithin(20000, 3)).toEqual({ width: 1600, height: 1 });
    expect(fitWithin(0, 0)).toEqual({ width: 0, height: 0 });
  });
});

describe("prepareUpload", () => {
  it("scales the photo on the device and sends it as a JPEG", async () => {
    const { picture, calls, wasClosed } = fakePicture(3024, 4032);
    const upload = await prepareUpload(new Blob(["photo"]), async () => picture);
    expect(calls).toEqual([{ width: 1200, height: 1600, quality: JPEG_QUALITY }]);
    expect(upload.mediaType).toBe("image/jpeg");
    expect(upload.image).toBe(await toBase64(new Blob([new Uint8Array([1, 2, 3])])));
    expect(wasClosed()).toBe(true);
  });

  it("leaves a small photo at its own size", async () => {
    const { picture, calls } = fakePicture(800, 600);
    await prepareUpload(new Blob(["photo"]), async () => picture);
    expect(calls[0]).toMatchObject({ width: 800, height: 600 });
  });

  it("closes the picture even when the encoder fails, and lets the failure through", async () => {
    let closed = false;
    const picture: Picture = {
      width: 100,
      height: 100,
      toJpeg: () => Promise.reject(new Error("no jpeg")),
      close: () => { closed = true; },
    };
    await expect(prepareUpload(new Blob(["photo"]), async () => picture)).rejects.toThrow("no jpeg");
    expect(closed).toBe(true);
  });

  it("lets a file the decoder cannot open through as a failure, so the caller says so", async () => {
    await expect(prepareUpload(new Blob(["not a photo"]), () => Promise.reject(new Error("not an image")))).rejects.toThrow("not an image");
  });
});

describe("toBase64", () => {
  it("encodes bytes the way the API reads them, including bytes above 127", async () => {
    expect(await toBase64(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]))).toBe("/9j/4A==");
    expect(await toBase64(new Blob([]))).toBe("");
  });

  it("encodes a picture larger than one chunk of the conversion", async () => {
    const bytes = new Uint8Array(0x8000 + 500).fill(0x41);
    expect(await toBase64(new Blob([bytes]))).toBe(btoa("A".repeat(bytes.length)));
  });
});
