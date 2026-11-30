import { ModelBudget, modelError } from "./model-package.js";

/** Raises a USD-format decode error for a malformed crate field or stream. */
export function crateError(detail: string): never {
  return modelError("usd", "Invalid USDC " + detail + ".");
}

/** Section-bounded, little-endian reader. All counts and offsets must be exact JS integers. */
export class CrateReader {
  readonly view: DataView;
  at = 0;
  constructor(
    readonly bytes: Uint8Array,
    readonly budget: ModelBudget,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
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
  wide(signed = false) {
    const at = this.take(8),
      value = Number(
        signed
          ? this.view.getBigInt64(at, true)
          : this.view.getBigUint64(at, true),
      );
    if (!Number.isSafeInteger(value)) crateError("64-bit value");
    return value;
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
    let previous = 0;
    for (let i = 0; i < count; i++) {
      const width = (widths[i >> 2] >> ((i % 4) * 2)) & 3;
      const delta =
        width === 0
          ? common
          : width === 1
            ? r.view.getInt8(r.take(1))
            : width === 2
              ? r.view.getInt16(r.take(2), true)
              : r.i32();
      previous = (previous + delta) | 0;
      result[i] = previous;
    }
    if (r.at !== packed.length) crateError("integer stream length");
    return result;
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
