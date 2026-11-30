import { usdPrimitive } from "./usd-primitives.js";
import type { UsdPrim, UsdValue } from "@fourjs/assets";
import { BufferGeometry, triangulatePolygon } from "@fourjs/geometry";

/** Reads a USD primvar with its authored interpolation and optional index table. */
export function usdStream(
  prim: UsdPrim,
  indices: readonly number[] | undefined,
  name: string,
  size: number,
  fallback: string,
) {
  // USD primvars override the built-in normals and widths attributes.
  const override =
    (name === "normals" || name === "widths") &&
    prim.properties.has("primvars:" + name);
  const field = override ? "primvars:" + name : name;
  const attribute = prim.properties.get(field);
  if (!attribute) return;
  if (!Array.isArray(attribute.value)) throw new Error("Invalid USD primvar.");
  const values = attribute.value.map((v) =>
    size === 1 ? [...usdNumbers([v], 1)] : usdNumbers(v, size),
  );
  const lookup = prim.properties.get(field + ":indices")?.value;
  const remap = lookup === undefined ? undefined : usdNumbers(lookup);
  const mode =
    attribute.metadata.get("interpolation") ??
    (override ? "constant" : fallback);
  return (face: number, corner: number) => {
    const i =
      mode === "faceVarying"
        ? corner
        : mode === "uniform"
          ? face
          : mode === "constant"
            ? 0
            : mode === "vertex" || mode === "varying"
              ? (indices?.[corner] ?? corner)
              : -1;
    const value = values[remap ? remap[i] : i];
    if (!value) throw new Error("Invalid USD primvar interpolation or index.");
    return value;
  };
}

/** Validates one USD numeric tuple or array. */
export function usdNumbers(
  value: UsdValue | undefined,
  count?: number,
): number[] {
  if (
    !Array.isArray(value) ||
    (count !== undefined && value.length !== count) ||
    !value.every(
      (n): n is number => typeof n === "number" && Number.isFinite(n),
    )
  )
    throw new Error("Invalid USD numeric array.");
  return value;
}

