import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { deflateSync } from "node:zlib";
import { decodeFloat16, encodeFloat16 } from "@fourjs/core";
import { expect, it } from "vitest";
import {
  createExrLoader,
  exportExr,
  type ExrCompression,
  type ExrLoaderOptions,
} from "../src/index.js";

function fixture(name: string) {
  return readFileSync(
    new URL("./fixtures/exr/" + name + ".exr", import.meta.url),
  );
}
const parse = (input: Uint8Array | ArrayBuffer, options?: ExrLoaderOptions) =>
  createExrLoader(options).load(
    new Response(
      input instanceof ArrayBuffer ? input : Uint8Array.from(input).buffer,
    ),
    "f.exr",
  );

it.each(["none", "rle", "zip", "zips", "piz"] as const)(
  "reads decreasing-order mixed channel types from the OpenEXR reference writer (%s)",
  async (c) => {
    const a = await parse(fixture("mixed-" + c));
    expect(a.dataWindow).toEqual([-3, 7, 5, 25]);
    expect(a.displayWindow).toEqual([-7, 0, 20, 40]);
    expect([a.width, a.height, a.colorSpace]).toEqual([9, 19, "linear"]);
    for (let y = 0; y < 19; y++)
      for (let x = 0; x < 9; x++) {
        const i = ((18 - y) * 9 + x) * 4;
        expect([...a.data.subarray(i, i + 4)]).toEqual([
          x - 4 + y * 0.5,
          x * 1000 - y * 0.125,
          y / 4 - 2,
          ((x + y) % 8) / 8,
        ]);
      }
    for (const sampleType of ["float", "half"] as const) {
      const bytes = await exportExr(a, { sampleType, compression: c });
      const b = await parse(bytes);
      expect(b.displayWindow).toEqual(a.displayWindow);
      expect(b.dataWindow).toEqual(a.dataWindow);
      if (sampleType === "float") expect(b.data).toEqual(a.data);
      else {
        for (let i = 0; i < b.data.length; i++)
          expect(Math.abs(b.data[i] - a.data[i])).toBeLessThanOrEqual(
            Math.abs(a.data[i]) * 0.001,
          );
      }
    }
  },
);
it("reads named luminance/alpha and refuses a missing layer", async () => {
  const bytes = fixture("layer-y");
  await expect(parse(bytes)).rejects.toThrow(/layer/);
  const a = await parse(bytes, { layer: "beauty" });
  expect([...a.data.slice(0, 8)]).toEqual([
    4.5, 4.5, 4.5, 0, 4.75, 4.75, 4.75, 1,
  ]);
});
const pixel = {
  width: 1,
  height: 1,
  data: Float32Array.of(-0, Infinity, -Infinity, NaN),
};
it("keeps special float values and defaults to half ZIP with a raw fallback on a tiny block", async () => {
  const result = await parse(await exportExr(pixel));
  expect(Object.is(result.data[0], -0)).toBe(true);
  expect(result.data[1]).toBe(Infinity);
  expect(result.data[2]).toBe(-Infinity);
  expect(result.data[3]).toBeNaN();
  const huge = { ...pixel, data: Float32Array.of(-1e20, 0, 70000, 2) };
  expect(
    (await parse(await exportExr(huge, { sampleType: "float" }))).data,
  ).toEqual(huge.data);
  await expect(exportExr(huge)).rejects.toThrow(/binary16/);
});
function fields(b: Buffer, at = 8) {
  const fields: Record<string, number> = {};
  while (b[at]) {
    const n = b.indexOf(0, at),
      t = b.indexOf(0, n + 1);
    const size = b.readUInt32LE(t + 1);
    fields[b.toString("utf8", at, n)] = t + 5;
    at = t + 5 + size;
  }
  return { fields, table: at + 1 };
}
it("rejects invalid headers, channel declarations, chunk sizes, overlaps and bounded inflation failures", async () => {
  const raw = fixture("mixed-none"),
    zip = fixture("mixed-zip");
  const { fields: f, table } = fields(raw),
    offset = Number(raw.readBigUInt64LE(table));
  const mutations: ((b: Buffer) => void)[] = [
    (b) => b.writeUInt32LE(0, 0),
    (b) => b.writeUInt32LE(0x1002, 4),
    (b) => b.fill(65, 8, 52),
    (b) => b.writeUInt32LE(0xffffffff, f.channels - 4),
    (b) => b.writeUInt8(255, f.compression),
    (b) => b.writeUInt8(9, f.lineOrder),
    (b) => b.writeInt32LE(-500, f.dataWindow + 8),
    (b) => b.writeInt32LE(3, f.channels + 2),
    (b) => b.writeInt32LE(0, f.channels + 2),
    (b) => b.writeInt32LE(2, f.channels + 10),
    (b) => {
      b[f.channels + 18] = b[f.channels];
    },
    (b) => b.writeBigUInt64LE(8n, table),
    (b) => b.writeBigUInt64LE(2n ** 54n, table),
    (b) => b.writeBigUInt64LE(b.readBigUInt64LE(table), table + 8),
    (b) => b.writeInt32LE(9999, offset),
    (b) => b.writeUInt32LE(1, offset + 4),
  ];
  for (const mutate of mutations) {
    const b = Buffer.from(raw);
    mutate(b);
    await expect(parse(b)).rejects.toThrow();
  }
  for (const n of [0, 8, 30, table + 5, raw.length - 1])
    await expect(parse(raw.subarray(0, n))).rejects.toThrow();
  const { table: zt } = fields(zip);
  const z = Number(zip.readBigUInt64LE(zt));
  for (const length of [4, 65536]) {
    const b = Buffer.from(zip),
      packed = deflateSync(Buffer.alloc(length));
    b.writeUInt32LE(packed.length, z + 4);
    b.set(packed, z + 8);
    await expect(parse(b)).rejects.toThrow();
  }
  const corrupt = Buffer.from(zip);
  corrupt[z + 8] = 0;
  await expect(parse(corrupt)).rejects.toThrow();
});
it("checks independent file, working and export bounds before allocating", async () => {
  const b = fixture("mixed-zip");
  await expect(parse(b, { maximumBytes: b.length - 1 })).rejects.toThrow();
  await expect(parse(b, { maximumDecodedBytes: 1000 })).rejects.toThrow();
  expect(() => createExrLoader({ maximumDecodedBytes: 0 })).toThrow();
  await expect(exportExr(pixel, { maximumBytes: 20 })).rejects.toThrow();
  await expect(exportExr(pixel, { maximumWorkingBytes: 1 })).rejects.toThrow();
  for (const data of [
    { ...pixel, width: 0 },
    { ...pixel, height: 2 },
    { ...pixel, dataWindow: [0, 0, 1, 1] as const },
    { ...pixel, displayWindow: [1, 0, 0, 0] as const },
  ])
    await expect(exportExr(data)).rejects.toThrow();
  await expect(
    exportExr(pixel, { compression: "pxr24" as ExrCompression }),
  ).rejects.toThrow();
});

