/** Packed vertex components with per-axis affine decoding parameters. */
export interface QuantizedAttribute {
  readonly values: Uint8Array | Uint16Array;
  readonly offset: Float64Array;
  readonly scale: Float64Array;
}

/**
 * Packs an interleaved position, UV or other float attribute to 8 or 16 bits
 * per component. Each axis spans its authored range independently.
 * Decode each integer as offset + value * scale for its axis.
 */
export function quantizeAttribute(
  source: Float32Array,
  width: number,
  bits: 8 | 16 = 16,
): QuantizedAttribute {
  if (
    !Number.isInteger(width) ||
    width < 1 ||
    width > 16 ||
    source.length % width !== 0
  )
    throw new RangeError(
      "Expected complete vertex tuples of width 1 through 16.",
    );
  if (bits !== 8 && bits !== 16)
    throw new RangeError("Expected 8 or 16 quantization bits.");
  const values =
    bits === 8 ? new Uint8Array(source.length) : new Uint16Array(source.length);
  const offset = new Float64Array(width),
    scale = new Float64Array(width);
  if (source.length) {
    offset.fill(Infinity);
    scale.fill(-Infinity);
    for (let i = 0; i < source.length; i++) {
      const axis = i % width,
        value = source[i];
      if (!Number.isFinite(value))
        throw new RangeError("Expected finite vertex components.");
      offset[axis] = Math.min(offset[axis], value);
      scale[axis] = Math.max(scale[axis], value);
    }
    const maximum = 2 ** bits - 1;
    for (let axis = 0; axis < width; axis++)
      scale[axis] = (scale[axis] - offset[axis]) / maximum;
    for (let i = 0; i < source.length; i++) {
      const axis = i % width;
      values[i] =
        scale[axis] === 0
          ? 0
          : Math.round((source[i] - offset[axis]) / scale[axis]);
    }
  }
  return { values, offset, scale };
}

/** Expands packed vertex data into a float stream suitable for native geometry. */
export function dequantizeAttribute(
  attribute: QuantizedAttribute,
): Float32Array {
  const { values, offset, scale } = attribute;
  if (
    !offset.length ||
    scale.length !== offset.length ||
    values.length % offset.length !== 0
  )
    throw new RangeError("Inconsistent quantized vertex dimensions.");
  return Float32Array.from(values, (value, index) => {
    const axis = index % offset.length;
    return offset[axis] + value * scale[axis];
  });
}

/** Packs UV pairs in [-1, 1] with a fixed decode scale, or fits tiled UVs per axis. */
export function quantizeUvs(source: Float32Array): QuantizedAttribute {
  if (source.length % 2) throw new RangeError("Expected complete UV pairs.");
  if (source.some((value) => !(value >= -1 && value <= 1)))
    return quantizeAttribute(source, 2);
  return {
    values: Uint16Array.from(source, (value) =>
      Math.round((1 + value) * 32767.5),
    ),
    offset: new Float64Array([-1, -1]),
    scale: new Float64Array([2 / 65535, 2 / 65535]),
  };
}
