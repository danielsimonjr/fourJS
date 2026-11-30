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

function clipSegmentPlane(
  a: Vector4,
  b: Vector4,
  sign: number,
  scale: number,
): boolean {
  const da = sign * a.z + scale * a.w;
  const db = sign * b.z + scale * b.w;
  if (da < 0 && db < 0) return false;
  if (da < 0) a.lerp(b, da / (da - db));
  else if (db < 0) b.lerp(a, db / (db - da));
  return true;
}

/** Clips both endpoints in place, before perspective division. */
export function clipLineDepth(a: Vector4, b: Vector4, lowerW: number): boolean {
  return (
    clipSegmentPlane(a, b, 1, lowerW) &&
    clipSegmentPlane(a, b, -1, 1) &&
    a.w > 0 &&
    b.w > 0
  );
}
