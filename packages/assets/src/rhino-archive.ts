/**
 * Bounded reader for the openNURBS 3DM archive format.
 *
 * The chunk layout, typecodes and version rules follow ON_BinaryArchive in
 * openNURBS 8. Copyright (c) 1993-2026 Robert McNeel & Associates. All rights
 * reserved. openNURBS, Rhinoceros, and Rhino3D are registered trademarks of
 * Robert McNeel & Associates. The original is provided "as is" without express
 * or implied warranty. See http://www.opennurbs.org.
 */
import { rhinoError } from "./rhino-error.js";
import { inflateRhinoBuffer } from "./rhino-inflate.js";

/** Typecodes from opennurbs_3dm.h that more than one decoder module needs. */
export const TCODE_SHORT = 0x80000000;
export const TCODE_CRC = 0x8000;
export const TCODE_ANONYMOUS_CHUNK = 0x40008000;
export const TCODE_OPENNURBS_CLASS = 0x00027ffa;
export const TCODE_OPENNURBS_CLASS_UUID = 0x0002fffb;
export const TCODE_OPENNURBS_CLASS_DATA = 0x0002fffc;
export const TCODE_OPENNURBS_CLASS_USERDATA = 0x00027ffd;
export const TCODE_OPENNURBS_CLASS_USERDATA_HEADER = 0x0002fff9;
export const TCODE_OPENNURBS_CLASS_END = 0x80027fff;

export const NIL_UUID = "00000000-0000-0000-0000-000000000000";

/** ON_VersionNumberConstruct(6, 0, 2017, 8, 24, 0), when ReadBool() became strict. */
const STRICT_BOOL_VERSION = 2348836140;

/** Nested chunks permitted before a file is refused. Real models stay far below this. */
const MAXIMUM_CHUNK_DEPTH = 512;

const CRC_TABLE = /* @__PURE__ */ Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

