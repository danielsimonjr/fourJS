import { decodeFloat16 } from "@fourjs/core";
import {
  BufferAttribute as NativeAttribute,
  Float16BufferAttribute as NativeHalf,
  type AttributeArray,
  type AttributeSize,
  type AttributeRate,
  type WebglBufferUsage,
} from "@fourjs/geometry";

type Values = ArrayLike<number> | ArrayBuffer | number;
type StorageConstructor<T extends AttributeArray> = {
  new (length: number): T;
  new (values: ArrayLike<number> | ArrayBuffer): T;
};

/** Packed attribute with Three's component setters and native decoding rules. */
export class BufferAttribute<
  T extends AttributeArray = AttributeArray,
> extends NativeAttribute {
  declare readonly array: T;
  readonly isBufferAttribute = true;
  // Clamped editing needs its own byte view, but keeps the same public
  // BufferAttribute identity. Other subclasses use ordinary prototype checks.
  static [Symbol.hasInstance](value: unknown): boolean {
    return (
      super[Symbol.hasInstance](value) ||
      (this === BufferAttribute && value instanceof Uint8ClampedBufferAttribute)
    );
  }
  name = "";
  gpuType = 1015;
  constructor(
    array: T,
    itemSize: AttributeSize,
    normalized = false,
    rate: AttributeRate = "vertex",
    usage?: WebglBufferUsage,
  ) {
    super(array, itemSize, normalized, rate, usage);
  }
  get native(): NativeAttribute {
    return this;
  }
  get usage() {
    return this.webglUsage ?? 35044;
  }
  setX(i: number, x: number) {
    return this.setComponent(i, 0, x);
  }
  setY(i: number, y: number) {
    return this.setComponent(i, 1, y);
  }
  setZ(i: number, z: number) {
    return this.setComponent(i, 2, z);
  }
  setW(i: number, w: number) {
    return this.setComponent(i, 3, w);
  }
  setXY(i: number, x: number, y: number) {
    return this.setX(i, x).setY(i, y);
  }
  setXYZ(i: number, x: number, y: number, z: number) {
    return this.setXY(i, x, y).setZ(i, z);
  }
  setXYZW(i: number, x: number, y: number, z: number, w: number) {
    return this.setXYZ(i, x, y, z).setW(i, w);
  }
  set(values: ArrayLike<number>, offset = 0) {
    this.array.set(values, offset);
    return this;
  }
  protected override withArray(values: AttributeArray): this {
    const Constructor = this.constructor as typeof BufferAttribute;
    return new Constructor(
      values,
      this.itemSize,
      this.normalized,
      this.rate,
      this.webglUsage,
    ) as this;
  }
  override clone(order?: Uint16Array | Uint32Array): this {
    const copy = super.clone(order);
    copy.name = this.name;
    copy.gpuType = this.gpuType;
    copy.semantic = this.semantic;
    return copy;
  }
  toJSON() {
    return {
      itemSize: this.itemSize,
      type: this.array.constructor.name,
      array: Array.from(this.array),
      normalized: this.normalized,
      name: this.name,
      usage: this.usage,
      gpuType: this.gpuType,
    };
  }
}

interface TypedConstructor<T extends AttributeArray> {
  new (
    values: Values,
    itemSize: AttributeSize,
    normalized?: boolean,
    rate?: AttributeRate,
    usage?: WebglBufferUsage,
  ): BufferAttribute<T>;
}
function typed<T extends AttributeArray>(
  Type: StorageConstructor<T>,
): TypedConstructor<T> {
  const ArrayType = Type as new (input: Values) => T;
  return class extends BufferAttribute<T> {
    constructor(
      values: Values,
      itemSize: AttributeSize,
      normalized = false,
      rate: AttributeRate = "vertex",
      usage?: WebglBufferUsage,
    ) {
      super(new ArrayType(values), itemSize, normalized, rate, usage);
    }
  };
}

/** A copy with signed byte storage. */
export class Int8BufferAttribute extends /* @__PURE__ */ typed(Int8Array) {}
/** A copy with unsigned byte storage. */
export class Uint8BufferAttribute extends /* @__PURE__ */ typed(Uint8Array) {}
/** A copy with signed 16-bit storage. */
export class Int16BufferAttribute extends /* @__PURE__ */ typed(Int16Array) {}
/** A copy with unsigned 16-bit storage. */
export class Uint16BufferAttribute extends /* @__PURE__ */ typed(Uint16Array) {}
/** A copy with signed 32-bit storage. */
export class Int32BufferAttribute extends /* @__PURE__ */ typed(Int32Array) {}
/** A copy with unsigned 32-bit storage. */
export class Uint32BufferAttribute extends /* @__PURE__ */ typed(Uint32Array) {}
/** A fresh binary32 copy, including when the input already uses binary32. */
export class Float32BufferAttribute
  extends /* @__PURE__ */ typed(Float32Array) {}

