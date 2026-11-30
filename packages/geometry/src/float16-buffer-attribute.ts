import { decodeFloat16, encodeFloat16 } from "@fourjs/core";
import {
  BufferAttribute,
  type AttributeArray,
  type AttributeRate,
  type AttributeSize,
} from "./buffer-attribute.js";

/** A named vertex or instance input backed by binary16 words. The constructor accepts packed bits; use the setters to encode floating-point values. */
export class Float16BufferAttribute extends BufferAttribute {
  override readonly isFloat16BufferAttribute = true;
  declare readonly array: Uint16Array;
  constructor(
    words: Uint16Array | readonly number[],
    itemSize: AttributeSize,
    normalized = false,
    rate: AttributeRate = "vertex",
  ) {
    super(
      words instanceof Uint16Array ? words : new Uint16Array(words),
      itemSize,
      normalized,
      rate,
    );
  }
  protected override decode(word: number): number {
    const value = decodeFloat16(word);
    return this.normalized ? value / 65535 : value;
  }
  /** Expands half-float words to shader scalars. */
  override toFloat32(
    start = 0,
    count = this.array.length - start,
  ): Float32Array {
    return Float32Array.from(this.array.subarray(start, start + count), (v) =>
      this.decode(v),
    );
  }
  /** Encodes and publishes a scalar edit using r187's saturated, truncated binary16 conversion. */
  override setComponent(index: number, component: number, value: number): this {
    const at = this.componentOffset(index, component);
    const f = Math.fround(
      Math.max(
        -65504,
        Math.min(65504, this.normalized ? Math.round(value * 65535) : value),
      ),
    );
    let bits = encodeFloat16(f);
    if (Math.abs(decodeFloat16(bits)) > Math.abs(f)) bits--;
    this.array[at] = bits;
    this.markDirty();
    return this;
  }
  /** Sets the first component. */
  setX(i: number, x: number): this {
    return this.setComponent(i, 0, x);
  }
  /** Sets the second component. */
  setY(i: number, y: number): this {
    return this.setComponent(i, 1, y);
  }
  /** Sets the third component. */
  setZ(i: number, z: number): this {
    return this.setComponent(i, 2, z);
  }
  /** Sets the fourth component. */
  setW(i: number, w: number): this {
    return this.setComponent(i, 3, w);
  }
  /** Sets the first two components. */
  setXY(i: number, x: number, y: number): this {
    this.componentOffset(i, 1);
    return this.setX(i, x).setY(i, y);
  }
  /** Sets the first three components. */
  setXYZ(i: number, x: number, y: number, z: number): this {
    this.componentOffset(i, 2);
    return this.setXY(i, x, y).setZ(i, z);
  }
  /** Sets all four components. */
  setXYZW(i: number, x: number, y: number, z: number, w: number): this {
    this.componentOffset(i, 3);
    return this.setXYZ(i, x, y, z).setW(i, w);
  }
  /** Preserves the storage encoding and external semantic when gathering packed words. */
  protected override withArray(array: AttributeArray): Float16BufferAttribute {
    const copy = new Float16BufferAttribute(
      array as Uint16Array,
      this.itemSize,
      this.normalized,
      this.rate,
    );
    copy.semantic = this.semantic;
    return copy;
  }
  /** Clones or gathers this half-float stream. */
  override clone(order?: Uint16Array | Uint32Array): Float16BufferAttribute {
    return super.clone(order) as Float16BufferAttribute;
  }
}