it("defaults absent color components to zero and alpha to one for single-channel data", async () => {
  const b = fixture("mixed-none"),
    { fields: f } = fields(b);
  for (const entry of [0, 1, 3]) b[f.channels + entry * 18] += 32;
  const a = await parse(b);
  expect([...a.data.slice(0, 4)]).toEqual([0, -2.25, 0, 1]);
});

it("uses verbatim fallback for incompressible RLE scanlines and compressed packets for flat rows", async () => {
  const bits = new Uint32Array(256);
  let seed = 1;
  for (let i = 0; i < 128; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    bits[i] = seed;
  }
  const image = { width: 32, height: 2, data: new Float32Array(bits.buffer) };
  const raw = Buffer.from(
    await exportExr(image, { compression: "none", sampleType: "float" }),
  );
  const encoded = Buffer.from(
    await exportExr(image, { compression: "rle", sampleType: "float" }),
  );
  const { fields: f, table } = fields(encoded);
  expect(encoded[f.compression]).toBe(1);
  const first = Number(encoded.readBigUInt64LE(table)),
    second = Number(encoded.readBigUInt64LE(table + 8));
  expect(encoded.readUInt32LE(first + 4)).toBeLessThan(512);
  expect(encoded.readUInt32LE(second + 4)).toBe(512);
  const rawSecond = Number(raw.readBigUInt64LE(fields(raw).table + 8));
  expect(encoded.subarray(second + 8)).toEqual(raw.subarray(rawSecond + 8));
  expect((await parse(encoded)).data).toEqual((await parse(raw)).data);
});
it("checks literal and repeated RLE packets against both the input and exact scanline size", async () => {
  const raw = Buffer.from(
    await exportExr(
      { width: 16, height: 1, data: new Float32Array(64) },
      { compression: "none", sampleType: "float" },
    ),
  );
  const { fields: f, table } = fields(raw),
    block = Number(raw.readBigUInt64LE(table));
  function packet(data: number[]) {
    const b = Buffer.from(raw.subarray(0, block + 8 + data.length));
    b[f.compression] = 1;
    b.writeUInt32LE(data.length, block + 4);
    b.set(data, block + 8);
    return b;
  }
  for (const bad of [[255], [0], [128, 1], [127, 1], [127, 0, 127, 0, 0, 0]])
    await expect(parse(packet(bad))).rejects.toThrow(/RLE/);
  // Full signed literal (-128) and full repeat (+127) form exactly 256 bytes.
  const literal = Array<number>(128).fill(128);
  literal[0] = 0;
  expect((await parse(packet([128, ...literal, 127, 128]))).data).toEqual(
    new Float32Array(64),
  );
});

