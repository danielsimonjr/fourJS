/** Radians in one degree. */
const DEG2RAD = Math.PI / 180;
/** Degrees in one radian. */
const RAD2DEG = 180 / Math.PI;

/** Restricts a number to the closed interval from min to max. */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

/** Wraps a value into [0, modulus) for a positive modulus. */
function euclideanModulo(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

/** Maps a value from the source interval to the destination interval, with extrapolation. */
function mapLinear(
  value: number,
  fromMin: number,
  fromMax: number,
  toMin: number,
  toMax: number,
): number {
  return toMin + ((value - fromMin) * (toMax - toMin)) / (fromMax - fromMin);
}

/** Returns the interpolation factor, or zero for coincident endpoints. */
function inverseLerp(start: number, end: number, value: number): number {
  return start === end ? 0 : (value - start) / (end - start);
}

/** Interpolates between two values, extrapolating for factors outside [0, 1]. */
function lerp(start: number, end: number, factor: number): number {
  return (1 - factor) * start + factor * end;
}

/** Applies exponential damping toward the target over a time step in seconds. */
function damp(
  start: number,
  target: number,
  rate: number,
  seconds: number,
): number {
  return lerp(start, target, 1 - Math.exp(-rate * seconds));
}

/** Returns a triangle wave between zero and the specified positive length. */
function pingpong(value: number, length = 1): number {
  return length - Math.abs(euclideanModulo(value, 2 * length) - length);
}

/** Returns cubic smoothstep across the interval, with zero slope at each endpoint. */
function smoothstep(value: number, min: number, max: number): number {
  if (value <= min) return 0;
  if (value >= max) return 1;
  const t = (value - min) / (max - min);
  return t * t * (3 - 2 * t);
}

/** Returns quintic smoothstep, with zero first and second derivatives at each endpoint. */
function smootherstep(value: number, min: number, max: number): number {
  if (value <= min) return 0;
  if (value >= max) return 1;
  const t = (value - min) / (max - min);
  return t * t * t * (t * (6 * t - 15) + 10);
}

/** Converts degrees to radians. */
function degToRad(degrees: number): number {
  return degrees * DEG2RAD;
}

/** Converts radians to degrees. */
function radToDeg(radians: number): number {
  return radians * RAD2DEG;
}

/** Detects positive integer powers of two, including values beyond 32 bits. */
function isPowerOfTwo(value: number): boolean {
  return (
    value > 0 &&
    Number.isInteger(value) &&
    2 ** Math.round(Math.log2(value)) === value
  );
}

/** Returns the power of two at or above a positive value. */
function ceilPowerOfTwo(value: number): number {
  return 2 ** Math.ceil(Math.log(value) / Math.LN2);
}

/** Returns the power of two at or below a positive value. */
function floorPowerOfTwo(value: number): number {
  return 2 ** Math.floor(Math.log(value) / Math.LN2);
}

/** Typed arrays supported for normalized vertex attribute components. */
export type ComponentArray =
  | Float32Array
  | Uint32Array
  | Uint16Array
  | Uint8Array
  | Uint8ClampedArray
  | Int32Array
  | Int16Array
  | Int8Array;

/** Returns the positive integer denominator used for normalized component storage. */
function getNormalizationScale(array: ArrayBufferView): number | undefined {
  switch (array.constructor) {
    case Uint32Array:
      return 4294967295;
    case Uint16Array:
      return 65535;
    case Uint8Array:
    case Uint8ClampedArray:
      return 255;
    case Int32Array:
      return 2147483647;
    case Int16Array:
      return 32767;
    case Int8Array:
      return 127;
    default:
      return undefined;
  }
}

function integerScale(array: ComponentArray): number {
  const scale = getNormalizationScale(array);
  if (scale === undefined) throw new Error("Invalid component type.");
  return scale;
}

/** Encodes a floating-point component for normalized vertex attribute storage. */
function normalize(value: number, array: ComponentArray): number {
  return array.constructor === Float32Array
    ? value
    : Math.round(value * integerScale(array));
}

/** Decodes a normalized vertex attribute component into a floating-point value. */
function denormalize(value: number, array: ComponentArray): number {
  return array.constructor === Float32Array
    ? value
    : Math.max(value / integerScale(array), -1);
}

/** Counts selections of k elements from n, rounded to the nearest representable number. */
function binomialCoefficient(n: number, k: number): number {
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(k) || n < 0 || k < 0)
    throw new RangeError(
      "Binomial arguments must be nonnegative safe integers.",
    );
  if (k > n) return 0;
  const count = Math.min(k, n - k);
  let coefficient = 1n;
  for (let i = 1; i <= count; i++) {
    coefficient = (coefficient * BigInt(n - i + 1)) / BigInt(i);
    if (!Number.isFinite(Number(coefficient))) return Infinity;
  }
  return Number(coefficient);
}

/** Scalar arithmetic, interpolation, angle conversion and normalized component encoding. */
export const MathUtils = {
  binomialCoefficient,
  DEG2RAD,
  RAD2DEG,
  clamp,
  euclideanModulo,
  mapLinear,
  inverseLerp,
  lerp,
  damp,
  pingpong,
  smoothstep,
  smootherstep,
  degToRad,
  radToDeg,
  isPowerOfTwo,
  ceilPowerOfTwo,
  floorPowerOfTwo,
  getNormalizationScale,
  normalize,
  denormalize,
};
