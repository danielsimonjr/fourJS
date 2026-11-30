import { Vector3 } from "@fourjs/math";
import type { Point3D } from "./primitives-3d.js";
import {
  measureConvexHull,
  splitConvexHull,
  type ConvexSolid,
} from "./split-convex.js";

/** Fractures a local-space convex solid around an impact axis. Radial planes
 * meet at the impact point. Further cuts pass through each fragment's centroid.
 * The fragment limit bounds both the output and the number of attempted cuts.
 */
export function fractureConvexHull(
  hull: ConvexSolid,
  impact: Point3D,
  direction: Point3D,
  options: {
    radialPasses?: number;
    randomPasses?: number;
    maxFragments?: number;
    random: () => number;
  },
): ConvexSolid[] {
  const {
    radialPasses = 2,
    randomPasses = 1,
    maxFragments = 64,
    random,
  } = options;
  if (
    ![radialPasses, randomPasses].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    !Number.isSafeInteger(maxFragments) ||
    maxFragments < 1
  )
    throw new RangeError(
      "Expected nonnegative pass counts and a positive fragment limit.",
    );
  const axis = new Vector3(direction.x, direction.y, direction.z);
  const length = Math.hypot(axis.x, axis.y, axis.z);
  if (
    ![impact.x, impact.y, impact.z, length].every(Number.isFinite) ||
    length === 0
  )
    throw new RangeError(
      "Expected a finite impact and a finite nonzero direction.",
    );
  axis.divideScalar(length);
  const center = measureConvexHull(hull).centroid;
  const side = new Vector3(
    center.x - impact.x,
    center.y - impact.y,
    center.z - impact.z,
  ).cross(axis);
  if (side.lengthSq() === 0)
    side
      .set(Math.abs(axis.x) < 0.9 ? 1 : 0, Math.abs(axis.x) < 0.9 ? 0 : 1, 0)
      .cross(axis);
  side.normalize();
  const across = new Vector3().crossVectors(axis, side);
  function draw() {
    const value = random();
    if (!(value >= 0 && value < 1))
      throw new RangeError("Expected randomness in [0,1).");
    return value;
  }
  const pieces: ConvexSolid[] = [];
  let count = 1;
  function split(
    solid: ConvexSolid,
    depth: number,
    start: number,
    end: number,
  ): void {
    if (depth >= radialPasses + randomPasses || count >= maxFragments) {
      pieces.push(solid);
      return;
    }
    const radial = depth < radialPasses;
    const origin = radial ? impact : measureConvexHull(solid).centroid;
    const angle =
      depth === 0 && radial
        ? Math.PI
        : start + (end - start) * (0.2 + 0.6 * draw());
    const normal = side
      .clone()
      .scale(Math.cos(angle))
      .addScaled(across, Math.sin(angle));
    const cut = splitConvexHull(solid, {
      normal,
      constant: -(
        normal.x * origin.x +
        normal.y * origin.y +
        normal.z * origin.z
      ),
    });
    if (!cut.positive || !cut.negative) {
      pieces.push(solid);
      return;
    }
    count++;
    split(cut.negative, depth + 1, start, angle);
    split(cut.positive, depth + 1, angle, end);
  }
  split(hull, 0, 0, 2 * Math.PI);
  return pieces;
}
