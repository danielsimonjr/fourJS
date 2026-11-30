import { Quaternion } from "./quaternion.js";
import type { Vector2 } from "./vector2.js";
import { Vector3 } from "./vector3.js";
import type { Vector4 } from "./vector4.js";

/** A stream of uniform values in [0, 1), such as a core SeededRandom. */
export interface UniformRandomSource {
  nextFloat01(): number;
}

/** Fills each vector component with an independent sample from the stream. */
export function sampleVectorComponents<T extends Vector2 | Vector3 | Vector4>(
  source: UniformRandomSource,
  out: T,
): T {
  const x = source.nextFloat01(),
    y = source.nextFloat01();
  if ("w" in out) out.set(x, y, source.nextFloat01(), source.nextFloat01());
  else if ("z" in out) out.set(x, y, source.nextFloat01());
  else out.set(x, y);
  return out;
}

/** Samples a direction uniformly over the unit sphere using two draws. */
export function sampleUnitDirection(
  source: UniformRandomSource,
  out = new Vector3(),
): Vector3 {
  const angle = 2 * Math.PI * source.nextFloat01();
  const y = 2 * source.nextFloat01() - 1;
  const radius = Math.sqrt(1 - y * y);
  return out.set(radius * Math.cos(angle), y, radius * Math.sin(angle));
}

/** Samples a uniform 3D rotation with Shoemake's unit-quaternion construction using three draws. */
export function sampleRotation(
  source: UniformRandomSource,
  out = new Quaternion(),
): Quaternion {
  const a = 2 * Math.PI * source.nextFloat01(),
    b = 2 * Math.PI * source.nextFloat01();
  const u = source.nextFloat01(),
    r = Math.sqrt(1 - u),
    s = Math.sqrt(u);
  return out.set(
    r * Math.sin(a),
    r * Math.cos(a),
    s * Math.sin(b),
    s * Math.cos(b),
  );
}
