import type { UsdPrim } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { usdNumbers, usdStream } from "./usd-geometry.js";

/** Creates point or independent line draws from the control vertices of a linear USD prim. */
export function usdLinearGeometry(prim: UsdPrim): {
  geometry: BufferGeometry;
  points: number[];
  widths?: Float32Array;
  ids?: BigInt64Array;
} {
  const raw = prim.properties.get("points")?.value ?? [];
  if (!Array.isArray(raw))
    throw new Error("USD point geometry requires positions.");
  const points = raw.map((p) => usdNumbers(p, 3));
  const rawIds =
    prim.typeName === "Points" ? prim.properties.get("ids")?.value : undefined;
  let ids: BigInt64Array | undefined;
  if (rawIds !== undefined) {
    if (!Array.isArray(rawIds) || rawIds.length !== points.length)
      throw new RangeError("USD points require one ID per vertex.");
    ids = BigInt64Array.from(rawIds, (value) => {
      if (
        typeof value !== "bigint" &&
        !(typeof value === "number" && Number.isSafeInteger(value))
      )
        throw new RangeError("Invalid USD point ID.");
      const id = BigInt(value);
      if (BigInt.asIntN(64, id) !== id)
        throw new RangeError("USD point ID outside int64 range.");
      return id;
    });
  }
  const curves = prim.typeName === "BasisCurves";
  const counts = curves
    ? usdNumbers(prim.properties.get("curveVertexCounts")?.value ?? [])
    : [points.length];
  if (
    curves &&
    (counts.some((n) => !Number.isSafeInteger(n) || n < 1) ||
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
  const width = usdStream(prim, undefined, "widths", 1, "vertex");
  const widths: number[] = [];
  const sourcePoints: number[] = [];
  const positions: number[] = [],
    colors: number[] = [],
    normals: number[] = [],
    uvs: number[] = [],
    uvs1: number[] = [];
  function emit(i: number, curve: number) {
    sourcePoints.push(i);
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
    points: sourcePoints,
    ids,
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
