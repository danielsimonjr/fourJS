import { deflateSync } from "node:zlib";
import { expect, it } from "vitest";
import {
  RhinoArchiveReader,
  TCODE_ANONYMOUS_CHUNK,
  TCODE_OPENNURBS_CLASS_USERDATA,
  rhinoCrc32,
} from "../src/rhino-archive.js";
import { inflateRhinoBuffer } from "../src/rhino-inflate.js";

const bytes = (...parts: (Uint8Array | readonly number[])[]) =>
  Uint8Array.from(parts.flatMap((p) => [...p]));
const u32 = (...values: number[]) =>
  new Uint8Array(Uint32Array.from(values).buffer);
/** Encodes one chunk whose CRC covers `body` unless another checksum is given. */
function chunk(typecode: number, body: Uint8Array, wide = false, crc?: number) {
  const tail = typecode & 0x8000 ? u32(crc ?? rhinoCrc32(body)) : [];
  const length = body.length + tail.length;
  return bytes(u32(typecode, ...(wide ? [length, 0] : [length])), body, tail);
}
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
  for (let n = 0; n < 400; n++) {
    const damaged = Uint8Array.from(packed);
    damaged[(n * 131) % packed.length] ^= 1 << (n & 7);
    expect(() => inflateRhinoBuffer(damaged, data.length)).toThrow(/3DM/);
    expect(() =>
      inflateRhinoBuffer(
        packed.subarray(0, (n * 97) % packed.length),
        data.length,
      ),
    ).toThrow(/3DM/);
  }
});
