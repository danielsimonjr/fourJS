import { float, vec3, type TslNode } from "../../../tsl.js";

/** Sample context passed to the {@link RaymarchingBox} step callback. */
export interface RaymarchStepContext {
  /** Current normalized sample point inside the unit cube `[-0.5, 0.5]^3`. */
  readonly positionRay: TslNode;
  /** Zero-based step index. */
  readonly index: number;
}

/**
 * Evaluates a bounded raymarch across a unit box `[-0.5, 0.5]^3`, accumulating
 * the TSL expressions returned by `callback` for each sample step.
 */
export function RaymarchingBox(
  steps: number,
  callback: (context: RaymarchStepContext) => TslNode | void,
): TslNode {
  const count = Math.max(1, Math.min(32, Math.floor(steps)));
  let accumulated: TslNode = float(0);
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count - 0.5;
    const positionRay = vec3(t, t, t);
    const contribution = callback({ positionRay, index: i });
    if (contribution !== undefined) {
      accumulated = accumulated.add(contribution);
    }
  }
  return accumulated;
}
