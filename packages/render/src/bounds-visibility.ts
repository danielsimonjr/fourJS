import type { Box3, Matrix4 } from "@fourjs/math";

/** Bottom-left pixel rectangle and nearest normalized depth for a conservative occlusion query. */
export interface VisibilityRegion {
  /** Left pixel. */
  x: number;
  /** Bottom pixel. */
  y: number;
  /** Horizontal extent in pixels. */
  width: number;
  /** Vertical extent in pixels. */
  height: number;
  /** Closest depth, in the native target's zero-to-one depth range. */
  depth: number;
}

/** Projects world-space bounds through the camera's OpenGL-convention view-projection matrix.
 * Returns false for empty or fully clipped bounds and true for a near-plane crossing.
 * Otherwise, test the returned rectangle against the depth of the full target viewport.
 */
export function projectVisibilityBounds(
  box: Box3,
  viewProjection: Matrix4,
  width: number,
  height: number,
): boolean | VisibilityRegion {
  if (box.isEmpty()) return false;
  const e = viewProjection.elements;
  let outside = 63;
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity,
    nearest = Infinity;
  let crossesNear = false;
  for (let i = 0; i < 8; i++) {
    const x = (i & 1 ? box.max : box.min).x;
    const y = (i & 2 ? box.max : box.min).y;
    const z = (i & 4 ? box.max : box.min).z;
    const cx = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
    const cy = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
    const cz = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
    const w = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!;
    outside &=
      (cx < -w ? 1 : 0) |
      (cx > w ? 2 : 0) |
      (cy < -w ? 4 : 0) |
      (cy > w ? 8 : 0) |
      (cz < -w ? 16 : 0) |
      (cz > w ? 32 : 0);
    if (cz <= -w || w <= 0) {
      crossesNear = true;
      continue;
    }
    left = Math.min(left, cx / w);
    right = Math.max(right, cx / w);
    bottom = Math.min(bottom, cy / w);
    top = Math.max(top, cy / w);
    nearest = Math.min(nearest, cz / w);
  }
  if (outside) return false;
  if (crossesNear) return true;
  const x = Math.min(
    width - 1,
    Math.max(0, Math.floor(((left + 1) * width) / 2)),
  );
  const y = Math.min(
    height - 1,
    Math.max(0, Math.floor(((bottom + 1) * height) / 2)),
  );
  return {
    x,
    y,
    width: Math.max(
      1,
      Math.min(width, Math.ceil(((right + 1) * width) / 2)) - x,
    ),
    height: Math.max(
      1,
      Math.min(height, Math.ceil(((top + 1) * height) / 2)) - y,
    ),
    depth: (nearest + 1) * 0.5,
  };
}
