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

it("bounds the storage of all tiles together when they share one compressed block", async () => {
  // 64 tiles of one column by 2.5 MiB rows cover a 64 by 64 image, and every
  // tile points at the same few kilobytes of deflated zeros.
  const limit = 1 << 20,
    side = 64,
    tileRows = 2.5 * limit;
  const body = new Response(new Uint8Array(tileRows)).body!.pipeThrough(
    new CompressionStream("deflate"),
  );
  const tile = new Uint8Array(await new Response(body).arrayBuffer());
  const tags: [number, number, number, number][] = [
    [256, 3, 1, side],
    [257, 3, 1, side],
    [258, 3, 1, 8],
    [259, 3, 1, 8],
    [262, 3, 1, 1],
    [277, 3, 1, 1],
    [322, 4, 1, 1],
    [323, 4, 1, tileRows],
    [324, 4, side, 0],
    [325, 4, side, 0],
  ];
  const lists = 8 + 2 + 12 * tags.length + 4,
    data = lists + 8 * side;
  const file = new Uint8Array(data + tile.length),
    view = new DataView(file.buffer);
  file.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  view.setUint16(8, tags.length, true);
  tags.forEach(([tag, type, count, value], i) => {
    const at = 10 + 12 * i;
    view.setUint16(at, tag, true);
    view.setUint16(at + 2, type, true);
    view.setUint32(at + 4, count, true);
    if (tag === 324) view.setUint32(at + 8, lists, true);
    else if (tag === 325) view.setUint32(at + 8, lists + 4 * side, true);
    else if (type === 3) view.setUint16(at + 8, value, true);
    else view.setUint32(at + 8, value, true);
  });
  for (let i = 0; i < side; i++) {
    view.setUint32(lists + 4 * i, data, true);
    view.setUint32(lists + 4 * (side + i), tile.length, true);
  }
  file.set(tile, data);
  await expect(
    createTiffTextureLoader({ maximumDecodedBytes: limit }).parse(file.buffer),
  ).rejects.toThrow(/storage limit/);
});

it("reports a corrupt Deflate strip as a range error", async () => {
  await expect(
    unpackTiffStrip(Uint8Array.of(0x78, 0x9c, 0xff, 0xff, 0xff), 8, 5),
  ).rejects.toThrow(RangeError);
});

it("names a short header and a directory offset past the end of the file", async () => {
  const loader = createTiffTextureLoader();
  await expect(
    loader.parse(Uint8Array.of(0x49, 0x49, 42).buffer),
  ).rejects.toThrow(/Invalid classic TIFF header/);
  for (const offset of [8, 0xffffffff]) {
    const file = new Uint8Array(8);
    file.set([0x49, 0x49, 42, 0]);
    new DataView(file.buffer).setUint32(4, offset, true);
    await expect(loader.parse(file.buffer)).rejects.toThrow(
      /Truncated TIFF directory/,
    );
  }
});
