import type { UsdPrim } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { usdNumbers, usdStream } from "./usd-geometry.js";

/** Creates point or independent line draws from the control vertices of a linear USD prim. */
export function usdLinearGeometry(prim: UsdPrim): {
  geometry: BufferGeometry;
  widths?: Float32Array;
} {
  const raw = prim.properties.get("points")?.value;
  if (!Array.isArray(raw))
    throw new Error("USD point geometry requires positions.");
  const points = raw.map((p) => usdNumbers(p, 3));
  const curves = prim.typeName === "BasisCurves";
  const counts = curves
    ? usdNumbers(prim.properties.get("curveVertexCounts")?.value)
    : [points.length];
  if (
    curves &&
    (counts.some((n) => !Number.isSafeInteger(n) || n < 2) ||
      counts.reduce((a, b) => a + b, 0) !== points.length)
  )
    throw new RangeError("Invalid USD curve topology.");
  const periodic = prim.properties.get("wrap")?.value === "periodic";
  const rgb = usdStream(
    prim,
    undefined,
    "primvars:displayColor",
    3,
    "constant",
  );
  const alpha = usdStream(
    prim,
    undefined,
    "primvars:displayOpacity",
    1,
    "constant",
  );
  const uv = usdStream(prim, undefined, "primvars:st", 2, "constant");
  const uv1 = usdStream(prim, undefined, "primvars:st1", 2, "constant");
  const normal = usdStream(prim, undefined, "normals", 3, "vertex");
  const widthName = prim.properties.has("primvars:widths")
    ? "primvars:widths"
    : "widths";
  const width = usdStream(
    prim,
    undefined,
    widthName,
    1,
    widthName === "widths" ? "vertex" : "constant",
  );
  const widths: number[] = [];
  const positions: number[] = [],
    colors: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    uvs1: number[] = [];
  function emit(i: number, curve: number) {
    positions.push(...points[i]);
    if (width) {
      const diameter = width(curve, i)[0];
      if (diameter < 0)
        throw new RangeError("Negative USD point or curve width.");
      widths.push(diameter);
    }
    if (rgb || alpha)
      colors.push(...(rgb?.(curve, i) ?? [1, 1, 1]), alpha?.(curve, i)[0] ?? 1);
    if (uv) uvs.push(...uv(curve, i));
    if (uv1) uvs1.push(...uv1(curve, i));
    if (normal) normals.push(...normal(curve, i));
  }
  let offset = 0;
  counts.forEach((count, curve) => {
    if (curves)
      for (let i = 0; i < count - (periodic ? 0 : 1); i++) {
        emit(offset + i, curve);
        emit(offset + ((i + 1) % count), curve);
      }
    else for (let i = 0; i < count; i++) emit(i, 0);
    offset += count;
  });
  return {
    widths: width ? Float32Array.from(widths) : undefined,
    geometry: new BufferGeometry({
      mode: curves ? "lines" : "points",
      positions: Float32Array.from(positions),
      colors: rgb || alpha ? Float32Array.from(colors) : undefined,
      normals: normal ? Float32Array.from(normals) : undefined,
      uvs: uv ? Float32Array.from(uvs) : undefined,
      uvs1: uv1 ? Float32Array.from(uvs1) : undefined,
    }),
  };
}
