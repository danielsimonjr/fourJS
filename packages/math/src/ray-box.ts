import type { Vector3 } from "./vector3.js";

const axes = ["x", "y", "z"] as const;

/**
 * Finds the first forward parameter of an axis-aligned box, or -1 on a miss.
 * The default includes a ray's origin inside the volume (picking semantics).
 * Surface queries instead choose the outgoing face when starting inside.
 */
export function rayBoxParameter(
  origin: Vector3,
  direction: Vector3,
  min: Vector3,
  max: Vector3,
  surface = false,
): number {
  let entry = surface ? -Infinity : 0;
  let exit = Infinity;
  for (const axis of axes) {
    const lower = min[axis],
      upper = max[axis],
      start = origin[axis],
      step = direction[axis];
    if (!(lower <= upper)) return -1;
    if (step === 0) {
      if (!(start >= lower && start <= upper)) return -1;
    } else {
      const a = (lower - start) / step,
        b = (upper - start) / step;
      entry = Math.max(entry, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
  }
  if (!(entry <= exit && exit >= 0)) return -1;
  const t = entry >= 0 ? entry : exit;
  return Number.isFinite(t) ? t : -1;
}
