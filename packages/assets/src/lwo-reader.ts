import { modelError } from "./model-package.js";
const fail = (s: string): never => modelError("lwo", s);
/** Reads big-endian LightWave records within a bounded region of the source buffer. */
export class LwoReader {
  at: number;
  constructor(
    readonly v: DataView,
    start: number,
    readonly end: number,
  ) {
    this.at = start;
  }
  take(n: number) {
    const p = this.at;
    if (n > this.end - p) fail("Truncated LightWave record.");
    this.at += n;
    return p;
  }
  u16() {
    return this.v.getUint16(this.take(2));
  }
  u32() {
    return this.v.getUint32(this.take(4));
  }
  float() {
    const n = this.v.getFloat32(this.take(4));
    if (!Number.isFinite(n)) fail("Invalid LightWave coordinate.");
    return n;
  }
  vx() {
    const first = this.u16();
    return first >= 0xff00 ? (first & 255) * 65536 + this.u16() : first;
  }
  tag() {
    const p = this.take(4);
    return String.fromCharCode(
      ...new Uint8Array(this.v.buffer, this.v.byteOffset + p, 4),
    );
  }
  str() {
    const p = this.at;
    while (this.v.getUint8(this.take(1)) !== 0) {}
    const n = this.at - p - 1;
    if (!(n % 2)) this.take(1);
    return new TextDecoder("utf-8").decode(
      new Uint8Array(this.v.buffer, this.v.byteOffset + p, n),
    );
  }
  double() {
    const value = this.v.getFloat64(this.take(8));
    if (!Number.isFinite(value)) fail("Invalid LightWave surface value.");
    return value;
  }
  *records(): Generator<[string, LwoReader]> {
    while (this.at < this.end) {
      const tag = this.tag(),
        value = this.block(this.u32());
      yield [tag === "FORM" ? "FORM " + value.tag() : tag, value];
    }
  }
  block(n: number) {
    const p = this.take(n);
    if (n % 2) this.take(1);
    return new LwoReader(this.v, p, p + n);
  }
}
