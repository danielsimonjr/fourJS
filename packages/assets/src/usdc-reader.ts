import { ModelBudget, modelError } from "./model-package.js";

/** Raises a USD-format decode error for a malformed crate field or stream. */
export function crateError(detail: string): never {
  return modelError("usd", "Invalid USDC " + detail + ".");
}

// Preserve the established number representation wherever it is exact.
function exactInteger(value: bigint): number | bigint {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
}

/** Section-bounded, little-endian reader. All counts and offsets must be exact JS integers. */
export class CrateReader {
  readonly view: DataView;
  at = 0;
  constructor(
    readonly bytes: Uint8Array,
    readonly budget: ModelBudget,
    view?: DataView,
  ) {
    this.view =
      view ?? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  take(n: number) {
    if (!Number.isSafeInteger(n) || n < 0 || n > this.bytes.length - this.at)
      crateError("byte range");
    const at = this.at;
    this.at += n;
    return at;
  }
  read(n: number) {
    const at = this.take(n);
    return this.bytes.subarray(at, at + n);
  }
  u8() {
    return this.view.getUint8(this.take(1));
  }
  u16() {
    return this.view.getUint16(this.take(2), true);
  }
  u32() {
    return this.view.getUint32(this.take(4), true);
  }
  i32() {
    return this.view.getInt32(this.take(4), true);
  }
  big(signed: boolean): bigint {
    const at = this.take(8);
    return signed
      ? this.view.getBigInt64(at, true)
      : this.view.getBigUint64(at, true);
  }
  wide(signed = false): number {
    const value = Number(this.big(signed));
    if (!Number.isSafeInteger(value)) crateError("64-bit value");
    return value;
  }
  attribute64(signed: boolean): number | bigint {
    return exactInteger(this.big(signed));
  }
  float() {
    return this.view.getFloat32(this.take(4), true);
  }
  double() {
    return this.view.getFloat64(this.take(8), true);
  }
  count(bytesPerItem: number) {
    const n = this.wide();
    this.budget.take(n * bytesPerItem);
    return n;
  }
  /** Crate integer streams store a common delta followed by two-bit width codes. */
  ints(count: number) {
    const codes = Math.ceil(count / 4);
    const packed = this.inflate(4 + codes + count * 4);
    const r = new CrateReader(packed, this.budget),
      common = r.i32(),
      widths = r.read(codes);
    this.budget.take(count * 4);
    const result = new Int32Array(count);
    const view = r.view;
    const end = packed.length;
    let at = r.at;
    let previous = 0;
    for (let i = 0; i < count; i++) {
      const width = (widths[i >> 2] >> ((i & 3) * 2)) & 3;
      let delta: number;
      if (width === 0) {
        delta = common;
      } else if (width === 1) {
        if (at + 1 > end) crateError("byte range");
        delta = view.getInt8(at);
        at += 1;
      } else if (width === 2) {
        if (at + 2 > end) crateError("byte range");
        delta = view.getInt16(at, true);
        at += 2;
      } else {
        if (at + 4 > end) crateError("byte range");
        delta = view.getInt32(at, true);
        at += 4;
      }
      previous = (previous + delta) | 0;
      result[i] = previous;
    }
    if (at !== end) crateError("integer stream length");
    return result;
  }
  /** Decodes 64-bit delta streams with modulo-64 accumulation and signed 16/32/64-bit exceptions. */
  ints64(count: number, signed: boolean): (number | bigint)[] {
    const codes = Math.ceil(count / 4),
      packed = this.inflate(8 + codes + count * 8);
    const r = new CrateReader(packed, this.budget),
      common = r.big(true),
      widths = r.read(codes);
    const values: (number | bigint)[] = [];
    let previous = 0n;
    for (let i = 0; i < count; i++) {
      const width = (widths[i >> 2] >> ((i % 4) * 2)) & 3;
      const delta =
        width === 0
          ? common
          : width === 1
            ? BigInt(r.view.getInt16(r.take(2), true))
            : width === 2
              ? BigInt(r.i32())
              : r.big(true);
      previous = signed
        ? BigInt.asIntN(64, previous + delta)
        : BigInt.asUintN(64, previous + delta);
      values.push(exactInteger(previous));
    }
    if (r.at !== packed.length) crateError("integer stream length");
    return values;
  }
  /** TfFastCompression writes a zero prefix and a single LZ4 block for sub-2-GiB inputs. */
  inflate(limit: number) {
    const compressed = this.read(this.wide());
    if (compressed[0] !== 0) crateError("LZ4 chunk header");
    this.budget.take(limit);
    const out = new Uint8Array(limit);
    let src = 1,
      dst = 0;
    function length(base: number) {
      if (base === 15) {
        let extra;
        do {
          if (src >= compressed.length) crateError("LZ4 length");
          extra = compressed[src++];
          base += extra;
        } while (extra === 255);
      }
      return base;
    }
    while (src < compressed.length) {
      const code = compressed[src++],
        literals = length(code >> 4);
      if (literals > compressed.length - src || literals > limit - dst)
        crateError("LZ4 literals");
      out.set(compressed.subarray(src, src + literals), dst);
      src += literals;
      dst += literals;
      if (src === compressed.length) break;
      if (src + 2 > compressed.length) crateError("LZ4 match offset");
      const distance = compressed[src] + 256 * compressed[src + 1];
      src += 2;
      const match = length(code & 15) + 4;
      if (distance === 0 || distance > dst || match > limit - dst)
        crateError("LZ4 match");
      for (let j = 0; j < match; j++, dst++) out[dst] = out[dst - distance];
    }
    return out.subarray(0, dst);
  }
}
