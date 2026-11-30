import type { Point2D } from "./tessellation.js";

/** Twice the signed area of a closed ring; positive when counter-clockwise. */
export function doubleSignedArea(points: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

/** Signed planar area of a contour, implicitly closed from the last point to the first. */
export function signedContourArea(points: readonly Point2D[]): number {
  return 0.5 * doubleSignedArea(points);
}

/** True when the contour encloses negative signed area in the XY plane. */
export function isContourClockwise(points: readonly Point2D[]): boolean {
  return signedContourArea(points) < 0;
}
