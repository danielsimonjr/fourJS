const floats = /* @__PURE__ */ new Float32Array(1);
const words = /* @__PURE__ */ new Uint32Array(floats.buffer);

/** Converts a float32 sample to binary16 with round-to-nearest-even and finite overflow saturation. */
export function encodeFloat16(value: number): number {
  floats[0] = value;
  const bits = words[0];
  const sign = (bits >>> 16) & 0x8000;
  const exponent = (bits >>> 23) & 255;
  if (exponent === 255) {
    if (Number.isFinite(value)) return sign | 0x7bff;
    return sign | ((bits & 0x7fffff) !== 0 ? 0x7e00 : 0x7c00);
  }
  if (exponent < 102) return sign;
  if (exponent >= 143) return sign | 0x7bff;
  const mantissa = (bits & 0x7fffff) | 0x800000;
  const shift = exponent < 113 ? 126 - exponent : 13;
  const rounded =
    (mantissa + (1 << (shift - 1)) - 1 + ((mantissa >>> shift) & 1)) >>> shift;
  return sign | Math.min(0x7bff, (Math.max(0, exponent - 113) << 10) + rounded);
}

/** Decodes one binary16 component, including subnormal and nonfinite values. */
export function decodeFloat16(bits: number): number {
  const sign = (bits & 0x8000) === 0 ? 1 : -1;
  const exponent = (bits >>> 10) & 31;
  const fraction = bits & 1023;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction === 0 ? sign * Infinity : NaN;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}
