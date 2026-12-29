import { Vector3 } from "@fourjs/math";
import type { Point3D } from "./primitives-3d.js";

type Triple = readonly [bigint, bigint, bigint];
const f64Scratch = new Float64Array(1);
const u32Scratch = new Uint32Array(f64Scratch.buffer);
const LITTLE_ENDIAN = (() => {
  const b = new ArrayBuffer(4);
  new Uint32Array(b)[0] = 1;
  return new Uint8Array(b)[0] === 1;
})();
const HI_WORD = LITTLE_ENDIAN ? 1 : 0;
const LO_WORD = LITTLE_ENDIAN ? 0 : 1;

/**
 * IEEE binary64 inputs are integers times powers of two. Converting to their
 * common unit preserves orientation exactly, including for translated or
 * subnormal coordinates. Only the uncertain face tests request these integers.
 */
export function exactHullPoints(
  points: readonly Point3D[],
): (index: number) => Triple {
  let minimum = Infinity;
  const count = points.length;
  for (let i = 0; i < count; i++) {
    const p = points[i];
    const ax = Math.abs(p.x);
    if (ax !== 0 && ax < minimum) minimum = ax;
    const ay = Math.abs(p.y);
    if (ay !== 0 && ay < minimum) minimum = ay;
    const az = Math.abs(p.z);
    if (az !== 0 && az < minimum) minimum = az;
  }
  f64Scratch[0] = minimum;
  const base = ((u32Scratch[HI_WORD] >>> 20) & 2047) || 1;
  function integer(v: number): bigint {
    if (v === 0) return 0n;
    f64Scratch[0] = v;
    const hi = u32Scratch[HI_WORD];
    const lo = u32Scratch[LO_WORD];
    const exponent = (hi >>> 20) & 2047;
    const fraction = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
    const significand = exponent ? (1n << 52n) | fraction : fraction;
    const shift = (exponent || 1) - base;
    const n = shift > 0 ? significand << BigInt(shift) : significand;
    return hi >>> 31 ? -n : n;
  }
  const cache = new Array<Triple | undefined>(count);
  return (index: number): Triple => {
    let value = cache[index];
    if (value === undefined) {
      const p = points[index];
      value = [integer(p.x), integer(p.y), integer(p.z)];
      cache[index] = value;
    }
    return value;
  };
}

/** Exact oriented normal in the common integer coordinate system. */
export function hullCross(a: Triple, b: Triple, c: Triple): Triple {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2],
    u = c[0] - a[0],
    v = c[1] - a[1],
    w = c[2] - a[2];
  return [y * w - z * v, z * u - x * w, x * v - y * u];
}

/** Resolves the sign of a point's signed displacement from the oriented face. */
export function outsideHullPlane(n: Triple, a: Triple, p: Triple): boolean {
  return (
    n[0] * (p[0] - a[0]) + n[1] * (p[1] - a[1]) + n[2] * (p[2] - a[2]) > 0n
  );
}

/** Produces a finite unit vector even if the integer cross product exceeds binary64 range. */
export function hullUnitNormal(n: Triple): Vector3 {
  const n0 = n[0];
  const n1 = n[1];
  const n2 = n[2];
  const fx = Number(n0);
  const fy = Number(n1);
  const fz = Number(n2);
  const maxAbs = Math.max(Math.abs(fx), Math.abs(fy), Math.abs(fz));
  if (maxAbs > 1e-150 && maxAbs < 1e150) {
    const length = Math.sqrt(fx * fx + fy * fy + fz * fz);
    return new Vector3(fx / length, fy / length, fz / length);
  }
  const abs = (v: bigint) => (v < 0n ? -v : v);
  const l0 = abs(n0).toString(2).length;
  const l1 = abs(n1).toString(2).length;
  const l2 = abs(n2).toString(2).length;
  const maximum = Math.max(l0, l1, l2);
  function component(value: bigint, length: number): number {
    if (value === 0n) return 0;
    const shift = Math.max(0, length - 62);
    const mantissa =
      Number(abs(value) >> BigInt(shift)) / 2 ** (length - shift - 1);
    return (value < 0n ? -mantissa : mantissa) * 2 ** (length - maximum);
  }
  const x = component(n0, l0);
  const y = component(n1, l1);
  const z = component(n2, l2);
  const length = Math.hypot(x, y, z);
  return new Vector3(x / length, y / length, z / length);
}
