/** Decomposes orthogonal columns for scale-then-rotate texture bindings in GLB and USDZ. */
export function decomposeTextureAxes(
  a: number,
  b: number,
  c: number,
  d: number,
) {
  const sx = Math.hypot(a, c);
  const height = Math.hypot(b, d);
  // Uniform storage packs diagonal values relative to identity, with Float32 rounding.
  if (Math.abs(a * b + c * d) > 1e-6 * Math.max(1, sx, height, sx * height))
    throw new RangeError(
      "This texture transform contains shear. Bake the UVs before exporting.",
    );
  const rotation = sx ? Math.atan2(c, a) : Math.atan2(-b, d);
  return { rotation, sx, sy: -Math.sin(rotation) * b + Math.cos(rotation) * d };
}