it.each(["odd", "wide"])(
  "reads reference PIZ wavelets and writes compressed, bounded partial blocks (%s)",
  async (name) => {
    const a = await parse(fixture("piz-" + name));
    for (let y = 0; y < a.height; y++)
      for (let x = 0; x < a.width; x++) {
        const row = a.height - 1 - y,
          i = 4 * (y * a.width + x);
        if (name === "odd") {
          if (
            a.data[i] !== (x % 7) - Math.floor(row / 7) ||
            a.data[i + 1] !== row + (x % 4) * 0.5 ||
            a.data[i + 2] !== x % 3 ||
            a.data[i + 3] !== (x + row) % 2
          )
            throw Error("mixed PIZ pixel mismatch");
        } else {
          const word = (row * a.width + x) % 20000;
          const exponent = word >> 10,
            mantissa = word & 1023;
          const v = exponent
            ? (1 + mantissa / 1024) * 2 ** (exponent - 15)
            : mantissa * 2 ** -24;
          if (
            a.data[i] !== v ||
            a.data[i + 1] !== v ||
            a.data[i + 2] !== v ||
            a.data[i + 3] !== 1
          )
            throw Error("wide PIZ luminance mismatch");
        }
      }
    const encoded = Buffer.from(
      await exportExr(a, { sampleType: "float", compression: "piz" }),
    );
    expect(encoded.length).toBeLessThan(a.data.byteLength);
    expect((await parse(encoded)).data).toEqual(a.data);
    await expect(parse(encoded, { maximumDecodedBytes: 4096 })).rejects.toThrow(
      /limit/,
    );
  },
);
it("rejects malformed PIZ bitmap, Huffman sizes, code tables and data, including runs exceeding the expected block", async () => {
  const input = fixture("piz-odd");
  const block = Number(input.readBigUInt64LE(fields(input).table)) + 8;
  const first = input.readUInt16LE(block),
    last = input.readUInt16LE(block + 2),
    prefix = 8 + Math.max(0, last - first + 1),
    h = block + prefix;
  for (const mutate of [
    (b: Buffer) => b.writeUInt16LE(8192, block + 2),
    (b: Buffer) => b.writeUInt32LE(1, h - 4),
    (b: Buffer) => b.writeUInt32LE(65537, h + 4),
    (b: Buffer) => b.writeUInt32LE(0xffffffff, h + 8),
    (b: Buffer) => b.writeUInt32LE(0, h + 12),
    (b: Buffer) => b.fill(255, h + 20, h + 20 + b.readUInt32LE(h + 8)),
    (b: Buffer) => b.fill(0, h + 20, h + 20 + b.readUInt32LE(h + 8)),
    (b: Buffer) =>
      b.fill(
        0,
        h + 20 + b.readUInt32LE(h + 8),
        block + input.readUInt32LE(block - 4),
      ),
  ]) {
    const b = Buffer.from(input);
    mutate(b);
    await expect(parse(b)).rejects.toThrow(/PIZ/);
  }
});

it("reads mixed HALF, FLOAT and auxiliary UINT PXR24 planes across a partial scanline block", async () => {
  const reference = await parse(fixture("mixed-none"));
  const actual = await parse(fixture("mixed-pxr24"));
  expect(actual).toEqual(reference);
});

it.each(["b44", "b44a"])(
  "decodes %s half tiles, perceptually linear samples and raw channels",
  async (codec) => {
    const expected = await parse(fixture("tiles-reference"));
    expect(await parse(fixture("tiles-" + codec))).toEqual(expected);
  },
);