/** Packed binary16 words. Component access uses floating-point values. */
export class Float16BufferAttribute extends /* @__PURE__ */ typed(Uint16Array) {
  override readonly isFloat16BufferAttribute = true;
  readonly #words = new NativeHalf(
    this.array,
    this.itemSize,
    this.normalized,
    this.rate,
  );
  override getComponent(index: number, component: number) {
    return this.#words.getComponent(index, component);
  }
  override setComponent(index: number, component: number, value: number) {
    this.#words.setComponent(index, component, value);
    this.markDirty();
    return this;
  }
  override toFloat32(start?: number, count?: number) {
    return this.#words.toFloat32(start, count);
  }
  override toJSON() {
    return { ...super.toJSON(), isFloat16BufferAttribute: true };
  }
}

const half = /* @__PURE__ */ new NativeHalf([0], 1);
/** Saturated and truncated binary16 conversion shared with native geometry. */
export class DataUtils {
  static toHalfFloat(value: number) {
    return half.setX(0, value).array[0];
  }
  static fromHalfFloat = decodeFloat16;
}

/** One authored tuple per group of mesh instances, with native instance-rate upload. */
export class InstancedBufferAttribute<
  T extends AttributeArray = AttributeArray,
> extends BufferAttribute<T> {
  readonly isInstancedBufferAttribute = true;
  #expanded?: NativeAttribute;
  #version = -1;
  constructor(
    array: T,
    itemSize: AttributeSize,
    normalized = false,
    readonly meshPerAttribute = 1,
    usage?: WebglBufferUsage,
  ) {
    super(array, itemSize, normalized, "instance", usage);
    if (!Number.isSafeInteger(meshPerAttribute) || meshPerAttribute < 1)
      throw new RangeError("Expected a positive integer instance divisor.");
  }
  override get native() {
    return this.syncInstances();
  }
  /** Attach repeated tuples even when passed directly to a native geometry. */
  override attach(...args: Parameters<NativeAttribute["attach"]>) {
    if (this.meshPerAttribute === 1) super.attach(...args);
    else this.syncInstances().attach(...args);
  }
  // Direct native geometry attachments keep the expanded stream itself.
  // Apply component edits to just their repeated slots, without expanding
  // the entire input on every setter in a loop.
  override setComponent(index: number, component: number, value: number): this {
    super.setComponent(index, component, value);
    if (this.#expanded) {
      const input = index * this.itemSize;
      for (let i = 0; i < this.meshPerAttribute; i++)
        this.#expanded.array[
          input * this.meshPerAttribute + i * this.itemSize + component
        ] = this.array[input + component];
      this.#expanded.markDirty();
      if (this.#version === this.version - 1) this.#version = this.version;
    }
    return this;
  }
  override set needsUpdate(value: boolean) {
    super.needsUpdate = value;
    if (value && this.#expanded) this.syncInstances();
  }
  /** Reuse the native stream while propagating edits to every repeated tuple. */
  syncInstances(): NativeAttribute {
    const repeat = this.meshPerAttribute;
    if (repeat === 1) return this;
    const input = this.array;
    if (input.byteLength * repeat > 64 * 1024 * 1024)
      throw new RangeError("Expanded instance attribute exceeds 64 MiB.");
    if (!this.#expanded) {
      const Type = input.constructor as new (length: number) => AttributeArray;
      this.#expanded = new NativeAttribute(
        new Type(input.length * repeat),
        this.itemSize,
        this.normalized,
        "instance",
        this.webglUsage,
      );
    }
    if (this.#version !== this.version) {
      const target = this.#expanded.array;
      let out = 0;
      for (let i = 0; i < input.length; i += this.itemSize)
        for (let j = 0; j < repeat; j++)
          for (let channel = 0; channel < this.itemSize; channel++)
            target[out++] = input[i + channel];
      this.#expanded.markDirty();
      this.#version = this.version;
    }
    return this.#expanded;
  }
  protected override withArray(values: AttributeArray): this {
    return new InstancedBufferAttribute(
      values,
      this.itemSize,
      this.normalized,
      this.meshPerAttribute,
      this.webglUsage,
    ) as this;
  }
  override toJSON() {
    return {
      ...super.toJSON(),
      isInstancedBufferAttribute: true,
      meshPerAttribute: this.meshPerAttribute,
    };
  }
}

