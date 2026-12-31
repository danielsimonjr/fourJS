import {
  BufferAttribute as NativeAttribute,
  InterleavedStream,
  type AttributeArray,
  type AttributeSize,
  type WebglBufferUsage,
} from "@fourjs/geometry";
import type { Matrix3, Matrix4 } from "@fourjs/math";
import {
  BufferAttribute,
  InstancedBufferAttribute,
  Uint8ClampedBufferAttribute,
} from "./attributes.js";
import {
  attributeRange,
  attributeUsage,
  type AttributeRange,
} from "./attribute-updates.js";
import { MathUtils } from "./math.js";

type Storage = AttributeArray | Uint8ClampedArray;
type BufferRecord = {
  uuid: string;
  buffer: string;
  type: string;
  stride: number;
  usage: WebglBufferUsage;
  isInstancedInterleavedBuffer?: true;
  meshPerAttribute?: number;
};

/** Shared resource tables populated by BufferGeometry.toJSON(). */
export interface InterleavedJSON {
  arrayBuffers?: Record<string, number[]>;
  interleavedBuffers?: Record<string, BufferRecord>;
}

/** Clone a set of fields together while preserving their shared storage. */
export interface InterleavedCopies {
  arrayBuffers?: Record<string, ArrayBuffer>;
  interleavedBuffers?: Record<string, InterleavedBuffer>;
}

// Distinct views with identical bounds share bytes. Never serialize bytes outside
// an authored subarray (such as another asset in the same download).
const ids = /* @__PURE__ */ new WeakMap<ArrayBufferLike, Map<string, string>>();
function storageKey(array: Storage) {
  const ranges = ids.get(array.buffer) ?? new Map<string, string>();
  ids.set(array.buffer, ranges);
  const range = array.byteOffset + ":" + array.byteLength;
  let id = ranges.get(range);
  if (!id) ranges.set(range, (id = MathUtils.generateUUID()));
  return id;
}
function snapshot(array: Storage) {
  return new Uint8Array(
    array.buffer,
    array.byteOffset,
    array.byteLength,
  ).slice().buffer;
}
function state(array: Storage, stride: number, repeat?: number) {
  const bytes =
    array instanceof Uint8ClampedArray
      ? new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
      : array;
  const stream = new InterleavedStream(
    bytes,
    stride,
    repeat === undefined ? "vertex" : "instance",
    repeat,
  );
  const plain = new NativeAttribute(bytes, 1);
  const normalized = new NativeAttribute(bytes, 1, true);
  return { array, stream, plain, normalized };
}

