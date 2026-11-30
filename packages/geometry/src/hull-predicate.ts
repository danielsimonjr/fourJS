import { Vector3 } from "@fourjs/math";
import type { Point3D } from "./primitives-3d.js";

type Triple = readonly [bigint, bigint, bigint];
const bits = new DataView(new ArrayBuffer(8));

/**
 * IEEE binary64 inputs are integers times powers of two. Converting to their
 * common unit preserves orientation exactly, including for translated or
 * subnormal coordinates. Only the uncertain face tests request these integers.
 */
export function exactHullPoints(
  points: readonly Point3D[],
): (index: number) => Triple {
  let minimum = Infinity;
  for (const p of points)
    for (const v of [p.x, p.y, p.z])
      if (v !== 0) minimum = Math.min(minimum, Math.abs(v));
  bits.setFloat64(0, minimum);
  const base = (bits.getUint32(0) >>> 20) & 2047 || 1;
  function integer(v: number) {
    if (v === 0) return 0n;
    bits.setFloat64(0, v);
    const hi = bits.getUint32(0),
      exponent = (hi >>> 20) & 2047;
    const fraction = (BigInt(hi & 0xfffff) << 32n) | BigInt(bits.getUint32(4));
    const significand = exponent ? (1n << 52n) | fraction : fraction;
    const n = significand << BigInt((exponent || 1) - base);
    return hi >>> 31 ? -n : n;
  }
  const cache = new Map<number, Triple>();
  return (index) => {
    let value = cache.get(index);
    if (!value) {
      const p = points[index];
      value = [integer(p.x), integer(p.y), integer(p.z)];
      cache.set(index, value);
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
  const abs = (v: bigint) => (v < 0n ? -v : v);
  const lengths = n.map((v) => abs(v).toString(2).length);
  const maximum = Math.max(...lengths);
  function component(i: number) {
    const value = n[i],
      length = lengths[i];
    if (value === 0n) return 0;
    const shift = Math.max(0, length - 62);
    const mantissa =
      Number(abs(value) >> BigInt(shift)) / 2 ** (length - shift - 1);
    return (value < 0n ? -mantissa : mantissa) * 2 ** (length - maximum);
  }
  const x = component(0),
    y = component(1),
    z = component(2);
  const length = Math.hypot(x, y, z);
  return new Vector3(x / length, y / length, z / length);
}
