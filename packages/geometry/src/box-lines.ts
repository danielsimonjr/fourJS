import { BufferGeometry } from "./buffer-geometry.js";
import type { BoxGeometryOptions } from "./primitives.js";
import {
  requirePositive,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";

/** Independent surface subdivision counts along the three box axes. */
export interface BoxLineOptions extends BoxGeometryOptions {
  widthSegments?: number;
  heightSegments?: number;
  depthSegments?: number;
}

/** Builds a centered box face grid for line rendering, drawing each shared edge once. */
export function boxLineGeometry(options: BoxLineOptions = {}): BufferGeometry {
  const axes = ["width", "height", "depth"] as const;
  const half = axes.map(
    (axis) => requirePositive(axis, options[axis] ?? 1) / 2,
  );
  const divisions = axes.map((axis) => {
    const key = `${axis}Segments` as const;
    return requireSegments(key, options[key] ?? 1, 1);
  });
  // For each line direction, walk the perimeter of the perpendicular grid.
  // Every perimeter point contributes one full-length segment.
  const positions = new Float32Array(
    3 * requireVertexCount(8 * divisions.reduce((a, b) => a + b, 0)),
  );
  const point = [0, 0, 0];
  let offset = 0;
  for (let axis = 0; axis < 3; axis++) {
    const a = (axis + 1) % 3,
      b = (axis + 2) % 3;
    for (const [vary, fixed] of [
      [a, b],
      [b, a],
    ]) {
      const count = divisions[vary];
      // The first pair of sides already owns the four corner points.
      const skip = Number(vary === b);
      for (let i = skip; i <= count - skip; i++) {
        point[vary] = ((2 * i) / count - 1) * half[vary];
        for (const sign of [-1, 1]) {
          point[fixed] = sign * half[fixed];
          point[axis] = -half[axis];
          positions.set(point, offset);
          point[axis] = half[axis];
          positions.set(point, offset + 3);
          offset += 6;
        }
      }
    }
  }
  return new BufferGeometry({ positions, mode: "lines" });
}