it("rejects incomplete B44 channels, invalid tile shifts and trailing tile data", async () => {
  const file = fixture("tiles-b44");
  const start = Number(file.readBigUInt64LE(fields(file).table));
  const size = file.readUInt32LE(start + 4);
  const floatBytes = 21 * 32 * 4;
  for (const length of [
    floatBytes - 1,
    floatBytes + 2,
    floatBytes + 13,
    size - 1,
  ]) {
    const changed = Buffer.from(file);
    changed.writeUInt32LE(length, start + 4);
    await expect(parse(changed)).rejects.toThrow(/B44/);
  }
  const next = start + 8 + size;
  const extra = Buffer.concat([
    file.subarray(0, next),
    Buffer.alloc(1),
    file.subarray(next),
  ]);
  extra.writeUInt32LE(size + 1, start + 4);
  extra.writeBigUInt64LE(BigInt(next + 1), fields(file).table + 8);
  await expect(parse(extra)).rejects.toThrow(/Trailing bytes in OpenEXR B44/);
  const shift = Buffer.from(file);
  shift[start + 8 + floatBytes + 2] = 0xff;
  await expect(parse(shift)).rejects.toThrow(/B44 tile/);
});

it.each(["zip", "piz", "b44a"])(
  "reads %s tiles at nonzero origins and partial right and bottom edges",
  async (codec) => {
    const a = await parse(fixture("tiled-" + codec));
    expect(a.dataWindow).toEqual([-5, 7, 25, 25]);
    if (codec === "b44a") {
      expect(a.data).toEqual(
        (await parse(fixture("tiled-b44-reference"))).data,
      );
      return;
    }
    for (let y = 0; y < 19; y++)
      for (let x = 0; x < 31; x++) {
        const at = 4 * ((18 - y) * 31 + x);
        expect(a.data[at]).toBe(decodeFloat16(encodeFloat16(x / 3 - y * 2)));
        expect([...a.data.subarray(at + 1, at + 4)]).toEqual([
          decodeFloat16(encodeFloat16(x * 10 + y / 16)),
          x - y / 4,
          1,
        ]);
      }
  },
);

it("rejects duplicate tile coordinates, invalid levels and overlapping tile payloads", async () => {
  const source = fixture("tiled-zip"),
    table = fields(source).table;
  const first = Number(source.readBigUInt64LE(table)),
    second = Number(source.readBigUInt64LE(table + 8));
  for (const edit of [
    (b: Buffer) => b.writeInt32LE(-1, first),
    (b: Buffer) => b.writeInt32LE(1, first + 8),
    (b: Buffer) => b.writeInt32LE(1, first + 12),
    (b: Buffer) => b.copy(b, second, first, first + 8),
    (b: Buffer) => b.writeUInt32LE(0xffffffff, first + 16),
  ]) {
    const b = Buffer.from(source);
    edit(b);
    await expect(parse(b)).rejects.toThrow();
  }
});

it.each(["u", "d"])(
  "reads the full resolution level of an odd-sized mip pyramid (%s)",
  async (rounding) => {
    expect(await parse(fixture("tiled-mip-" + rounding))).toEqual(
      await parse(fixture("tiled-b44-reference")),
    );
  },
);

it.each(["raw", "rle", "zips", "zip", "piz", "pxr24", "b44", "b44a"])(
  "reconstructs luminance, chroma and alpha from sampled %s scanlines",
  async (codec) => {
    const a = await parse(fixture("yca-" + codec));
    expect(a.dataWindow).toEqual([-4, 6, 27, 41]);
    if (codec.startsWith("b44")) {
      expect(a.data).toEqual((await parse(fixture("yca-b44-reference"))).data);
      return;
    }
    for (let y = 0; y < 36; y++)
      for (let x = 0; x < 32; x++) {
        const luminance = 1 + (x % 7) * 0.125 + (y % 5) * 0.25;
        const r = luminance * (1 + ((Math.floor(x / 2) % 4) - 2) * 0.125),
          b = luminance * (1 + ((Math.floor(y / 2) % 4) - 1) * 0.25);
        const at = 4 * ((35 - y) * 32 + x);
        expect([...a.data.subarray(at, at + 4)]).toEqual([
          r,
          Math.fround((luminance - 0.2126 * r - 0.0722 * b) / 0.7152),
          b,
          ((x + y) % 4) * 0.25,
        ]);
      }
  },
);