/** Expands USD face corners to preserve independently indexed primvar seams. */
export function* usdGeometries(
  prim: UsdPrim,
  binding: string | undefined,
  locked: boolean,
): Generator<{
  geometry: BufferGeometry;
  points: number[];
  binding: string | undefined;
}> {
  if (prim.typeName !== "Mesh") {
    const geometry = usdPrimitive(prim);
    if (geometry) yield { geometry, binding, points: [] };
    return;
  }
  const prop = (name: string) => prim.properties.get(name)?.value;
  const rawPoints = prop("points");
  if (!Array.isArray(rawPoints)) throw new Error("USD mesh requires points.");
  const points = rawPoints.map((p) => usdNumbers(p, 3));
  const counts = usdNumbers(prop("faceVertexCounts")),
    indices = usdNumbers(prop("faceVertexIndices"));
  if (
    !counts.every((n) => Number.isSafeInteger(n) && n >= 3) ||
    counts.reduce((a, b) => a + b, 0) !== indices.length ||
    indices.some((n) => !Number.isSafeInteger(n) || !points[n])
  )
    throw new Error("Invalid USD face topology.");
  const holes = new Set(usdNumbers(prop("holeIndices") ?? []));
  const subsets = new Map<number, string>();
  for (const child of prim.children) {
    if (child.typeName !== "GeomSubset") continue;
    const family = child.properties.get("familyName")?.value,
      element = child.properties.get("elementType")?.value;
    const path = child.properties.get("material:binding")?.value;
    if (
      (family && family !== "materialBind") ||
      (element && element !== "face") ||
      typeof path !== "string"
    )
      continue;
    for (const face of usdNumbers(child.properties.get("indices")?.value)) {
      if (
        !Number.isSafeInteger(face) ||
        face < 0 ||
        face >= counts.length ||
        subsets.has(face)
      )
        throw new Error("Invalid or overlapping USD material subset.");
      subsets.set(face, path);
    }
  }
  const normal = usdStream(prim, indices, "normals", 3, "vertex"),
    uv = usdStream(
      prim,
      indices,
      prim.properties.has("primvars:st") ? "primvars:st" : "primvars:UVMap",
      2,
      "constant",
    ),
    uv1 = usdStream(prim, indices, "primvars:st1", 2, "constant"),
    color = usdStream(prim, indices, "primvars:displayColor", 3, "constant"),
    opacity = usdStream(
      prim,
      indices,
      "primvars:displayOpacity",
      1,
      "constant",
    );
  interface Streams {
    points: number[];
    positions: number[];
    normals: number[];
    uvs: number[];
    uvs1: number[];
    colors: number[];
  }
  const groups = new Map<string | undefined, Streams>();
  let offset = 0;
  counts.forEach((count, face) => {
    if (!holes.has(face)) {
      const material = locked ? binding : (subsets.get(face) ?? binding);
      let group = groups.get(material);
      if (!group) {
        group = {
          points: [],
          positions: [],
          normals: [],
          uvs: [],
          uvs1: [],
          colors: [],
        };
        groups.set(material, group);
      }
      const { positions, normals, uvs, uvs1, colors } = group;
      const corners = indices
        .slice(offset, offset + count)
        .map((i) => points[i]);
      const normalSum = [0, 0, 0];
      for (let i = 0; i < count; i++) {
        const a = corners[i],
          b = corners[(i + 1) % count];
        for (let j = 0; j < 3; j++)
          normalSum[j] +=
            (a[(j + 1) % 3] - b[(j + 1) % 3]) *
            (a[(j + 2) % 3] + b[(j + 2) % 3]);
      }
      const axis = normalSum
        .map(Math.abs)
        .indexOf(Math.max(...normalSum.map(Math.abs)));
      const triangles =
        count === 3
          ? [0, 1, 2]
          : Array.from(
              triangulatePolygon(
                corners.map((p) => ({
                  x: p[(axis + 1) % 3],
                  y: p[(axis + 2) % 3],
                })),
              ),
            );
      // The tessellator emits positive projected winding, independent of its input.
      const reverse =
        (count > 3 && normalSum[axis] < 0) !==
        (prop("orientation") === "leftHanded");
      for (let k = 0; k < triangles.length; k += 3) {
        for (const t of reverse ? [0, 2, 1] : [0, 1, 2]) {
          const corner = offset + triangles[k + t];
          group.points.push(indices[corner]);
          positions.push(...points[indices[corner]]);
          if (normal) normals.push(...normal(face, corner));
          if (uv) uvs.push(...uv(face, corner));
          if (uv1) uvs1.push(...uv1(face, corner));
          if (color || opacity)
            colors.push(
              ...(color?.(face, corner) ?? [1, 1, 1]),
              opacity?.(face, corner)[0] ?? 1,
            );
        }
      }
    }
    offset += count;
  });
  // Generate normals on the original shared points before expanding material and UV seams.
  if (!normal && groups.size) {
    const topology = new BufferGeometry({
      positions: Float32Array.from(points.flat()),
      indices: Uint32Array.from(
        Array.from(groups.values()).flatMap((group) => group.points),
      ),
    });
    topology.computeVertexNormals();
    const smooth = topology.normals!;
    for (const group of groups.values()) {
      for (const point of group.points) {
        const offset = point * 3;
        group.normals.push(
          smooth[offset],
          smooth[offset + 1],
          smooth[offset + 2],
        );
      }
    }
    topology.dispose();
  }
  for (const [binding, group] of groups) {
    const { positions, normals, uvs, uvs1, colors } = group;
    const geometry = new BufferGeometry({
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      uvs: uv ? new Float32Array(uvs) : undefined,
      uvs1: uv1 ? new Float32Array(uvs1) : undefined,
      colors: color || opacity ? new Float32Array(colors) : undefined,
    });
    yield { geometry, binding, points: group.points };
  }
}
