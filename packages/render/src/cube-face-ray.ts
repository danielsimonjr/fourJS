import type { Vector3 } from "@fourjs/math";
import { SHADOW_CUBE_FACES } from "./shadow-atlas.js";

/** World-space direction at a cube coordinate, including neighbours across a face edge. */
export function cubeFaceRay(
  face: number,
  s: number,
  t: number,
  out: Vector3,
): Vector3 {
  const { forward, right, up } = SHADOW_CUBE_FACES[face];
  return out.set(
    forward[0] + s * right[0] + t * up[0],
    forward[1] + s * right[1] + t * up[1],
    forward[2] + s * right[2] + t * up[2],
  );
}
