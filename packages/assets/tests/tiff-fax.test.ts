import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { createTiffTextureLoader } from "../src/tiff.js";
import { decodeTiffFax } from "../src/tiff-fax.js";
it.each(["fax-rle", "fax3", "fax3-mixed", "fax4"])(
  "reads complete %s bilevel rows from libtiff",
  async (name) => {
    const file = await readFile(
      new URL("./fixtures/tiff/" + name + ".tif", import.meta.url),
    );
    const image = await createTiffTextureLoader({ flipY: false }).load(
      new Response(Uint8Array.from(file)),
      "fax.tif",
    );
    const expected = Uint8Array.from({ length: 181 * 17 }, (_, i) => {
      const x = i % 181,
        y = Math.floor(i / 181);
      return y % 5 === 0 || (y % 5 > 1 && (Math.floor(x / 19) + y) % 5 === 2)
        ? 255
        : 0;
    });
    expect(image.data.filter((_, i) => i % 4 === 0)).toEqual(expected);
  },
);
it("rejects truncated fax rows, invalid codes and unsupported uncompressed modes", () => {
  const read = (data: number[], compression: number, options = 0) =>
    decodeTiffFax(Uint8Array.from(data), 8, 1, compression, 1, options);
  expect(() => read([], 4)).toThrow(/Truncated/);
  expect(() => read([255], 3)).toThrow(/end-of-line/);
  expect(() => read([0, 0], 4)).toThrow(/codeword/);
  expect(() => read([], 3, 2)).toThrow(/options/);
  expect(() => read([], 4, 1)).toThrow(/options/);
});
