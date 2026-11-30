import { Vector4 } from "@fourjs/math";

/** Reusable homogeneous vertices for clipping a triangle before dividing by w. */
export function clipVertices(capacity: number): Vector4[] {
  return Array.from({ length: capacity }, () => new Vector4());
}

/** One half-space pass. At most one additional vertex is needed for a convex input. */
export function clipDepthPlane(
  input: Vector4[],
  count: number,
  output: Vector4[],
  zSign: number,
  wScale: number,
): number {
  let written = 0;
  for (let i = 0; i < count; i++) {
    const a = input[i],
      b = input[(i + 1) % count];
    const da = zSign * a.z + wScale * a.w;
    const db = zSign * b.z + wScale * b.w;
    if (da >= 0) output[written++].copy(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0))
      output[written++].lerpVectors(a, b, da / (da - db));
  }
  return written;
}
