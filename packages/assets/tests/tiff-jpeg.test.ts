import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { createTiffTextureLoader } from "../src/tiff.js";
import { decodeTiffJpeg } from "../src/tiff-jpeg.js";

it("reassembles JPEG tables for a supplied decoder and checks its returned dimensions", async () => {
  const file = Uint8Array.from(
    await readFile(new URL("./fixtures/tiff/jpeg.tif", import.meta.url)),
  );
  const pixels = new Uint8Array(43 * 31 * 4).fill(127);
  const run = (width: number) =>
    createTiffTextureLoader({
      flipY: false,
      decodeJpeg: (data) => {
        expect(new Uint8Array(data).slice(0, 2)).toEqual(
          Uint8Array.of(255, 216),
        );
        return { width, height: 31, data: pixels };
      },
    }).load(new Response(file), "test.tif");
  expect((await run(43)).data).toEqual(pixels);
  await expect(run(42)).rejects.toThrow(/decoded TIFF JPEG/);
  await expect(
    createTiffTextureLoader().load(new Response(file), "test.tif"),
  ).rejects.toThrow(/JPEG decoder/);
});
it("rejects bad JPEG headers before transferring control to a decoder", async () => {
  const noDecode = () => {
    throw Error("decoder should not run");
  };
  const start = Uint8Array.of(255, 216, 255, 217);
  await expect(
    decodeTiffJpeg(start, undefined, 1, 1, noDecode),
  ).rejects.toThrow(/dimensions/);
  await expect(
    decodeTiffJpeg(start, new Uint8Array(), 1, 1, noDecode),
  ).rejects.toThrow(/tables/);
  await expect(
    decodeTiffJpeg(new Uint8Array(), undefined, 1, 1, noDecode),
  ).rejects.toThrow(/marker/);
});
