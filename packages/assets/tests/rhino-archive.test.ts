import { deflateSync } from "node:zlib";
import { expect, it } from "vitest";
import {
  RhinoArchiveReader,
  TCODE_ANONYMOUS_CHUNK,
  TCODE_OPENNURBS_CLASS_USERDATA,
  rhinoCrc32,
} from "../src/rhino-archive.js";
import { inflateRhinoBuffer } from "../src/rhino-inflate.js";
import { bytes, chunk, u32 } from "./rhino-writer.js";

const open = (data: Uint8Array, archiveVersion = 4, remaining = Infinity) =>
  new RhinoArchiveReader(data, { archiveVersion, remaining: () => remaining });

it("reads little-endian scalars and refuses to pass its limits", () => {
  const data = new Uint8Array(60);
  const view = new DataView(data.buffer);
  view.setInt8(0, -5);
  view.setInt16(1, -300, true);
  view.setUint32(3, 0xfedcba98, true);
  view.setFloat32(7, 0.5, true);
  view.setFloat64(11, -1.25, true);
  view.setUint32(19, 7, true);
  view.setUint32(23, 2, true);
  data.set(
    [0x33, 0x22, 0x11, 0, 0x55, 0x44, 0x77, 0x66, 8, 9, 10, 11, 12, 13, 14, 15],
    27,
  );
  view.setUint32(43, 4, true);
  for (const [i, unit] of [0x41, 0xd800, 0x42].entries())
    view.setUint16(47 + 2 * i, unit, true);
  const reader = open(data);
  expect([
    reader.i8(),
    reader.i16(),
    reader.u32(),
    reader.f32(),
    reader.f64(),
  ]).toEqual([-5, -300, 0xfedcba98, 0.5, -1.25]);
  expect(reader.u64()).toBe(2 * 2 ** 32 + 7);
  expect(reader.uuid()).toBe("00112233-4455-6677-0809-0a0b0c0d0e0f");
  expect(reader.string()).toBe("A\ufffdB");
  expect(reader.available).toBe(5);
  expect(() => reader.f64()).toThrow(/truncated/);
  expect(() => reader.skip(-1)).toThrow(/truncated/);
  expect(open(u32(0x7fffffff)).available).toBe(4);
  expect(() => open(u32(0x7fffffff)).count(8)).toThrow(/count/);
  expect(() => open(u32(0xffffffff)).count()).toThrow(/count/);
});

it("confines nested chunks, resumes after partial reads and checks complete ones", () => {
  for (const [version, wide] of [
    [4, false],
    [50, true],
  ] as const) {
    const inner = chunk(TCODE_ANONYMOUS_CHUNK, bytes(u32(1, 3), [9]), wide);
    // The outer CRC covers only its own bytes, on either side of the inner chunk.
    const crc = rhinoCrc32(Uint8Array.of(1, 2));
    const file = bytes(
      chunk(0x8001, bytes([1], inner, [2]), wide, crc),
      u32(77),
    );
    const reader = open(file, version);
    reader.chunk(0x8001, () => {
      expect(reader.u8()).toBe(1);
      expect(reader.anonymousChunk((v) => [v.minor, reader.u8()])).toEqual([
        3, 9,
      ]);
      expect(reader.u8()).toBe(2);
      expect(() => reader.u8()).toThrow(/truncated/);
    });
    expect(reader.u32()).toBe(77);
    const partial = open(file, version);
    expect(() => partial.chunk(0x8001, () => partial.skip(4096))).toThrow();
    expect(partial.u32()).toBe(77);
    const damaged = file.slice();
    damaged[wide ? 12 : 8] ^= 1;
    const read = open(damaged, version);
    expect(() =>
      read.chunk(0x8001, () => {
        read.u8();
        read.skipChunk();
        read.u8();
      }),
    ).toThrow(/checksum/);
    expect(() => open(file, version).chunk(5, () => 0)).toThrow(/Unexpected/);
    expect(() => open(file.subarray(0, 20), version).skipChunk()).toThrow(
      /container/,
    );
  }
  const nested = Array.from({ length: 600 }).reduce<Uint8Array>(
    (data) => chunk(0x10, data),
    new Uint8Array(0),
  );
  const reader = open(nested);
  const descend = (): void => reader.chunk(0x10, descend);
  expect(descend).toThrow(/deeply/);
});

it("reads class records and restores the version around user data", () => {
  const id = Uint8Array.from({ length: 16 }, (_, i) => i + 1);
  const header = bytes(
    id,
    id,
    u32(1),
    new Uint8Array(128),
    new Uint8Array(16),
    [0],
    u32(5, 200910180),
  );
  const user = chunk(
    TCODE_OPENNURBS_CLASS_USERDATA,
    bytes(
      [0x22],
      chunk(0x2fff9, header, true),
      chunk(TCODE_ANONYMOUS_CHUNK, u32(42), true),
    ),
    true,
  );
  const record = chunk(
    0x27ffa,
    bytes(
      chunk(0x2fffb, id, true),
      chunk(0x2fffc, u32(5), true),
      user,
      u32(0x80027fff, 0, 0),
    ),
    true,
  );
  const reader = open(record, 70);
  const seen: number[] = [];
  expect(
    reader.object(
      (classId) => [classId, reader.u32()],
      () => seen.push(reader.archiveVersion, reader.u32()),
    ),
  ).toEqual(["04030201-0605-0807-090a-0b0c0d0e0f10", 5]);
  expect(seen).toEqual([5, 42]);
  expect(reader.archiveVersion).toBe(70);
  const nil = chunk(0x27ffa, chunk(0x2fffb, new Uint8Array(16)));
  expect(open(nil).object(() => 1)).toBeUndefined();
});

