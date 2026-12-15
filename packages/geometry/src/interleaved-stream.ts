import type { BufferGeometry } from "./buffer-geometry.js";
import {
  BufferAttribute,
  type AttributeArray,
  type AttributeRate,
  type AttributeSize,
} from "./buffer-attribute.js";

/** Shared, same-scalar vertex records. Stride and field offsets are expressed in components. */
export class InterleavedStream {
  readonly count: number;
  readonly #fields = new Set<InterleavedField>();
  version = 0;
  constructor(
    readonly array: AttributeArray,
    readonly stride: number,
    readonly rate: AttributeRate = "vertex",
    readonly instancesPerRecord = 1,
  ) {
    if (!Number.isSafeInteger(stride) || stride < 1 || array.length % stride)
      throw new RangeError(
        "Interleaved storage requires complete records with positive stride.",
      );
    if (
      (rate !== "vertex" && rate !== "instance") ||
      !Number.isSafeInteger(instancesPerRecord) ||
      instancesPerRecord < 1 ||
      (rate === "vertex" && instancesPerRecord !== 1)
    )
      throw new RangeError("Only instance records can repeat.");
    this.count = array.length / stride;
  }
  /** Binds a live field to native geometry. It shares edits with other, possibly overlapping, fields. */
  field(
    offset: number,
    size: AttributeSize,
    normalized = false,
  ): BufferAttribute {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(size) ||
      size < 1 ||
      size > 4 ||
      offset + size > this.stride
    )
      throw new RangeError("Interleaved field exceeds the record.");
    const field = new InterleavedField(this, offset, size, normalized);
    this.#fields.add(field);
    return field;
  }
  /** Publishes direct edits to a half-open range of source records across all bound inputs. */
  markDirty(start = 0, count = this.count - start): void {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(count) ||
      start < 0 ||
      count < 0 ||
      start + count > this.count
    )
      throw new RangeError("Interleaved update range exceeds the source.");
    if (!count) return;
    for (const f of this.#fields) f.refresh(start, count);
    this.version++;
  }
  /** Copies a complete record, including padding, from a compatible source and publishes the change. */
  copyRecord(to: number, source: InterleavedStream, from: number): this {
    if (
      source.stride !== this.stride ||
      !Number.isSafeInteger(to) ||
      to < 0 ||
      to >= this.count ||
      !Number.isSafeInteger(from) ||
      from < 0 ||
      from >= source.count
    )
      throw new RangeError(
        "Record copy requires matching strides and valid source and destination.",
      );
    this.array.set(
      source.array.subarray(from * this.stride, (from + 1) * this.stride),
      to * this.stride,
    );
    this.markDirty(to, 1);
    return this;
  }
  /** Copies interleaved storage and declaration independently of existing bindings. */
  clone(): InterleavedStream {
    return new InterleavedStream(
      this.array.slice(),
      this.stride,
      this.rate,
      this.instancesPerRecord,
    );
  }
}

class InterleavedField extends BufferAttribute {
  #editing = -1;
  // Renderer caches hold packed fields, so dirty ranges use packed scalar
  // offsets rather than offsets into the original strided source.
  readonly #range = [{ start: 0, count: 0 }];
  readonly #rangesSince = (version: number) =>
    version === this.version - 1 ? this.#range : undefined;
  constructor(
    readonly source: InterleavedStream,
    readonly offset: number,
    size: AttributeSize,
    normalized: boolean,
  ) {
    const Type = source.array.constructor as new (
      length: number,
    ) => AttributeArray;
    super(
      new Type(source.count * source.instancesPerRecord * size),
      size,
      normalized,
      source.rate,
    );
    this.refresh(0, source.count);
  }
  refresh(start: number, count: number): void {
    const { source, itemSize, offset } = this,
      repeat = source.instancesPerRecord;
    for (let i = start; i < start + count; i++) {
      const base = i * source.stride + offset,
        field = source.array.subarray(base, base + itemSize);
      for (let j = 0; j < repeat; j++)
        this.array.set(field, (i * repeat + j) * itemSize);
    }
    super.markDirty();
    this.#range[0].start = start * repeat * itemSize;
    this.#range[0].count = count * repeat * itemSize;
    this.uploadRangesSince =
      count === source.count ? undefined : this.#rangesSince;
  }
  override setComponent(index: number, component: number, value: number): this {
    this.#editing = index;
    try {
      return super.setComponent(index, component, value);
    } finally {
      this.#editing = -1;
    }
  }
  override markDirty(): void {
    const { source, itemSize, offset } = this,
      repeat = source.instancesPerRecord;
    const start = this.#editing < 0 ? 0 : Math.floor(this.#editing / repeat),
      end = this.#editing < 0 ? source.count : start + 1;
    for (let i = start; i < end; i++)
      for (let k = 0; k < itemSize; k++) {
        const dst = i * source.stride + offset + k,
          original = source.array[dst];
        // Raw edits to multiple aliases resolve in draw order, then all aliases refresh.
        for (let j = 0; j < repeat; j++) {
          const v = this.array[(i * repeat + j) * itemSize + k];
          if (!Object.is(v, original)) source.array[dst] = v;
        }
      }
    source.markDirty(start, end - start);
  }
}

/** Replace each live interleaved field on a geometry with independent packed storage, preserving shared attribute identity. */
export function deinterleaveGeometry(geometry: BufferGeometry): BufferGeometry {
  if (geometry.disposed)
    throw new Error("Cannot deinterleave disposed geometry.");
  if (!geometry.attributes) return geometry;
  const copies = new Map<InterleavedField, BufferAttribute>();
  for (const [name, field] of geometry.attributes.entries()) {
    if (!(field instanceof InterleavedField)) continue;
    let copy = copies.get(field);
    if (!copy) {
      copy = field.clone();
      copies.set(field, copy);
    }
    geometry.setAttribute(name, copy);
  }
  return geometry;
}