it.each(["piz", "pxr24"])(
  "preserves a 2×3 sample grid across %s block boundaries",
  async (codec) => {
    const a = await parse(fixture("yca-phase-" + codec));
    expect(a.dataWindow).toEqual([-6, -9, 41, 59]);
    // The PXR24 image carries Display P3 primaries and a D65 white point.
    const [wr, wg, wb] =
      codec === "piz"
        ? [0.2126, 0.7152, 0.0722]
        : [0.2289746, 0.6917385, 0.0792869];
    for (let y = 0; y < 69; y++)
      for (let x = 0; x < 48; x++) {
        const sy = Math.floor(y / 3),
          sx = Math.floor(x / 2);
        const Y = 1 + (x % 3) / 4 + (y % 5) / 8;
        const r = Y * (1 + ((sy % 7) - 3) / 8 + (sx % 3) / 16),
          b = Y * (1 + ((sy % 5) - 2) / 4);
        const i = 4 * ((68 - y) * 48 + x);
        expect(a.data[i]).toBe(r);
        expect(a.data[i + 1]).toBeCloseTo((Y - wr * r - wb * b) / wg, 5);
        expect(a.data[i + 2]).toBe(b);
        expect(a.data[i + 3]).toBe(1);
      }
  },
);
it("rejects singular primaries when reconstructing luminance and chroma", async () => {
  const source = fixture("yca-phase-pxr24");
  const at = fields(source).fields.chromaticities;
  source.fill(0, at, at + 32);
  await expect(parse(source)).rejects.toThrow(/chromaticities/);
});

it("expands all grayscale components across empty scanlines within the decoded byte budget", async () => {
  const source = fixture("gray-phase");
  const result = await parse(source, {
    maximumDecodedBytes: 6 * 6 * 16 + 6 * 9 + 4,
  });
  for (let y = 0; y < 6; y++)
    for (let x = 0; x < 6; x++) {
      const expected = 1 + 2 * Math.floor(y / 3) + Math.floor(x / 3);
      const i = 4 * ((5 - y) * 6 + x);
      expect([...result.data.subarray(i, i + 4)]).toEqual([
        expected,
        expected,
        expected,
        1,
      ]);
    }
  await expect(
    parse(source, { maximumDecodedBytes: 6 * 6 * 16 + 6 * 9 + 3 }),
  ).rejects.toThrow(/limit/);
});

it("selects scanline and partial-edge tiled parts from one OpenEXR file", async () => {
  const source = fixture("multipart-scan-tile");
  for (const part of [0, 1]) {
    const result = await parse(source, part ? { part } : undefined);
    expect([result.width, result.height]).toEqual([7, 5]);
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 7; x++) {
        const base = (y * 7 + x) / 16,
          i = ((4 - y) * 7 + x) * 4;
        expect(Array.from(result.data.subarray(i, i + 4))).toEqual(
          part ? [base + 1, base + 2, base + 3, 1] : [base, base, base, 1],
        );
      }
  }
  await expect(parse(source, { part: 2 })).rejects.toThrow(/index/);
  await expect(parse(fixture("mixed-zips"), { part: 1 })).rejects.toThrow(
    /index/,
  );
  for (const part of [-1, 0.5])
    expect(() => createExrLoader({ part })).toThrow(RangeError);
  const count = fields(source).fields.chunkCount;
  const damaged = Buffer.from(source);
  damaged.writeInt32LE(0, count);
  await expect(parse(damaged)).rejects.toThrow(/chunk count/);
});

