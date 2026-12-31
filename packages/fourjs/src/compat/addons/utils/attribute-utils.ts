import { remapVertexStream } from "@fourjs/geometry";
import {
  BufferAttribute,
  Float16BufferAttribute,
  GLBufferAttribute,
  InstancedBufferAttribute,
  InstancedInterleavedBuffer,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Uint8ClampedBufferAttribute,
  type BufferGeometry,
  type GeometryAttribute,
  type PackedAttribute,
} from "../../geometry.js";
import { requireReadableFields } from "../../gl-buffer-attribute.js";

type Field = GeometryAttribute | GLBufferAttribute;
type Storage = GeometryAttribute["array"];

/** Narrow the public getAttribute() result without inspecting a GPU handle. */
export function readable(field: Field): GeometryAttribute {
  if (field instanceof GLBufferAttribute)
    throw new TypeError("GLBufferAttribute has no CPU data.");
  return field;
}

function repeat(field: GeometryAttribute) {
  return field instanceof InstancedBufferAttribute
    ? field.meshPerAttribute
    : field instanceof InterleavedBufferAttribute
      ? field.data.native.instancesPerRecord
      : 1;
}

/** Test the authored layout before native promotion of byte colors and indices. */
export function compatible(a: GeometryAttribute, b: GeometryAttribute) {
  return (
    a.array.constructor === b.array.constructor &&
    a.itemSize === b.itemSize &&
    a.normalized === b.normalized &&
    a.gpuType === b.gpuType &&
    a.rate === b.rate &&
    repeat(a) === repeat(b) &&
    a instanceof Float16BufferAttribute === b instanceof Float16BufferAttribute
  );
}

function size(bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > 64 * 1024 * 1024)
    throw new RangeError("Expected at most 64 MiB per output stream.");
}

function packed(source: GeometryAttribute) {
  return source instanceof InterleavedBufferAttribute ? source.clone() : source;
}

function copyWith(source: PackedAttribute, values: Storage): PackedAttribute {
  const { itemSize, normalized, rate, webglUsage, name, gpuType, semantic } =
    source;
  const copy =
    values instanceof Uint8ClampedArray
      ? new Uint8ClampedBufferAttribute(
          values,
          itemSize,
          normalized,
          rate,
          webglUsage,
        )
      : source instanceof InstancedBufferAttribute
        ? new InstancedBufferAttribute(
            values,
            itemSize,
            normalized,
            source.meshPerAttribute,
            webglUsage,
          )
        : source instanceof Float16BufferAttribute
          ? new Float16BufferAttribute(
              values,
              itemSize,
              normalized,
              rate,
              webglUsage,
            )
          : new BufferAttribute(values, itemSize, normalized, rate, webglUsage);
  return Object.assign(copy, { name, gpuType, semantic });
}

/** Copy one field into independent packed storage, including normalized integer words. */
export function deepCloneAttribute(attribute: Field): PackedAttribute {
  return readable(attribute).clone();
}

/** Detach a strided field while retaining its usage, scalar codec and instance divisor. */
export function deinterleaveAttribute(
  attribute: InterleavedBufferAttribute,
): PackedAttribute {
  return deepCloneAttribute(attribute);
}

/** Replace all strided fields in place. Shared field objects stay shared. */
export function deinterleaveGeometry(geometry: BufferGeometry): void {
  requireReadableFields(geometry);
  const fields = new Map<InterleavedBufferAttribute, PackedAttribute>();
  for (const [key, source] of Object.entries(geometry.attributes)) {
    if (!(source instanceof InterleavedBufferAttribute)) continue;
    const attr = fields.get(source) ?? deinterleaveAttribute(source);
    fields.set(source, attr);
    geometry.setAttribute(key, attr);
  }
}

/** Sum logical attribute and index bytes. Padding and repeated instance draws are excluded. */
export function estimateBytesUsed(geometry: BufferGeometry): number {
  let bytes = geometry.index?.array.byteLength ?? 0;
  for (const field of Object.values(geometry.attributes)) {
    const width =
      field instanceof GLBufferAttribute
        ? field.elementSize
        : field.array.BYTES_PER_ELEMENT;
    bytes += field.itemSize * field.count * width;
  }
  return bytes;
}

/** Gather source tuples in destination order, preserving repeated indices and raw scalar values. */
export function remapAttribute(
  attribute: Field,
  indices: ArrayLike<number> | BufferAttribute,
): PackedAttribute {
  const source = packed(readable(attribute));
  if (
    indices instanceof BufferAttribute &&
    (indices.itemSize !== 1 || indices.normalized)
  )
    throw new TypeError("Expected scalar indices.");
  const order = indices instanceof BufferAttribute ? indices.array : indices;
  size(order.length * source.itemSize * source.array.BYTES_PER_ELEMENT);
  const result = remapVertexStream(
    { array: source.array, width: source.itemSize },
    order,
  );
  return copyWith(source, result.array as Storage);
}

/** Concatenate matching fields, returning null for incompatible layouts. */
export function mergeAttributes(
  attributes: readonly Field[],
): PackedAttribute | null {
  const fields = attributes.map(readable);
  const first = fields[0];
  if (!first || !fields.every((a) => compatible(first, a))) return null;
  const length = fields.reduce((sum, a) => sum + a.count * a.itemSize, 0);
  size(length * first.array.BYTES_PER_ELEMENT);
  const Type = first.array.constructor as new (length: number) => Storage;
  const values = new Type(length);
  let offset = 0;
  for (const field of fields) {
    const { array } = packed(field);
    values.set(array, offset);
    offset += array.length;
  }
  return copyWith(packed(first), values);
}

/** Pack same-scalar fields into a shared vertex or instance buffer with no padding. */
export function interleaveAttributes(
  attributes: readonly Field[],
): InterleavedBufferAttribute[] | null {
  const fields = attributes.map(readable);
  const first = fields[0];
  if (
    !first ||
    fields.some(
      (a) =>
        a.count !== first.count ||
        a.array.constructor !== first.array.constructor ||
        a.rate !== first.rate ||
        repeat(a) !== repeat(first) ||
        a instanceof Float16BufferAttribute,
    )
  )
    return null;
  const stride = fields.reduce((sum, a) => sum + a.itemSize, 0);
  size(stride * first.count * first.array.BYTES_PER_ELEMENT);
  const Type = first.array.constructor as new (length: number) => Storage;
  const values = new Type(stride * first.count);
  const data =
    first.rate === "instance"
      ? new InstancedInterleavedBuffer(values, stride, repeat(first))
      : new InterleavedBuffer(values, stride);
  if (first.webglUsage !== undefined) data.setUsage(first.webglUsage);
  let offset = 0;
  return fields.map((field) => {
    const { array, itemSize, count, name, gpuType, normalized } = packed(field);
    for (let i = 0; i < count; i++)
      values.set(
        array.subarray(i * itemSize, (i + 1) * itemSize),
        i * stride + offset,
      );
    const out = new InterleavedBufferAttribute(
      data,
      itemSize,
      offset,
      normalized,
    );
    offset += itemSize;
    return Object.assign(out, { name, gpuType });
  });
}
