import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { createTiffTextureLoader } from "../src/tiff.js";
import { unpackTiffStrip } from "../src/tiff-strip.js";

it.each(["lzw", "packbits", "deflate", "tiled-planar"])(
  "decodes all channels from a libtiff %s image",
  async (name) => {
    const file = await readFile(
      new URL("./fixtures/tiff/" + name + ".tif", import.meta.url),
    );
    const tex = await createTiffTextureLoader({ flipY: false }).load(
      new Response(Uint8Array.from(file)),
      "image.tif",
    );
    const expected = new Uint8Array(43 * 31 * 4);
    for (let y = 0; y < 31; y++)
      for (let x = 0; x < 43; x++)
        expected.set(
          [
            (x * 97 + y * 19) % 256,
            (x * 31 + y * 53) % 256,
            (x * 7 + y * 71) % 256,
            255,
          ],
          (y * 43 + x) * 4,
        );
    expect(tex.data).toEqual(expected);
  },
);
it("bounds compressed output and rejects truncated strips", async () => {
  await expect(
    unpackTiffStrip(Uint8Array.of(252, 10), 32773, 1),
  ).rejects.toThrow(/run/);
  await expect(unpackTiffStrip(Uint8Array.of(128), 32773, 4)).rejects.toThrow(
    /Incomplete/,
  );
  await expect(unpackTiffStrip(Uint8Array.of(1), 1, 2)).rejects.toThrow(
    /Truncated/,
  );
  await expect(
    unpackTiffStrip(Uint8Array.of(0xff, 0xff), 5, 1),
  ).rejects.toThrow(/dictionary/);
  await expect(
    unpackTiffStrip(Uint8Array.of(0x20, 0x80, 0), 5, 1),
  ).rejects.toThrow(/Oversized|Incomplete/);
  await expect(unpackTiffStrip(new Uint8Array(), 17, 1)).rejects.toThrow(
    /compression/,
  );
  expect(await unpackTiffStrip(Uint8Array.of(128, 254, 14), 32773, 3)).toEqual(
    Uint8Array.of(14, 14, 14),
  );
});

it("orients a big-endian 16-bit white-is-zero image before flipping texture rows", async () => {
  const file = await readFile(
    new URL("./fixtures/tiff/rotated-gray16.tif", import.meta.url),
  );
  const tex = await createTiffTextureLoader({ flipY: false }).load(
    new Response(Uint8Array.from(file)),
    "rotated.tif",
  );
  expect([tex.width, tex.height]).toEqual([2, 3]);
  expect([...tex.data.filter((_, i) => i % 4 === 0)]).toEqual([
    0, 255, 255, 0, 0, 127,
  ]);
});

it.each([
  ["palette", [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]],
  ["bilevel", [255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]],
  ["cmyk", [0, 255, 255, 255, 127, 0, 127, 255]],
  ["alpha", [128, 64, 32, 128, 0, 0, 0, 0]],
] as const)("converts %s samples to straight RGBA", async (name, expected) => {
  const file = await readFile(
    new URL("./fixtures/tiff/" + name + ".tif", import.meta.url),
  );
  const image = await createTiffTextureLoader({ flipY: false }).load(
    new Response(Uint8Array.from(file)),
    "data.tiff",
  );
  expect([...image.data]).toEqual(expected);
});
it("rejects malformed TIFF fields, missing strips and out-of-file pixel ranges", async () => {
  const file = await readFile(
    new URL("./fixtures/tiff/packbits.tif", import.meta.url),
  );
  const corrupt = (
    edit: (view: DataView, field: (tag: number) => number) => void,
  ) => {
    const bytes = Uint8Array.from(file),
      v = new DataView(bytes.buffer),
      dir = v.getUint32(4, true);
    const field = (tag: number) => {
      for (let i = 0; i < v.getUint16(dir, true); i++) {
        const p = dir + 2 + 12 * i;
        if (v.getUint16(p, true) === tag) return p;
      }
      throw Error("fixture tag absent");
    };
    edit(v, field);
    return createTiffTextureLoader().load(new Response(bytes), "bad.tif");
  };
  for (const [edit, message] of [
    [(v: DataView) => v.setUint16(0, 0), /header/],
    [
      (v: DataView) => v.setUint16(v.getUint32(4, true), 65535, true),
      /directory/,
    ],
    [
      (v: DataView, f: (tag: number) => number) =>
        v.setUint16(f(256) + 2, 7, true),
      /type/,
    ],
    [
      (v: DataView, f: (tag: number) => number) =>
        v.setUint32(f(258) + 8, 0xffffffff, true),
      /field/,
    ],
    [
      (v: DataView, f: (tag: number) => number) =>
        v.setUint16(f(262) + 8, 9, true),
      /layout/,
    ],
    [
      (v: DataView, f: (tag: number) => number) =>
        v.setUint16(f(273), 999, true),
      /strip directory/,
    ],
    [
      (v: DataView, f: (tag: number) => number) =>
        v.setUint32(f(273) + 8, 0xffffffff, true),
      /exceeds/,
    ],
  ] as const)
    await expect(corrupt(edit)).rejects.toThrow(message);
});

it("propagates invalid Deflate streams and refuses expansion beyond a block's declared dimensions", async () => {
  await expect(unpackTiffStrip(Uint8Array.of(0, 0, 0), 8, 5)).rejects.toThrow();
  const body = new Response(Uint8Array.of(1, 2, 3, 4)).body!.pipeThrough(
    new CompressionStream("deflate"),
  );
  const compressed = new Uint8Array(await new Response(body).arrayBuffer());
  await expect(unpackTiffStrip(compressed, 32946, 2)).rejects.toThrow(
    /Oversized/,
  );
  await expect(unpackTiffStrip(compressed, 8, 5)).rejects.toThrow(/Incomplete/);
});