/** Shared vertex records. Stride, offset and upload ranges count components. */
export class InterleavedBuffer<T extends Storage = Storage> {
  readonly isInterleavedBuffer = true;
  readonly uuid = MathUtils.generateUUID();
  readonly updateRanges: AttributeRange[] = [];
  #state: ReturnType<typeof state>;
  #usage?: WebglBufferUsage;
  #revision = 0;
  constructor(array: T, stride: number, repeat?: number) {
    this.#state = state(array, stride, repeat);
  }
  get array() {
    return this.#state.array as T;
  }
  get native() {
    return this.#state.stream;
  }
  get count() {
    return this.native.count;
  }
  get stride() {
    return this.native.stride;
  }
  get version() {
    return this.#revision + this.native.version;
  }
  get usage() {
    return this.#usage ?? 35044;
  }
  get webglUsage() {
    return this.#usage;
  }
  setUsage(value: WebglBufferUsage) {
    this.#usage = attributeUsage(value);
    return this;
  }
  addUpdateRange(start: number, count: number) {
    this.updateRanges.push(attributeRange(this.array.length, start, count));
  }
  clearUpdateRanges() {
    this.updateRanges.length = 0;
  }
  set needsUpdate(value: boolean) {
    if (!value) return;
    if (!this.updateRanges.length) {
      this.native.markDirty();
      return;
    }
    // A single coherent publication lets each renderer check its own version.
    let start = this.array.length,
      end = 0;
    for (const range of this.updateRanges) {
      attributeRange(this.array.length, range.start, range.count);
      start = Math.min(start, range.start);
      end = Math.max(end, range.start + range.count);
    }
    const first = Math.floor(start / this.stride);
    this.native.markDirty(first, Math.ceil(end / this.stride) - first);
  }
  onUploadCallback: () => void = () => {};
  onUpload(callback: () => void) {
    this.onUploadCallback = callback;
    return this;
  }
  set(values: ArrayLike<number>, offset = 0) {
    this.array.set(values, offset);
    if (values.length) {
      const first = Math.floor(offset / this.stride);
      this.native.markDirty(
        first,
        Math.ceil((offset + values.length) / this.stride) - first,
      );
    }
    return this;
  }
  copyAt(to: number, source: InterleavedBuffer, from: number) {
    if (this.array instanceof Uint8ClampedArray) {
      if (
        source.stride !== this.stride ||
        !Number.isSafeInteger(to) ||
        !Number.isSafeInteger(from) ||
        to < 0 ||
        to >= this.count ||
        from < 0 ||
        from >= source.count
      )
        throw new RangeError("Expected valid records of matching width.");
      this.array.set(
        source.array.subarray(from * source.stride, (from + 1) * source.stride),
        to * this.stride,
      );
      this.native.markDirty(to, 1);
    } else this.native.copyRecord(to, source.native, from);
    return this;
  }
  copy(source: InterleavedBuffer<T>) {
    if (source.native.rate !== this.native.rate)
      throw new TypeError("Mismatched interleaved attribute rates.");
    const repeat =
      source.native.rate === "instance"
        ? source.native.instancesPerRecord
        : undefined;
    const next = state(source.array.slice(), source.stride, repeat);
    this.#revision = this.version + 1;
    this.#state = next;
    this.#usage = source.#usage;
    this.clearUpdateRanges();
    return this;
  }
  /** Shared native normalization for direct reads before publication. */
  scalar(normalized: boolean) {
    return normalized ? this.#state.normalized : this.#state.plain;
  }
  clone(data: InterleavedCopies = {}): this {
    const table = (data.arrayBuffers ??= {});
    const bytes = (table[storageKey(this.array)] ??= snapshot(this.array));
    const Type = this.array.constructor as new (buffer: ArrayBuffer) => T;
    const Constructor = this.constructor as new (
      array: T,
      stride: number,
      repeat?: number,
    ) => this;
    const copy = new Constructor(
      new Type(bytes),
      this.stride,
      this.native.rate === "instance"
        ? this.native.instancesPerRecord
        : undefined,
    );
    copy.#usage = this.#usage;
    return copy;
  }
  toJSON(data: InterleavedJSON): BufferRecord {
    if (this.array.byteLength % 4)
      throw new RangeError(
        "Interleaved JSON storage requires complete 32-bit words.",
      );
    const table = (data.arrayBuffers ??= {});
    const buffer = storageKey(this.array);
    table[buffer] ??= Array.from(new Uint32Array(snapshot(this.array)));
    return {
      uuid: this.uuid,
      buffer,
      type: this.array.constructor.name,
      stride: this.stride,
      usage: this.usage,
      ...(this.native.rate === "instance"
        ? {
            isInstancedInterleavedBuffer: true,
            meshPerAttribute: this.native.instancesPerRecord,
          }
        : {}),
    };
  }
}

/** Reuse each authored record across one or more consecutive instances. */
export class InstancedInterleavedBuffer<
  T extends Storage = Storage,
> extends InterleavedBuffer<T> {
  readonly isInstancedInterleavedBuffer = true;
  constructor(array: T, stride: number, meshPerAttribute = 1) {
    super(array, stride, meshPerAttribute);
  }
  get meshPerAttribute() {
    return this.native.instancesPerRecord;
  }
}

// The native stream retains its packed fields. Reuse equivalent bindings when
// replacing an attribute so a long-lived stream does not accumulate copies.
const bindings = /* @__PURE__ */ new WeakMap<
  InterleavedStream,
  Map<number, NativeAttribute>
>();

