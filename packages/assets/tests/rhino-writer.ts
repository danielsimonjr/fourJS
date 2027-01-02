import { rhinoCrc32 } from "../src/rhino-archive.js";

/** Builds small 3DM archives by hand, for records that no current tool writes. */
export type Part = Uint8Array | readonly number[];

export function bytes(...parts: Part[]) {
  const result = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
export const u32 = (...values: number[]) =>
  new Uint8Array(Uint32Array.from(values).buffer);
export const f64 = (...values: number[]) =>
  new Uint8Array(Float64Array.from(values).buffer);
export const string = (text: string) =>
  text
    ? bytes(
        u32(text.length + 1),
        ...Array.from(`${text}\0`, (c) => [
          c.charCodeAt(0) & 255,
          c.charCodeAt(0) >> 8,
        ]),
      )
    : u32(0);
export function uuid(text: string): Uint8Array {
  const hex = Buffer.from(text.replaceAll("-", ""), "hex");
  const order = [3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15];
  return Uint8Array.from(order, (i) => hex[i]);
}
/** Encodes one chunk whose CRC covers `body` unless another checksum is given. */
export function chunk(
  typecode: number,
  body: Uint8Array,
  wide = false,
  crc?: number,
) {
  const tail = typecode & 0x8000 ? u32(crc ?? rhinoCrc32(body)) : [];
  const length = body.length + tail.length;
  return bytes(u32(typecode, ...(wide ? [length, 0] : [length])), body, tail);
}
/** ReadObject(): one class record of an archive with 32-bit lengths. */
export function object(classId: string, ...data: (Part | { nested: Part })[]) {
  // The CRC of a chunk does not cover chunks nested inside it.
  const own = data.filter((part): part is Part => !("nested" in part));
  const all = data.map((part) => ("nested" in part ? part.nested : part));
  return chunk(
    0x27ffa,
    bytes(
      chunk(0x2fffb, uuid(classId)),
      chunk(
        0x2fffc,
        bytes(...all),
        false,
        own.length === all.length ? undefined : rhinoCrc32(bytes(...own)),
      ),
      u32(0x80027fff, 0),
    ),
  );
}

export interface LegacyAttributes {
  id?: string;
  name?: string;
  layer?: number;
  material?: number;
  mode?: number;
  colorSource?: number;
  materialSource?: number;
}
const NIL = "00000000-0000-0000-0000-000000000000";
/** ON_3dmObjectAttributes in its first version. */
export const legacyAttributes = (a: LegacyAttributes = {}) =>
  bytes(
    [0x10],
    uuid(a.id ?? NIL),
    u32(a.layer ?? 0, a.material ?? 0xffffffff),
    [1, 2, 3, 0],
    new Uint8Array(20),
    u32(1),
    [a.mode ?? 0, a.colorSource ?? 0, 0, a.materialSource ?? 0],
    string(a.name ?? ""),
    string(""),
  );
export const objectRecord = (record: Uint8Array, attributes?: Uint8Array) =>
  chunk(
    0x20008070,
    bytes(
      u32(0x82000071, 0),
      record,
      attributes ? chunk(0x02008072, attributes) : [],
      u32(0x8200007f, 0),
    ),
    false,
    0,
  );
export const lightRecord = (record: Uint8Array, attributes: Uint8Array) =>
  chunk(
    0x20008060,
    bytes(record, chunk(0x02008061, attributes), u32(0x8200006f, 0)),
    false,
    0,
  );
const TABLES = {
  properties: 0x10000014,
  materials: 0x10000010,
  layers: 0x10000011,
  lights: 0x10000012,
  definitions: 0x10000021,
  objects: 0x10000013,
};
/** A complete archive with the given table records. */
export function archive(
  tables: Partial<Record<keyof typeof TABLES, Uint8Array[]>>,
  version = "2",
): ArrayBuffer {
  const text = `3D Geometry File Format ${version.padStart(8)}`;
  return bytes(
    Buffer.from(text, "latin1"),
    chunk(1, new Uint8Array(4)),
    ...Object.entries(TABLES).map(([name, typecode]) => {
      const records = tables[name as keyof typeof TABLES];
      if (!records) return [];
      return chunk(typecode, bytes(...records, u32(0xffffffff, 0)));
    }),
    chunk(0x7fff, u32(0)),
  ).buffer;
}