/** ON_CRC32(): the zlib CRC, continued from an earlier result. */
export function rhinoCrc32(
  bytes: Uint8Array,
  start = 0,
  end = bytes.length,
  previous = 0,
): number {
  let crc = ~previous;
  for (let i = start; i < end; i++)
    crc = CRC_TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

/** Point or vector in model coordinates. */
export type RhinoPoint3 = [x: number, y: number, z: number];

/** Header of a chunk. Short chunks carry `value` and have no payload. */
export interface RhinoChunk {
  readonly typecode: number;
  /** Payload byte count including any CRC, or the value stored in a short chunk. */
  readonly value: number;
}

/** Major and minor version of a versioned chunk. */
export interface RhinoVersion {
  readonly major: number;
  readonly minor: number;
}

/** Identification written ahead of one item of object user data. */
export interface RhinoUserDataHeader {
  readonly classId: string;
  readonly itemId: string;
  /** Row-major transformation accumulated since the user data was attached. */
  readonly transform: readonly number[];
}

/** Versions, byte range and decoded-byte budget of an archive reader. */
export interface RhinoArchiveOptions {
  /** 2, 3, 4, 5, 50, 60, 70 and so on. Chunk lengths use 64 bits from 50. */
  readonly archiveVersion: number;
  /** Version number of the openNURBS toolkit that wrote the file, or zero. */
  readonly openNurbsVersion?: number;
  readonly start?: number;
  readonly end?: number;
  /** Charges decoded output against the caller's budget and throws when it is spent. */
  readonly reserve?: (bytes: number) => void;
  /** Decoded output bytes still available, which also bounds one decompressed buffer. */
  readonly remaining?: () => number;
}

/** CRC state of the chunk being read. Bytes of nested chunks are not covered. */
interface ChunkCrc {
  crc: number;
  from: number;
}

/**
 * Little-endian cursor confined to the current chunk. Every read past the end
 * of that chunk throws `UNTRUSTED_INPUT_REJECTED`.
 */
export class RhinoArchiveReader {
  readonly bytes: Uint8Array;
  archiveVersion: number;
  openNurbsVersion: number;
  readonly #view: DataView;
  readonly #reserve: (bytes: number) => void;
  readonly #remaining: () => number;
  #offset: number;
  #end: number;
  #depth = 0;
  #crc: ChunkCrc | undefined;

  constructor(bytes: Uint8Array, options: RhinoArchiveOptions) {
    const { start = 0, end = bytes.length } = options;
    if (!(start >= 0 && start <= end && end <= bytes.length))
      throw new RangeError("3DM reader limits must lie within its bytes.");
    this.bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.archiveVersion = options.archiveVersion;
    this.openNurbsVersion = options.openNurbsVersion ?? 0;
    this.#offset = start;
    this.#end = end;
    this.#reserve = options.reserve ?? (() => undefined);
    this.#remaining = options.remaining ?? (() => Infinity);
  }

  /** Absolute position of the next byte. */
  get offset(): number {
    return this.#offset;
  }
  /** Absolute end of the current chunk's payload, before any CRC. */
  get end(): number {
    return this.#end;
  }
  /** Unread payload bytes in the current chunk. */
  get available(): number {
    return this.#end - this.#offset;
  }

  /** Charges decoded output bytes against the loader's budget. */
  reserve(bytes: number): void {
    this.#reserve(bytes);
  }
  /** Output bytes left in the loader's budget. */
  remaining(): number {
    return this.#remaining();
  }

  /** Advances over `count` bytes and returns where they started. */
  #take(count: number): number {
    const at = this.#offset;
    if (!(count >= 0 && count <= this.#end - at))
      rhinoError("3DM data is truncated.");
    this.#offset = at + count;
    return at;
  }

  skip(count: number): void {
    this.#take(count);
  }
  /** Returns a view of the next bytes without copying them. */
  take(count: number): Uint8Array {
    const at = this.#take(count);
    return this.bytes.subarray(at, at + count);
  }

  u8(): number {
    return this.bytes[this.#take(1)];
  }
  i8(): number {
    return this.#view.getInt8(this.#take(1));
  }
  u16(): number {
    return this.#view.getUint16(this.#take(2), true);
  }
  i16(): number {
    return this.#view.getInt16(this.#take(2), true);
  }
  i32(): number {
    return this.#view.getInt32(this.#take(4), true);
  }
  u32(): number {
    return this.#view.getUint32(this.#take(4), true);
  }
  /** Reads an unsigned 64-bit integer. Values above 2^53 lose low bits. */
  u64(): number {
    const at = this.#take(8);
    return (
      this.#view.getUint32(at, true) +
      this.#view.getUint32(at + 4, true) * 0x100000000
    );
  }
  /** Returns the next unsigned 32-bit integer without consuming it. */
  peekU32(): number {
    const value = this.u32();
    this.#offset -= 4;
    return value;
  }
  f32(): number {
    return this.#view.getFloat32(this.#take(4), true);
  }
  f64(): number {
    return this.#view.getFloat64(this.#take(8), true);
  }
  f64Array(count: number): number[] {
    const at = this.#take(count * 8);
    return Array.from({ length: count }, (_, i) =>
      this.#view.getFloat64(at + i * 8, true),
    );
  }
  /** ReadBool(): old writers could store any nonzero byte. */
  bool(): boolean {
    const value = this.u8();
    if (value > 1 && this.openNurbsVersion >= STRICT_BOOL_VERSION)
      rhinoError("Invalid 3DM boolean.");
    return value !== 0;
  }
  /** Reads an identifier in canonical lowercase text form. */
  uuid(): string {
    const at = this.#take(16);
    let text = "";
    for (const i of [3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15]) {
      text += this.bytes[at + i].toString(16).padStart(2, "0");
      if (
        text.length === 8 ||
        text.length === 13 ||
        text.length === 18 ||
        text.length === 23
      )
        text += "-";
    }
    return text;
  }
  /** Reads three doubles as a point or vector. */
  point(): RhinoPoint3 {
    return [this.f64(), this.f64(), this.f64()];
  }
  vector(): RhinoPoint3 {
    return this.point();
  }
  /** ON_Color: red, green, blue and transparency bytes, where alpha 0 is opaque. */
  color(): [red: number, green: number, blue: number, alpha: number] {
    const at = this.#take(4);
    return [
      this.bytes[at],
      this.bytes[at + 1],
      this.bytes[at + 2],
      this.bytes[at + 3],
    ];
  }
  boundingBox(): { min: RhinoPoint3; max: RhinoPoint3 } {
    return { min: this.point(), max: this.point() };
  }
  /** ReadTime(): UTC second, minute, hour, day, month, year, weekday and day of the year. */
  time(): number[] {
    return Array.from({ length: 8 }, () => this.i32());
  }
  /** Reads a counted UTF-16 string whose count includes its terminator. */
  string(): string {
    const count = this.u32();
    if (count === 0) return "";
    const at = this.#take(count * 2);
    const units: string[] = [];
    for (let i = 0; i < count - 1; i += 4096) {
      const length = Math.min(4096, count - 1 - i);
      units.push(
        String.fromCharCode(
          ...Array.from({ length }, (_, n) =>
            this.#view.getUint16(at + 2 * (i + n), true),
          ),
        ),
      );
    }
    // openNURBS replaces surrogates that do not form a pair.
    return units.join("").replace(/\p{Surrogate}/gu, "\ufffd");
  }

  /** Reads an element count and refuses one its own chunk cannot hold. */
  count(minimumElementBytes = 1): number {
    const count = this.i32();
    if (count < 0 || count * minimumElementBytes > this.available)
      rhinoError("3DM array count exceeds its data.");
    return count;
  }

  /** ReadChunkVersion(): two four-bit numbers packed in one byte. */
  packedVersion(): RhinoVersion {
    const value = this.u8();
    return { major: value >> 4, minor: value & 15 };
  }

  #header(): RhinoChunk {
    const typecode = this.u32();
    const short = typecode >= TCODE_SHORT;
    if (this.archiveVersion < 50)
      // Only a few short chunks hold unsigned values, and callers convert those.
      return { typecode, value: short ? this.i32() : this.u32() };
    const at = this.#take(8);
    const value =
      this.#view.getInt32(at + 4, true) * 0x100000000 +
      this.#view.getUint32(at, true);
    return { typecode, value };
  }

  /** Returns the next chunk header without consuming it, or undefined at the end of the data. */
  peekChunk(): RhinoChunk | undefined {
    const at = this.#offset;
    if (this.available < (this.archiveVersion < 50 ? 8 : 12)) return;
    const header = this.#header();
    this.#offset = at;
    return header;
  }

  /**
   * Reads a chunk header, confines the reader to the payload while `read` runs,
   * and resumes after the chunk no matter how much `read` consumed or whether it
   * threw. A chunk that was read completely must match its CRC. Pass `undefined`
   * to accept any typecode. The body of a short chunk is empty.
   */
  chunk<T>(typecode: number | undefined, read: (chunk: RhinoChunk) => T): T {
    const outerEnd = this.#end,
      outer = this.#crc,
      at = this.#offset;
    const header = this.#header();
    if (typecode !== undefined && header.typecode !== typecode) {
      this.#offset = at;
      rhinoError("Unexpected 3DM chunk.");
    }
    if (this.#depth >= MAXIMUM_CHUNK_DEPTH)
      rhinoError("3DM chunks are nested too deeply.");
    const start = this.#offset;
    const length = header.typecode >= TCODE_SHORT ? 0 : header.value;
    if (!(length >= 0 && length <= outerEnd - start))
      rhinoError("3DM chunk exceeds its container.");
    const checked =
      header.typecode < TCODE_SHORT && (header.typecode & TCODE_CRC) !== 0;
    if (checked && length < 4) rhinoError("3DM chunk has no checksum.");
    // The parent's CRC covers its own bytes and stops at this header.
    if (outer) outer.crc = rhinoCrc32(this.bytes, outer.from, at, outer.crc);
    const next = start + length,
      end = checked ? next - 4 : next;
    const own: ChunkCrc | undefined = checked
      ? { crc: 0, from: start }
      : undefined;
    this.#end = end;
    this.#crc = own;
    this.#depth++;
    try {
      const result = read(header);
      if (own && this.#offset === end) {
        const crc = rhinoCrc32(this.bytes, own.from, end, own.crc);
        if (crc !== this.#view.getUint32(end, true))
          rhinoError("3DM chunk failed its checksum.");
      }
      return result;
    } finally {
      this.#depth--;
      this.#offset = next;
      this.#end = outerEnd;
      this.#crc = outer;
      if (outer) outer.from = next;
    }
  }

  /** Runs `read` and then returns to the current position. */
  lookAhead<T>(read: () => T): T {
    const at = this.#offset,
      crc = this.#crc && { ...this.#crc };
    try {
      return read();
    } finally {
      this.#offset = at;
      this.#crc = crc;
    }
  }

  /** Skips one chunk of any type and returns its header. */
  skipChunk(): RhinoChunk {
    return this.chunk(undefined, (header) => header);
  }

  /** BeginRead3dmChunk(typecode, &major, &minor): a chunk that starts with 32-bit version numbers. */
  versionedChunk<T>(typecode: number, read: (version: RhinoVersion) => T): T {
    return this.chunk(typecode, () => {
      const major = this.i32(),
        minor = this.i32();
      if (major < 1 || minor < 0) rhinoError("Invalid 3DM chunk version.");
      return read({ major, minor });
    });
  }
  /** Reads a TCODE_ANONYMOUS_CHUNK that starts with 32-bit version numbers. */
  anonymousChunk<T>(read: (version: RhinoVersion) => T): T {
    return this.versionedChunk(TCODE_ANONYMOUS_CHUNK, read);
  }

  /**
   * ReadObject(): enters one class record and calls `read` with the reader at
   * the start of the class data. Returns undefined for the nil record written in
   * place of a null pointer. User data is skipped unless `userData` is given; it
   * runs after `read`, positioned inside each item's anonymous chunk.
   */
  object<T>(
    read: (classId: string) => T,
    userData?: (header: RhinoUserDataHeader) => void,
  ): T | undefined {
    return this.chunk(TCODE_OPENNURBS_CLASS, () => {
      const classId = this.chunk(TCODE_OPENNURBS_CLASS_UUID, () => this.uuid());
      if (classId === NIL_UUID) return;
      const result = this.chunk(TCODE_OPENNURBS_CLASS_DATA, () =>
        read(classId),
      );
      if (userData)
        while (this.available > 0) {
          const next = this.peekChunk();
          if (!next || next.typecode === TCODE_OPENNURBS_CLASS_END) break;
          if (next.typecode === TCODE_OPENNURBS_CLASS_USERDATA)
            this.userData(userData);
          else this.skipChunk();
        }
      return result;
    });
  }

  /** ReadObjectUserData(): one user data chunk, positioned inside its payload for `read`. */
  userData(read: (header: RhinoUserDataHeader) => void): void {
    this.chunk(TCODE_OPENNURBS_CLASS_USERDATA, () => {
      const { major, minor } = this.packedVersion();
      if (major !== 1 && major !== 2) return;
      let archiveVersion = 0,
        openNurbsVersion = 0;
      const readHeader = (): RhinoUserDataHeader => {
        const classId = this.uuid(),
          itemId = this.uuid();
        this.skip(4);
        const transform = this.f64Array(16);
        if (major === 2 && minor >= 1) {
          this.skip(16);
          if (minor >= 2) {
            this.bool();
            archiveVersion = this.i32();
            openNurbsVersion = this.u32();
          }
        }
        return { classId, itemId, transform };
      };
      const header =
        major === 2
          ? this.chunk(TCODE_OPENNURBS_CLASS_USERDATA_HEADER, readHeader)
          : readHeader();
      const outer = [this.archiveVersion, this.openNurbsVersion] as const;
      try {
        this.chunk(TCODE_ANONYMOUS_CHUNK, () => {
          // User data keeps the layout of the archive that first stored it.
          if (archiveVersion && openNurbsVersion) {
            this.archiveVersion = archiveVersion;
            this.openNurbsVersion = openNurbsVersion;
          } else if (this.archiveVersion >= 50) this.archiveVersion = 5;
          read(header);
        });
      } finally {
        [this.archiveVersion, this.openNurbsVersion] = outer;
      }
    });
  }

  /**
   * ReadCompressedBufferSize() and ReadCompressedBuffer(): a byte buffer stored
   * plain or as one zlib stream. The result is a view of the file when it was
   * stored plain. `expectedBytes`, when given, must equal the stored size and is
   * checked before anything is allocated. A buffer must fit the remaining
   * budget unless the caller `charged` the output it decodes into beforehand.
   */
  compressedBuffer(expectedBytes?: number, charged = false): Uint8Array {
    const size = this.u32();
    if (expectedBytes !== undefined && size !== expectedBytes)
      rhinoError("3DM buffer has an unexpected size.");
    if (size === 0) return new Uint8Array(0);
    if (!charged && size > this.#remaining())
      rhinoError("3DM exceeds maximumDecodedBytes.");
    const crc = this.u32(),
      method = this.u8();
    let data: Uint8Array;
    if (method === 0) data = this.take(size);
    else if (method === 1)
      data = inflateRhinoBuffer(
        this.chunk(TCODE_ANONYMOUS_CHUNK, () => this.take(this.available)),
        size,
      );
    else rhinoError("Unknown 3DM buffer compression.");
    if (rhinoCrc32(data) !== crc) rhinoError("3DM buffer failed its checksum.");
    return data;
  }

  /** Skips a compressed buffer without expanding it and returns its decoded size. */
  skipCompressedBuffer(): number {
    const size = this.u32();
    if (size > 0) {
      this.skip(4);
      const method = this.u8();
      if (method === 0) this.skip(size);
      else if (method === 1) this.chunk(TCODE_ANONYMOUS_CHUNK, () => undefined);
      else rhinoError("Unknown 3DM buffer compression.");
    }
    return size;
  }
}
