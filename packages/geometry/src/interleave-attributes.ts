/** Scalar storage supported by interleaved vertex attributes. */
export type VertexArray =
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | Float32Array
  | Float64Array;
type VertexArrayType = {
  readonly BYTES_PER_ELEMENT: number;
  new (length: number): VertexArray;
};

/** One contiguous vertex attribute with the given number of components per vertex. */
export interface VertexStream {
  readonly array: VertexArray;
  readonly width: number;
}

/** Layout of an attribute inside a packed vertex record. Offsets are in bytes. */
export interface VertexField {
  readonly offset: number;
  readonly width: number;
  readonly type: VertexArrayType;
}

/** Packed records with aligned component offsets and a four-byte-aligned record stride. */
export interface InterleavedVertices {
  readonly bytes: Uint8Array;
  readonly fields: readonly VertexField[];
  readonly stride: number;
}

/** Packs equally sized vertex streams, retaining their scalar types and exact bit patterns. */
export function interleaveAttributes(
  streams: readonly VertexStream[],
): InterleavedVertices {
  let count = 0,
    end = 0,
    alignment = 4;
  const fields: VertexField[] = [];
  const sources = streams.map(({ array, width }, i) => {
    if (
      !Number.isSafeInteger(width) ||
      width < 1 ||
      width > 16 ||
      array.length % width
    )
      throw new RangeError("Invalid vertex attribute width.");
    if (i === 0) count = array.length / width;
    else if (array.length / width !== count)
      throw new RangeError("Vertex attribute counts must match.");
    const type = array.constructor as VertexArrayType;
    const size = array.BYTES_PER_ELEMENT;
    alignment = Math.max(alignment, size);
    const offset = Math.ceil(end / size) * size;
    fields.push({ offset, width, type });
    end = offset + width * size;
    return new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  });
  const stride = Math.ceil(end / alignment) * alignment;
  const bytes = new Uint8Array(stride * count);
  for (let j = 0; j < fields.length; j++) {
    const { width, type, offset } = fields[j],
      size = width * type.BYTES_PER_ELEMENT;
    for (let i = 0; i < count; i++)
      bytes.set(
        sources[j].subarray(i * size, (i + 1) * size),
        i * stride + offset,
      );
  }
  return { bytes, stride, fields };
}

/** Copies one packed field back to a contiguous independently owned vertex stream. */
export function deinterleaveAttribute(
  vertices: InterleavedVertices,
  fieldIndex: number,
): VertexStream {
  const field = vertices.fields[fieldIndex];
  if (!field) throw new RangeError("Unknown interleaved vertex field.");
  const { stride, bytes } = vertices,
    { offset, width, type } = field;
  const size = width * type.BYTES_PER_ELEMENT;
  if (
    !Number.isSafeInteger(stride) ||
    stride <= 0 ||
    bytes.length % stride ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(width) ||
    width <= 0 ||
    offset + size > stride
  )
    throw new RangeError("Invalid interleaved vertex layout.");
  const count = bytes.length / stride;
  const array = new type(count * width),
    out = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  for (let i = 0; i < count; i++) {
    const start = i * stride + offset;
    out.set(bytes.subarray(start, start + size), i * size);
  }
  return { array, width };
}

/** Gathers whole records in the requested order, preserving every field and padding byte. */
export function remapVertexStream(
  source: InterleavedVertices,
  indices: ArrayLike<number>,
): InterleavedVertices;
/** Gathers individual vertex tuples, preserving scalar storage and repeated indices. */
export function remapVertexStream(
  source: VertexStream,
  indices: ArrayLike<number>,
): VertexStream;
export function remapVertexStream(
  source: InterleavedVertices | VertexStream,
  indices: ArrayLike<number>,
): InterleavedVertices | VertexStream {
  const packed = "bytes" in source;
  if (
    !packed &&
    (!Number.isSafeInteger(source.width) ||
      source.width < 1 ||
      source.width > 16)
  )
    throw new RangeError("Invalid vertex attribute width.");
  if (!Number.isSafeInteger(indices.length) || indices.length < 0)
    throw new RangeError("Invalid vertex index count.");
  const stride = packed
    ? source.stride
    : source.width * source.array.BYTES_PER_ELEMENT;
  const input = packed
    ? source.bytes
    : new Uint8Array(
        source.array.buffer,
        source.array.byteOffset,
        source.array.byteLength,
      );
  if (!Number.isSafeInteger(stride) || stride <= 0 || input.length % stride) {
    if (
      packed &&
      stride === 0 &&
      !source.fields.length &&
      !input.length &&
      !indices.length
    )
      return { ...source, bytes: new Uint8Array() };
    throw new RangeError("Invalid vertex record stride.");
  }
  const count = input.length / stride;
  const array = packed
    ? new Uint8Array(indices.length * stride)
    : new (source.array.constructor as VertexArrayType)(
        indices.length * source.width,
      );
  const output = new Uint8Array(
    array.buffer,
    array.byteOffset,
    array.byteLength,
  );
  for (let i = 0; i < indices.length; i++) {
    const index = indices[i];
    if (!Number.isSafeInteger(index) || index < 0 || index >= count)
      throw new RangeError("Vertex index outside source stream.");
    const start = index * stride;
    output.set(input.subarray(start, start + stride), i * stride);
  }
  return packed ? { ...source, bytes: output } : { array, width: source.width };
}