/** A live field of an interleaved vertex or instance buffer. */
export class InterleavedBufferAttribute<T extends Storage = Storage> {
  readonly isInterleavedBufferAttribute = true;
  name = "";
  gpuType = 1015;
  #source?: InterleavedStream;
  #field?: NativeAttribute;
  constructor(
    readonly data: InterleavedBuffer<T>,
    readonly itemSize: AttributeSize,
    readonly offset: number,
    readonly normalized = false,
  ) {
    this.#validate();
  }
  #validate() {
    if (
      !Number.isInteger(this.offset) ||
      this.offset < 0 ||
      !Number.isInteger(this.itemSize) ||
      this.itemSize < 1 ||
      this.itemSize > 4 ||
      this.offset + this.itemSize > this.data.stride
    )
      throw new RangeError("Interleaved field exceeds its record.");
    if (
      this.rate === "instance" &&
      this.count *
        this.data.native.instancesPerRecord *
        this.itemSize *
        this.array.BYTES_PER_ELEMENT >
        64 * 1024 * 1024
    )
      throw new RangeError("Expanded instance attribute exceeds 64 MiB.");
  }
  get array() {
    return this.data.array;
  }
  get count() {
    return this.data.count;
  }
  get rate() {
    return this.data.native.rate;
  }
  get version() {
    return this.data.version;
  }
  get webglUsage() {
    return this.data.webglUsage;
  }
  set needsUpdate(value: boolean) {
    this.data.needsUpdate = value;
  }
  get native() {
    const source = this.data.native;
    if (!this.#field || this.#source !== source) {
      this.#validate();
      let fields = bindings.get(source);
      if (!fields)
        bindings.set(source, (fields = new Map<number, NativeAttribute>()));
      const key =
        this.offset * 8 + (this.itemSize - 1) * 2 + Number(this.normalized);
      this.#field = fields.get(key);
      if (!this.#field) {
        this.#field = source.field(this.offset, this.itemSize, this.normalized);
        const data = this.data;
        this.#field.onUpload = () => {
          data.clearUpdateRanges();
          data.onUploadCallback();
        };
        fields.set(key, this.#field);
      }
      this.#source = source;
    }
    if (this.#field.webglUsage !== this.webglUsage)
      Object.assign(this.#field, { webglUsage: this.webglUsage });
    return this.#field;
  }
  /** Attach the packed, live representation as a native custom input. */
  attach(...args: Parameters<NativeAttribute["attach"]>) {
    this.native.attach(...args);
  }
  toFloat32(start?: number, count?: number) {
    return this.native.toFloat32(start, count);
  }
  #index(index: number, component: number) {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.count ||
      !Number.isInteger(component) ||
      component < 0 ||
      component >= this.itemSize ||
      this.offset + this.itemSize > this.data.stride
    )
      throw new RangeError("Attribute component outside interleaved storage.");
    return index * this.data.stride + this.offset + component;
  }
  getComponent(i: number, c: number) {
    return this.data.scalar(this.normalized).getX(this.#index(i, c));
  }
  setComponent(i: number, c: number, value: number) {
    const index = this.#index(i, c);
    if (this.array instanceof Uint8ClampedArray)
      this.array[index] = this.normalized ? Math.round(value * 255) : value;
    else this.data.scalar(this.normalized).setComponent(index, 0, value);
    this.data.native.markDirty(i, 1);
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
  #transform(
    matrix: Matrix4 | Matrix3,
    mode: "normal" | "direction" | "point",
  ) {
    // Transform each record once, even for a repeated instance stream.
    const packed = this.#packed();
    if (mode === "normal") packed.applyNormalMatrix(matrix as Matrix3);
    else if (mode === "direction") packed.transformDirection(matrix as Matrix4);
    else packed.applyMatrix4(matrix as Matrix4);
    for (let i = 0; i < this.count; i++)
      this.array.set(
        packed.array.subarray(i * this.itemSize, (i + 1) * this.itemSize),
        i * this.data.stride + this.offset,
      );
    this.data.native.markDirty();
    return this;
  }
  applyMatrix4(matrix: Matrix4) {
    return this.#transform(matrix, "point");
  }
  applyNormalMatrix(matrix: Matrix3) {
    return this.#transform(matrix, "normal");
  }
  transformDirection(matrix: Matrix4) {
    return this.#transform(matrix, "direction");
  }
  #packed() {
    const Type = this.array.constructor as new (length: number) => T;
    const values = new Type(this.count * this.itemSize);
    for (let i = 0; i < this.count; i++) {
      const first = this.#index(i, 0);
      values.set(
        this.array.subarray(first, first + this.itemSize),
        i * this.itemSize,
      );
    }
    return values instanceof Uint8ClampedArray
      ? new Uint8ClampedBufferAttribute(
          values,
          this.itemSize,
          this.normalized,
          "vertex",
          this.webglUsage,
        )
      : new BufferAttribute(
          values,
          this.itemSize,
          this.normalized,
          "vertex",
          this.webglUsage,
        );
  }
  clone(): BufferAttribute | Uint8ClampedBufferAttribute;
  clone(data: InterleavedCopies): InterleavedBufferAttribute;
  clone(data?: InterleavedCopies) {
    if (!data) {
      const packed = this.#packed();
      const attr =
        this.rate === "instance"
          ? new InstancedBufferAttribute(
              packed.native.array,
              this.itemSize,
              this.normalized,
              this.data.native.instancesPerRecord,
              this.webglUsage,
            )
          : packed;
      return Object.assign(attr, { name: this.name, gpuType: this.gpuType });
    }
    const table = (data.interleavedBuffers ??= {});
    const buffer = (table[this.data.uuid] ??= this.data.clone(data));
    const field = new InterleavedBufferAttribute(
      buffer,
      this.itemSize,
      this.offset,
      this.normalized,
    );
    return Object.assign(field, { name: this.name, gpuType: this.gpuType });
  }
  toJSON(data?: InterleavedJSON) {
    // Three's shared table represents 32-bit words only. Emit a packed copy
    // for short byte streams rather than padding with spurious extra vertices.
    if (!data || typeof data !== "object" || this.array.byteLength % 4)
      return this.clone().toJSON();
    const table = (data.interleavedBuffers ??= {});
    const id = this.data.uuid;
    table[id] ??= this.data.toJSON(data);
    return {
      isInterleavedBufferAttribute: true,
      itemSize: this.itemSize,
      data: id,
      offset: this.offset,
      normalized: this.normalized,
      ...(this.name ? { name: this.name } : {}),
      ...(this.gpuType !== 1015 ? { gpuType: this.gpuType } : {}),
    };
  }
}
