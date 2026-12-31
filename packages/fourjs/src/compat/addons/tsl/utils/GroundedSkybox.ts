import {
  float,
  max,
  normalize,
  vec3,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Computes a ground-projected environment lookup direction for a skybox dome
 * centered `height` units above the ground plane with bounding `radius`.
 */
export function getGroundProjectedNormal(
  position: TslNode,
  height: TslInput = 15,
  radius: TslInput = 100,
): TslNode {
  const h = float(height);
  const r = max(float(radius), 1e-4);
  const projected = vec3(position.x, position.y.add(h), position.z).div(r);
  return normalize(projected);
}
