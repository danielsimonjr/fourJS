import { expect, it, vi } from "vitest";
import { createSpzLoader } from "../src/spz.js";
function header(version: number, count = 1) {
  const b = new Uint8Array(16),
    v = new DataView(b.buffer);
  v.setUint32(0, 0x5053474e, true);
  v.setUint32(4, version, true);
  v.setUint32(8, count, true);
  b[13] = 4;
  return b;
}
const load = (b: Uint8Array<ArrayBuffer>) =>
  createSpzLoader().load(new Response(b), "sample.spz");
it("decodes legacy half and fixed-point centers and preserves harmonic bytes through gzip", async () => {
  for (const version of [1, 2, 3]) {
    const pos =
      version === 1
        ? [0, 188, 0, 64, 0, 66]
        : [240, 255, 255, 32, 0, 0, 48, 0, 0];
    const h = header(version);
    h[12] = 1;
    const b = new Uint8Array([
      ...h,
      ...pos,
      240,
      0,
      128,
      255,
      160,
      160,
      160,
      ...(version === 3 ? [0, 0, 0, 192] : [128, 128, 128]),
      1,
      2,
      3,
      4,
      5,
      6,
      7,
      8,
      9,
    ]);
    const compressed = await new Response(
      new Blob([b]).stream().pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer();
    const a = await load(new Uint8Array(compressed));
    expect([...a.positions]).toEqual([-1, 2, 3]);
    expect(a.colors[3]).toBe(240);
    expect([...a.harmonics]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(a.covariances[0]).toBeCloseTo(1);
  }
});
it("validates each v4 stream before passing its range to the decoder", async () => {
  const sizes = [9, 1, 3, 3, 4],
    b = new Uint8Array(100 + 20);
  b.set(header(4));
  b[15] = 5;
  const v = new DataView(b.buffer);
  v.setUint32(16, 20, true);
  sizes.forEach((n, i) => {
    v.setBigUint64(20 + 16 * i, BigInt(n), true);
    v.setBigUint64(28 + 16 * i, BigInt(n), true);
  });
  const loader = createSpzLoader({ decompressZstd: (data) => data });
  expect((await loader.load(new Response(b), "sample")).positions.length).toBe(
    3,
  );
  for (const difference of [-1, 1]) {
    const wrongLength = createSpzLoader({
      decompressZstd: (_, expected) => new Uint8Array(expected + difference),
    });
    await expect(wrongLength.load(new Response(b), "sample")).rejects.toThrow(
      "Unexpected SPZ stream output length",
    );
  }
  await expect(load(b)).rejects.toThrow();
  // Stand in for host Zstandard support and vary the emitted chunk sizes.
  for (const extra of [0, 1, -1]) {
    vi.stubGlobal(
      "DecompressionStream",
      class extends TransformStream<Uint8Array, Uint8Array> {
        constructor() {
          super({
            transform(chunk, controller) {
              const length = chunk.length + extra;
              controller.enqueue(new Uint8Array(length).subarray(0, 1));
              controller.enqueue(new Uint8Array(Math.max(0, length - 1)));
            },
          });
        }
      },
    );
    try {
      if (extra === 0) expect((await load(b)).positions.length).toBe(3);
      else
        await expect(load(b)).rejects.toThrow(
          "Unexpected SPZ stream output length",
        );
    } finally {
      vi.unstubAllGlobals();
    }
  }
  v.setBigUint64(20, 999n, true);
  await expect(loader.load(new Response(b), "sample")).rejects.toThrow();
  await expect(load(new Uint8Array(12))).rejects.toThrow();
  await expect(load(header(8))).rejects.toThrow();
  await expect(load(header(1))).rejects.toThrow();
  await expect(
    createSpzLoader({ maximumDecodedBytes: 16 }).load(
      new Response(header(2)),
      "",
    ),
  ).rejects.toThrow();
});

it("bounds the compressed input and validates header fields independently", async () => {
  await expect(
    createSpzLoader({ maximumBytes: 15 }).load(new Response(header(1)), ""),
  ).rejects.toThrow("Oversized");
  const invalid = header(2);
  invalid[0] = 0;
  await expect(load(invalid)).rejects.toThrow("header");
  for (const [field, value] of [
    [12, 5],
    [13, 31],
  ]) {
    const bytes = header(2);
    bytes[field] = value;
    await expect(load(bytes)).rejects.toThrow("layout");
  }
});

it("checks auxiliary v4 streams and rejects trailing data on empty clouds", async () => {
  const decode = (b: Uint8Array<ArrayBuffer>) =>
    createSpzLoader({
      decompressZstd: () => {
        throw new Error("Unexpected decoder call");
      },
    }).load(new Response(b), "");
  const bytes = new Uint8Array(37);
  bytes.set(header(4, 0));
  bytes[15] = 1;
  const view = new DataView(bytes.buffer);
  view.setUint32(16, 20, true);
  view.setBigUint64(20, 1n, true);
  expect((await decode(bytes)).positions.length).toBe(0);
  view.setBigUint64(20, 2n, true);
  await expect(decode(bytes)).rejects.toThrow("auxiliary");
  view.setBigUint64(20, 0n, true);
  await expect(decode(bytes)).rejects.toThrow("trailing");
  view.setUint32(16, 19, true);
  await expect(decode(bytes)).rejects.toThrow("table");
  view.setUint32(16, 25, true);
  await expect(decode(bytes)).rejects.toThrow("table");
  bytes.set(header(4));
  view.setUint32(16, 20, true);
  await expect(decode(bytes)).rejects.toThrow("Missing");
});