it("expands compressed buffers within their declared size and the caller's limit", () => {
  let seed = 1;
  const noise = () => (seed = (seed * 48271) % 2147483647) & 255;
  const samples = [
    Uint8Array.from({ length: 70000 }, noise),
    Uint8Array.from({ length: 70000 }, (_, i) => (i >> 7) ^ (noise() & 3)),
    new Uint8Array(40000),
    new Uint8Array(0),
  ];
  for (const data of samples)
    for (const options of [
      {},
      { level: 0 },
      { strategy: 4 },
      { memLevel: 1 },
      { level: 1 },
    ]) {
      const packed = deflateSync(data, options);
      expect(inflateRhinoBuffer(packed, data.length)).toEqual(data);
      expect(() => inflateRhinoBuffer(packed, data.length + 1)).toThrow();
      if (data.length)
        expect(() => inflateRhinoBuffer(packed, data.length - 1)).toThrow();
    }
  const data = samples[1],
    packed = deflateSync(data);
  const stored = bytes(u32(data.length, rhinoCrc32(data)), [0], data);
  const buffer = bytes(
    u32(data.length, rhinoCrc32(data)),
    [1],
    chunk(TCODE_ANONYMOUS_CHUNK, packed),
    [8],
  );
  for (const file of [stored, buffer])
    expect(open(file).compressedBuffer(data.length)).toEqual(data);
  const skipped = open(buffer);
  expect(skipped.skipCompressedBuffer()).toBe(data.length);
  expect(skipped.u8()).toBe(8);
  expect(() => open(buffer).compressedBuffer(5)).toThrow(/size/);
  expect(() => open(buffer, 4, 69999).compressedBuffer()).toThrow(
    /maximumDecodedBytes/,
  );
  const huge = buffer.slice();
  huge.set(u32(0xfffffff0));
  expect(() => open(huge).compressedBuffer()).toThrow(/impossible/);
  // Keep a full-size checksum failure and truncation, where most of the
  // 70,000-byte buffer is decoded before the error is found.
  const badChecksum = Uint8Array.from(packed);
  badChecksum[badChecksum.length - 1] ^= 1;
  expect(() => inflateRhinoBuffer(badChecksum, data.length)).toThrow(
    /checksum/,
  );
  expect(() =>
    inflateRhinoBuffer(packed.subarray(0, packed.length - 1), data.length),
  ).toThrow(/3DM/);

  // Decompressing the full 70,000-byte buffer 800 times is slow under coverage.
  // Use a prefix for the repeated damage checks; it still spans more than one
  // 5,552-byte Adler-32 interval and exercises the same compressed-block types.
  const small = data.subarray(0, 8192);
  for (const [options, type] of [
    [{}, 2],
    [{ level: 0 }, 0],
    [{ strategy: 4 }, 1],
  ] as const) {
    const encoded = deflateSync(small, options);
    expect((encoded[2] >> 1) & 3).toBe(type);
    expect(inflateRhinoBuffer(encoded, small.length)).toEqual(small);
  }
  const smallPacked = deflateSync(small);
  for (let n = 0; n < 400; n++) {
    const damaged = Uint8Array.from(smallPacked);
    damaged[(n * 131) % smallPacked.length] ^= 1 << (n & 7);
    expect(() => inflateRhinoBuffer(damaged, small.length)).toThrow(/3DM/);
    expect(() =>
      inflateRhinoBuffer(
        smallPacked.subarray(0, (n * 97) % smallPacked.length),
        small.length,
      ),
    ).toThrow(/3DM/);
  }
});

it("refuses deflate streams that zlib never writes", () => {
  /** Packs bits, first bit lowest, behind a zlib header. */
  const stream = (bits: string) => {
    const body = bits.replaceAll(" ", "").match(/.{1,8}/g)!;
    const values = body.map((b) => parseInt(b.split("").reverse().join(""), 2));
    return Uint8Array.of(0x78, 1, ...values, 0, 0, 0, 0, 0, 0, 0, 0);
  };
  // A dynamic block with 257 literals and one distance whose code length table
  // gives one bit to `symbol` and to zero.
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1];
  const dynamic = (symbol: number) =>
    `1 01 00000 00000 1111 ${[...ORDER, 15]
      .map((s) => (s === symbol || s === 0 ? "100" : "000"))
      .join("")}`;
  for (const [bits, message] of [
    // Dynamic blocks allow at most 286 literal and 30 distance codes.
    [`1 01 01111 00000 0000`, /table size/],
    [`1 01 00000 01111 0000`, /table size/],
    // Nothing precedes the first repeat.
    [`${dynamic(16)} 1 00`, /repeat/],
    // Two runs of 138 zeros for 258 lengths, and then exactly 258 zeros.
    [`${dynamic(18)} 1 1111111 1 1111111`, /repeat/],
    [`${dynamic(18)} 1 1111111 1 1011011`, /no end code/],
    // Symbol 286 of the fixed code.
    ["1 10 11000110", /deflate length/],
    ["0 10 0000000".repeat(20), /too many blocks/],
  ] as const)
    expect(() => inflateRhinoBuffer(stream(bits), 4)).toThrow(message);
});

it("refuses unknown buffer compression and limits outside its bytes", () => {
  const unknown = bytes(u32(4, 0), [2], u32(0));
  expect(() => open(unknown).compressedBuffer()).toThrow(/Unknown/);
  expect(() => open(unknown).skipCompressedBuffer()).toThrow(/Unknown/);
  for (const [start, end] of [
    [0, 5],
    [3, 2],
    [-1, 4],
  ])
    expect(
      () =>
        new RhinoArchiveReader(new Uint8Array(4), {
          archiveVersion: 8,
          start,
          end,
        }),
    ).toThrow(RangeError);
});
