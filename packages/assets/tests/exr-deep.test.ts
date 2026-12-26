import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createExrLoader, type ExrLoaderOptions } from "../src/exr.js";

const fixture = (name: string) =>
  readFileSync(
    new URL("./fixtures/exr/deep-" + name + ".exr", import.meta.url),
  );
const parse = (bytes: Uint8Array, options: ExrLoaderOptions = {}) =>
  createExrLoader(options).load(
    new Response(Uint8Array.from(bytes).buffer),
    "deep.exr",
  );
const read = (name: string, options?: ExrLoaderOptions) =>
  parse(fixture(name), options);

it.each(["raw", "rle", "zips", "tile-raw", "tile-rle", "tile-zips"])(
  "flattens every %s deep sample front to back in stored order, including empty pixels and lines",
  async (codec) => {
    const a = await read(codec),
      ref = await read("reference");
    expect(a.dataWindow).toEqual([-3, 7, 15, 10]);
    expect(a.data).toEqual(ref.data);
    const gray = await read(codec, { layer: "fog" });
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 19; x++) {
        let luminance = 0,
          alpha = 0;
        for (let i = 0; i < (y === 0 ? 0 : (x + 2 * y) % 5); i++) {
          const weight = 1 - alpha;
          luminance += weight * (i * 0.5 + 0.25);
          alpha += weight * (i === 2 ? 1 : 0.25 + i * 0.125);
        }
        const at = 4 * ((3 - y) * 19 + x);
        expect([...gray.data.subarray(at, at + 4)]).toEqual([
          luminance,
          luminance,
          luminance,
          alpha,
        ]);
      }
  },
);
it.each(["multipart", "tile-multipart"])(
  "selects either the flat or deep part of independent %s",
  async (name) => {
    const expected = await read("reference");
    expect(await read(name)).toEqual(expected);
    expect(await read(name, { part: 1 })).toEqual(expected);
  },
);
it("uses per-layer alpha for luminance/chroma and treats a sample without alpha as opaque", async () => {
  const a = (await read("chroma", { layer: "beauty" })).data;
  expect(a[0]).toBe(2.5);
  expect(a[2]).toBe(2.5);
  expect(a[3]).toBe(1);
  expect(a[1]).toBeCloseTo((2 - 0.2126 * 2.5 - 0.0722 * 2.5) / 0.7152, 6);
  expect([...(await read("opaque")).data]).toEqual([0.75, 0, 0, 1]);
});

function header(file: Buffer) {
  let i = 8;
  const fields = new Map<string, number>();
  while (file[i]) {
    const n = file.indexOf(0, i),
      t = file.indexOf(0, n + 1),
      size = file.readUInt32LE(t + 1);
    fields.set(file.toString("utf8", i, n), t + 5);
    i = t + 5 + size;
  }
  return { fields, table: i + 1 };
}
it("rejects unsupported deep metadata and malformed, overlapping or oversized sample streams", async () => {
  const source = fixture("raw");
  const { fields, table } = header(source);
  const second = Number(source.readBigUInt64LE(table + 8));
  const edits: ((b: Buffer) => void)[] = [
    (b) => b.writeInt32LE(2, fields.get("version")),
    (b) => b.writeInt32LE(3, fields.get("chunkCount")),
    (b) => {
      b[fields.get("compression")!] = 3;
    },
    (b) => b.write("scanlineimage", fields.get("type")!),
    (b) => b.writeBigUInt64LE(1n << 53n, second + 20),
    (b) => b.writeBigUInt64LE(1n << 62n, second + 4),
    (b) => b.writeBigUInt64LE(1n << 62n, second + 12),
    (b) => b.writeBigUInt64LE(0n, second + 4),
    (b) => b.writeBigUInt64LE(0n, second + 12),
    (b) => b.writeUInt32LE(20, second + 28),
    (b) => b.writeUInt32LE(500, second + 28 + 18 * 4),
    (b) => b.writeBigUInt64LE(0n, second + 20),
  ];
  for (const edit of edits) {
    const b = Buffer.from(source);
    edit(b);
    await expect(parse(b)).rejects.toThrow();
  }
  await expect(read("zips", { maximumDecodedBytes: 2100 })).rejects.toThrow(
    /deep decoded byte limit/,
  );
});

it("rejects decreasing sample counts within the last row of a deep tile", async () => {
  const source = fixture("tile-raw");
  const { table } = header(source);
  const corner = Number(source.readBigUInt64LE(table + 5 * 8));
  source.writeUInt32LE(0, corner + 40 + 4);
  await expect(parse(source)).rejects.toThrow(/decreasing/i);
});

it("charges deep counts and all channel samples across compressed chunks", async () => {
  const file = fixture("zips");
  const { table } = header(file);
  let total = 19 * 4 * 4;
  for (let i = 0; i < 4; i++) {
    const offset = Number(file.readBigUInt64LE(table + 8 * i));
    total += Number(file.readBigUInt64LE(offset + 20));
  }
  const expected = await read("reference");
  expect(await parse(file, { maximumChannelBytes: total })).toEqual(expected);
  await expect(
    parse(file, { maximumChannelBytes: total - 1, layer: "fog" }),
  ).rejects.toThrow(/maximumChannelBytes/);
});
