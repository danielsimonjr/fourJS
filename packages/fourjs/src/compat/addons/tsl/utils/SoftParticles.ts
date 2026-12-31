import {
  float,
  max,
  saturate,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Computes a soft-particle depth fade factor in `[0, 1]` as a particle fragment
 * approaches opaque scene geometry.
 */
export function softParticles(
  sceneDepth: TslInput,
  particleDepth: TslInput,
  softness: TslInput = 1,
): TslNode {
  const delta = float(sceneDepth).sub(particleDepth);
  return saturate(delta.div(max(float(softness), 1e-4)));
}
