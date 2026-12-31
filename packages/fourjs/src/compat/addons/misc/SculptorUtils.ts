import { Vector3, rayTriangleParameter } from "@fourjs/math";

/** Sentinel value marking unused triangle-slot indices in quad/tri tables. */
export const TRI_INDEX = 4294967295;

/** Maximum monotonic tag flag before flag arrays wrap and reset. */
export const MAX_FLAG = 2147483647;

/** Vec3 tuple accepted by sculptor utility routines. */
export type SculptVec3 = readonly [number, number, number] | Float32Array;

let scratchBuffer = new ArrayBuffer(4096);

/** Returns a reusable scratch `ArrayBuffer` of at least `byteLength` bytes. */
export function getMemory(byteLength: number): ArrayBuffer {
  if (scratchBuffer.byteLength < byteLength) {
    let size = Math.max(4096, scratchBuffer.byteLength);
    while (size < byteLength) size *= 2;
    scratchBuffer = new ArrayBuffer(size);
  }
  return scratchBuffer;
}

/** Smooth quartic brush falloff `(1 - (d/r)^2)^2` clamped to `[0, 1]`. */
export function falloff(distance: number, radius: number): number {
  if (radius <= 0 || distance >= radius) return 0;
  if (distance <= 0) return 1;
  const t = distance / radius;
  const u = 1 - t * t;
  return u * u;
}

/** Squared Euclidean distance between two 3D points. */
export function sqrDist(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  return dx * dx + dy * dy + dz * dz;
}

/** Removes the first occurrence of `element` from `array` in place. */
export function removeElement<T>(array: T[], element: T): T[] {
  const index = array.indexOf(element);
  if (index >= 0) array.splice(index, 1);
  return array;
}

/** Replaces the first occurrence of `oldElement` with `newElement` in place. */
export function replaceElement<T>(
  array: T[],
  oldElement: T,
  newElement: T,
): T[] {
  const index = array.indexOf(oldElement);
  if (index >= 0) array[index] = newElement;
  return array;
}

/** Returns a sorted copy of `array` with duplicate numeric indices removed. */
export function tidy(array: readonly number[]): number[] {
  const sorted = [...array].sort((a, b) => a - b);
  const out: number[] = [];
  for (const value of sorted) {
    if (out.length === 0 || out[out.length - 1] !== value) out.push(value);
  }
  return out;
}

/**
 * Intersects a ray with a 3D triangle using native `@fourjs/math`
 * {@link rayTriangleParameter} and returns the hit distance or `null`.
 */
export function intersectionRayTriangle(
  origin: SculptVec3,
  direction: SculptVec3,
  v0: SculptVec3,
  v1: SculptVec3,
  v2: SculptVec3,
  backfaceCulling = false,
): number | null {
  const o = new Vector3(origin[0], origin[1], origin[2]);
  const d = new Vector3(direction[0], direction[1], direction[2]).normalize();
  const a = new Vector3(v0[0], v0[1], v0[2]);
  const b = new Vector3(v1[0], v1[1], v1[2]);
  const c = new Vector3(v2[0], v2[1], v2[2]);
  const t = rayTriangleParameter(
    o,
    d,
    a,
    b,
    c,
    backfaceCulling ? "front" : "double",
  );
  return t >= 0 ? t : null;
}

/** Tests whether a triangle intersects or lies inside a sphere `(center, radius)`. */
export function triangleInsideSphere(
  v0: SculptVec3,
  v1: SculptVec3,
  v2: SculptVec3,
  center: SculptVec3,
  radius: number,
): boolean {
  const r2 = radius * radius;
  const cx = center[0];
  const cy = center[1];
  const cz = center[2];
  if (
    sqrDist(v0[0], v0[1], v0[2], cx, cy, cz) <= r2 ||
    sqrDist(v1[0], v1[1], v1[2], cx, cy, cz) <= r2 ||
    sqrDist(v2[0], v2[1], v2[2], cx, cy, cz) <= r2
  ) {
    return true;
  }
  const mx = (v0[0] + v1[0] + v2[0]) / 3;
  const my = (v0[1] + v1[1] + v2[1]) / 3;
  const mz = (v0[2] + v1[2] + v2[2]) / 3;
  return sqrDist(mx, my, mz, cx, cy, cz) <= r2;
}