it("follows interleaved physical chunks and validates ownership, offsets and neighboring payloads across parts", async () => {
  const source = fixture("multipart-scan-tile");
  const a = fields(source),
    b = fields(source, a.table),
    table = b.table + 1;
  const firstCount = source.readInt32LE(a.fields.chunkCount),
    total = firstCount + source.readInt32LE(b.fields.chunkCount);
  const starts = Array.from({ length: total }, (_, i) =>
    Number(source.readBigUInt64LE(table + 8 * i)),
  );
  const physical = [...starts, source.length].sort((x, y) => x - y);
  const order = Array.from({ length: total }, (_, i) => i).sort(
    (x, y) => (x % firstCount) - (y % firstCount),
  );
  const file = Buffer.from(source);
  let at = table + total * 8;
  for (const i of order) {
    const end = physical[physical.indexOf(starts[i]) + 1];
    file.writeBigUInt64LE(BigInt(at), table + i * 8);
    source.copy(file, at, starts[i], end);
    at += end - starts[i];
  }
  for (const part of [0, 1])
    expect((await parse(file, { part })).data).toEqual(
      (await parse(source, { part })).data,
    );
  const first = Number(file.readBigUInt64LE(table));
  const wrong = Buffer.from(file);
  wrong.writeInt32LE(1, first);
  await expect(parse(wrong)).rejects.toThrow(/wrong part/);
  const oversized = Buffer.from(file);
  oversized.writeUInt32LE(file.length, first + 8);
  await expect(parse(oversized)).rejects.toThrow(/overlapping/);
  const duplicate = Buffer.from(file);
  duplicate.writeBigUInt64LE(BigInt(first), table + 8);
  await expect(parse(duplicate)).rejects.toThrow(/overlap/i);
  const trimmed = Buffer.from(file);
  trimmed.writeBigUInt64LE(BigInt(file.length - 4), table);
  trimmed.writeInt32LE(0, file.length - 4);
  await expect(parse(trimmed)).rejects.toThrow(/header/);
  const wrongCount = Buffer.from(file);
  wrongCount.writeInt32LE(firstCount + 1, a.fields.chunkCount);
  await expect(parse(wrongCount)).rejects.toThrow(/chunk count/);
});

it("exports native binary16 source texels to both OpenEXR sample types", async () => {
  const data = Uint16Array.of(0x8000, 1, 0xc100, 0x3c00);
  for (const sampleType of ["half", "float"] as const) {
    const file = await exportExr(
      { width: 1, height: 1, data },
      { sampleType, compression: "none" },
    );
    const image = await createExrLoader().load(
      new Response(file),
      "sample.exr",
    );
    expect(Array.from(image.data)).toEqual([-0, 2 ** -24, -2.5, 1]);
  }
  const bits = Uint16Array.of(0x7d01, 0xfc00, 0, 0x3c00);
  const file = await exportExr(
    { width: 1, height: 1, data: bits },
    { compression: "none" },
  );
  const view = new DataView(file);
  expect(view.getUint16(file.byteLength - 2, true)).toBe(0x7d01);
});

it("preserves binary16 samples from another realm in both EXR encodings", async () => {
  const data = runInNewContext(
    "Uint16Array.of(0x8000, 1, 0xc100, 0x3c00)",
  ) as Uint16Array;
  for (const sampleType of ["half", "float"] as const) {
    const file = await exportExr({ width: 1, height: 1, data }, { sampleType });
    const image = await createExrLoader().parse(file);
    expect(Array.from(image.data)).toEqual([-0, 2 ** -24, -2.5, 1]);
  }
});

it("charges all channels across ZIP blocks even for single-channel output", async () => {
  // 9x19 over two blocks, HALF B and R, FLOAT A and G, and UINT depth.
  const bytes = fixture("mixed-zip");
  const total = 9 * 19 * (2 + 2 + 4 + 4 + 4);
  const options = { outputFormat: "r" as const, maximumChannelBytes: total };
  const reader = createExrLoader(options);
  options.maximumChannelBytes = 1;
  const source = Uint8Array.from(bytes).buffer;
  const [first, second] = await Promise.all([
    reader.parse(source),
    reader.parse(source),
  ]);
  expect(first).toEqual(second);
  expect(first.channels).toBe(1);
  expect(first.data[0]).toBe(5);
  await expect(
    parse(bytes, { outputFormat: "r", maximumChannelBytes: total - 1 }),
  ).rejects.toThrow(/maximumChannelBytes/);
  expect(() => createExrLoader({ maximumChannelBytes: 0 })).toThrow(
    /byte limit/,
  );
});

it("accounts for subsampled EXR channels and refuses oversized data windows before allocation", async () => {
  // 6x6 with one FLOAT every third row and column.
  const gray = fixture("gray-phase");
  expect((await parse(gray, { maximumChannelBytes: 16 })).width).toBe(6);
  await expect(parse(gray, { maximumChannelBytes: 15 })).rejects.toThrow(
    /maximumChannelBytes/,
  );
  const bytes = fixture("mixed-zip");
  const box = fields(bytes).fields.dataWindow;
  // 4097 x 4096 x 16 bytes exceeds the default 256 MiB aggregate cap.
  bytes.writeInt32LE(4093, box + 8);
  bytes.writeInt32LE(4102, box + 12);
  await expect(parse(bytes)).rejects.toThrow(/maximumChannelBytes/);
});