/** A clamped CPU view sharing storage with a native unsigned byte input. */
export class Uint8ClampedBufferAttribute {
  readonly isBufferAttribute = true;
  readonly array: Uint8ClampedArray;
  readonly native: BufferAttribute<Uint8Array>;
  name = "";
  gpuType = 1015;
  constructor(
    values: Values,
    readonly itemSize: AttributeSize,
    readonly normalized = false,
    readonly rate: AttributeRate = "vertex",
    readonly webglUsage?: WebglBufferUsage,
  ) {
    const Type = Uint8ClampedArray as new (input: Values) => Uint8ClampedArray;
    this.array = new Type(values);
    this.native = new BufferAttribute(
      new Uint8Array(this.array.buffer),
      itemSize,
      normalized,
      rate,
      webglUsage,
    );
  }
  declare readonly isFloat16BufferAttribute?: false;
  get count() {
    return this.native.count;
  }
  get version() {
    return this.native.version;
  }
  get semantic() {
    return this.native.semantic;
  }
  set semantic(value: string | undefined) {
    this.native.semantic = value;
  }
  get onUpload() {
    return this.native.onUpload;
  }
  set onUpload(value: (() => void) | undefined) {
    this.native.onUpload = value;
  }
  get uploadRangesSince() {
    return this.native.uploadRangesSince;
  }
  set uploadRangesSince(value: NativeAttribute["uploadRangesSince"]) {
    this.native.uploadRangesSince = value;
  }
  get usage() {
    return this.webglUsage ?? 35044;
  }
  set needsUpdate(value: boolean) {
    this.native.needsUpdate = value;
  }
  markDirty() {
    this.native.markDirty();
  }
  attach(...args: Parameters<NativeAttribute["attach"]>) {
    this.native.attach(...args);
  }
  toFloat32(start?: number, count?: number) {
    return this.native.toFloat32(start, count);
  }
  getComponent(i: number, c: number) {
    return this.native.getComponent(i, c);
  }
  setComponent(i: number, c: number, value: number) {
    this.native.getComponent(i, c);
    this.array[i * this.itemSize + c] = this.normalized
      ? Math.round(255 * value)
      : value;
    this.markDirty();
    return this;
  }
  getX(i: number) {
    return this.getComponent(i, 0);
  }
  getY(i: number) {
    return this.getComponent(i, 1);
  }
  getZ(i: number) {
    return this.getComponent(i, 2);
  }
  getW(i: number) {
    return this.getComponent(i, 3);
  }
  setX(i: number, x: number) {
    return this.setComponent(i, 0, x);
  }
  setY(i: number, y: number) {
    return this.setComponent(i, 1, y);
  }
  setZ(i: number, z: number) {
    return this.setComponent(i, 2, z);
  }
  setW(i: number, w: number) {
    return this.setComponent(i, 3, w);
  }
  setXY(i: number, x: number, y: number) {
    return this.setX(i, x).setY(i, y);
  }
  setXYZ(i: number, x: number, y: number, z: number) {
    return this.setXY(i, x, y).setZ(i, z);
  }
  setXYZW(i: number, x: number, y: number, z: number, w: number) {
    return this.setXYZ(i, x, y, z).setW(i, w);
  }
  set(values: ArrayLike<number>, offset = 0) {
    this.array.set(values, offset);
    return this;
  }
  clone(order?: Uint16Array | Uint32Array): this {
    const copy = new Uint8ClampedBufferAttribute(
      this.native.clone(order).array,
      this.itemSize,
      this.normalized,
      this.rate,
      this.webglUsage,
    );
    copy.name = this.name;
    copy.gpuType = this.gpuType;
    copy.semantic = this.semantic;
    return copy as this;
  }
  toJSON() {
    return {
      itemSize: this.itemSize,
      type: this.array.constructor.name,
      array: Array.from(this.array),
      normalized: this.normalized,
      name: this.name,
      usage: this.usage,
      gpuType: this.gpuType,
    };
  }
}

/** Authoring inputs accepted by BufferGeometry, including CPU clamped bytes. */
export type GeometryAttribute = BufferAttribute | Uint8ClampedBufferAttribute;
