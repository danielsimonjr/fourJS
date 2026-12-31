import type { AttributeSize } from "@fourjs/geometry";
import type { BufferGeometry } from "./geometry.js";

const bytes = new Map([
  [0x1400, 1],
  [0x1401, 1], // BYTE, UNSIGNED_BYTE
  [0x1402, 2],
  [0x1403, 2], // SHORT, UNSIGNED_SHORT
  [0x1404, 4],
  [0x1405, 4], // INT, UNSIGNED_INT
  [0x1406, 4],
  [0x140b, 2], // FLOAT, HALF_FLOAT
]);

/**
 * A tightly packed, caller-owned WebGL2 buffer for a named vertex input.
 * Each draw checks its context and allocation. There is no CPU array, implicit
 * readback or upload. Replace the handle after context loss and delete it when
 * all users, including any geometry copies, have finished drawing.
 */
export class GLBufferAttribute {
  readonly isGLBufferAttribute = true;
  readonly rate = "vertex";
  name = "";
  version = 0;
  #buffer!: object;
  #type!: number;
  #itemSize!: AttributeSize;
  #elementSize!: number;
  #count!: number;
  #normalized = false;

  constructor(
    buffer: object,
    type: number,
    itemSize: number,
    elementSize: number,
    count: number,
    normalized = false,
  ) {
    this.setBuffer(buffer);
    this.setType(type, elementSize);
    this.setItemSize(itemSize);
    this.setCount(count);
    this.normalized = normalized;
  }

  get buffer() {
    return this.#buffer;
  }
  get type() {
    return this.#type;
  }
  get itemSize() {
    return this.#itemSize;
  }
  get elementSize() {
    return this.#elementSize;
  }
  get count() {
    return this.#count;
  }
  get normalized() {
    return this.#normalized;
  }
  set normalized(value: boolean) {
    if (typeof value !== "boolean")
      throw new TypeError("Expected a boolean normalization flag.");
    this.#normalized = value;
  }
  set needsUpdate(value: boolean) {
    if (value) this.version++;
  }
  setBuffer(buffer: object) {
    if (!buffer || typeof buffer !== "object")
      throw new TypeError("Expected a WebGL buffer handle.");
    this.#buffer = buffer;
    return this;
  }
  setType(type: number, elementSize: number) {
    if (!bytes.has(type) || bytes.get(type) !== elementSize)
      throw new RangeError("Expected a WebGL scalar type and its byte size.");
    this.#type = type;
    this.#elementSize = elementSize;
    return this;
  }
  setItemSize(size: number) {
    if (!Number.isInteger(size) || size < 1 || size > 4)
      throw new RangeError("Expected one to four components per vertex.");
    this.#itemSize = size as AttributeSize;
    return this;
  }
  setCount(count: number) {
    if (!Number.isInteger(count) || count < 0 || count > 0x7fffffff)
      throw new RangeError("Expected a nonnegative WebGL vertex count.");
    this.#count = count;
    return this;
  }
  /** Copy the declaration, retaining the same borrowed WebGL buffer. */
  clone() {
    const field = new GLBufferAttribute(
      this.buffer,
      this.type,
      this.itemSize,
      this.elementSize,
      this.count,
      this.normalized,
    );
    field.name = this.name;
    return field;
  }
  toJSON(): never {
    throw new TypeError("GLBufferAttribute has no CPU data to serialize.");
  }
}

// The key is the compatibility owner. Never attach caller handles to native
// geometry metadata, which may be copied to another backend or serialized.
export const glFields = new WeakMap<
  BufferGeometry,
  Map<string, GLBufferAttribute>
>();

/** CPU-only operations cannot duplicate, reorder or serialize borrowed vertex data. */
export function requireReadableFields(geometry: BufferGeometry) {
  if (
    Object.values(geometry.attributes).some(
      (field) => field instanceof GLBufferAttribute,
    )
  )
    throw new TypeError(
      "Replace GLBufferAttribute with CPU data before expanding or exporting the geometry.",
    );
}
