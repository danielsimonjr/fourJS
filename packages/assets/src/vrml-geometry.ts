import { vrmlExtrusionFaces } from "./vrml-extrusion.js";
import { vrmlGridFaces } from "./vrml-grid.js";
import {
  vrmlNumbers,
  vrmlChild,
  vrmlFlag,
  invalidVrml,
  type VrmlNode,
} from "./vrml-fields.js";
import { splitMeshPolygon } from "./mesh-polygon.js";
import { linearMeshChannel } from "./mesh-loader-support.js";
import type { ModelBudget } from "./model-package.js";

/** Expanded VRML geometry retaining independent corner attributes, material sidedness and smoothing angle. */
export interface VrmlGeometry {
  mode: "triangles" | "lines" | "points";
  positions: Float32Array;
  normals?: Float32Array;
  uvs?: Float32Array;
  colors?: Float32Array;
  solid: boolean;
  creaseAngle: number;
}
function groups(index: number[], min: number) {
  const result: number[][] = [];
  let current: number[] = [];
  for (const id of index) {
    if (id === -1) {
      if (current.length < min) invalidVrml("Invalid VRML primitive size.");
      result.push(current);
      current = [];
    } else {
      if (!Number.isSafeInteger(id) || id < 0)
        invalidVrml("Invalid VRML index.");
      current.push(id);
    }
  }
  if (current.length) {
    if (current.length < min) invalidVrml("Incomplete VRML primitive.");
    result.push(current);
  }
  return result;
}
/** Expand independent VRML polygon and polyline indices into corresponding draw corners. */
export function readVrmlGeometry(
  n: VrmlNode,
  budget: ModelBudget,
): VrmlGeometry {
  if (n.kind === "ElevationGrid") n = vrmlGridFaces(n, budget);
  if (n.kind === "Extrusion") n = vrmlExtrusionFaces(n, budget);
  const pointSet = n.kind === "PointSet";
  const face = n.kind === "IndexedFaceSet";
  if (!pointSet && !face && n.kind !== "IndexedLineSet")
    invalidVrml("Unsupported VRML geometry " + n.kind);
  const coord = vrmlChild(n, "coord", "Coordinate");
  const points = coord ? vrmlNumbers(coord, "point") : [];
  if (points.length % 3) invalidVrml("Invalid VRML Coordinate tuples.");
  const primitives = pointSet
    ? Array.from({ length: points.length / 3 }, (_, i) => [i])
    : groups(vrmlNumbers(n, "coordIndex"), face ? 3 : 2);
  const ccw = vrmlFlag(n, "ccw", true);
  const pointIds: number[] = [];
  const corners: number[] = [];
  const owners: number[] = [];
  for (let f = 0; f < primitives.length; f++) {
    const ids = primitives[f];
    for (const id of ids)
      if (id >= points.length / 3)
        invalidVrml("VRML coordinate index out of range.");
    function emit(c: number) {
      budget.take(56);
      pointIds.push(ids[c]);
      corners.push(c);
      owners.push(f);
    }
    if (pointSet) emit(0);
    else if (face) {
      const triangle = (p: number[]) => {
        for (let k = 1; k < p.length - 1; k++) {
          emit(p[0]);
          emit(p[ccw ? k : k + 1]);
          emit(p[ccw ? k + 1 : k]);
        }
      };
      const indices = ids.map((_, i) => i);
      if (vrmlFlag(n, "convex", true) || ids.length === 3) triangle(indices);
      else {
        budget.take(ids.length * 12);
        const local = new Float32Array(ids.length * 3);
        ids.forEach((id, i) => {
          for (let j = 0; j < 3; j++) local[3 * i + j] = points[3 * id + j];
        });
        splitMeshPolygon(
          indices,
          local,
          triangle,
          (b) => budget.take(b),
          invalidVrml,
        );
      }
    } else
      for (let i = 1; i < ids.length; i++) {
        emit(i - 1);
        emit(i);
      }
  }
  function attribute(
    key: string,
    kind: string,
    field: string,
    width: number,
    perVertex: boolean,
  ) {
    const child = vrmlChild(n, key, kind);
    if (!child) return;
    const values = vrmlNumbers(child, field),
      indices = vrmlNumbers(n, key + "Index");
    if (values.length % width) invalidVrml("Invalid VRML attribute tuples.");
    const lists =
      indices.length && perVertex ? groups(indices, face ? 3 : 2) : undefined;
    if (
      lists &&
      (lists.length !== primitives.length ||
        lists.some((v, i) => v.length !== primitives[i].length))
    )
      invalidVrml("VRML attribute topology differs from coordinates.");
    if (!perVertex && indices.length && indices.length !== primitives.length)
      invalidVrml("Invalid per-face VRML attribute count.");
    const color = key === "color",
      size = color ? 4 : width;
    budget.take(pointIds.length * size * 4);
    const result = new Float32Array(pointIds.length * size);
    for (let i = 0; i < pointIds.length; i++) {
      const f = owners[i],
        id = perVertex
          ? lists
            ? lists[f][corners[i]]
            : pointIds[i]
          : (indices[f] ?? f);
      if (!Number.isSafeInteger(id) || id < 0 || id >= values.length / width)
        invalidVrml("VRML attribute index out of range.");
      for (let k = 0; k < width; k++) {
        const v = values[id * width + k];
        if (color && (v < 0 || v > 1))
          invalidVrml("Invalid VRML vertex color.");
        result[i * size + k] = color ? linearMeshChannel(v) : v;
      }
      if (color) result[i * size + 3] = 1;
    }
    return result;
  }
  const positions = Float32Array.from(
    { length: pointIds.length * 3 },
    (_, i) => points[pointIds[Math.floor(i / 3)] * 3 + (i % 3)],
  );
  const creaseAngle = vrmlNumbers(n, "creaseAngle", 1, [0])[0];
  if (creaseAngle < 0) invalidVrml("Invalid VRML crease angle.");
  return {
    mode: face ? "triangles" : pointSet ? "points" : "lines",
    positions,
    colors: attribute(
      "color",
      "Color",
      "color",
      3,
      vrmlFlag(n, "colorPerVertex", true),
    ),
    normals: face
      ? (attribute(
          "normal",
          "Normal",
          "vector",
          3,
          vrmlFlag(n, "normalPerVertex", true),
        ) ?? smooth(positions, pointIds, creaseAngle, budget))
      : undefined,
    uvs: face
      ? attribute("texCoord", "TextureCoordinate", "point", 2, true)
      : undefined,
    solid: vrmlFlag(n, "solid", true),
    creaseAngle,
  };
}

function smooth(
  p: Float32Array,
  ids: number[],
  angle: number,
  budget: ModelBudget,
) {
  budget.take(ids.length * 24);
  const faces = new Float32Array(p.length),
    adjacent = new Map<number, number[]>();
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i + 3] - p[i],
      ay = p[i + 4] - p[i + 1],
      az = p[i + 5] - p[i + 2],
      bx = p[i + 6] - p[i],
      by = p[i + 7] - p[i + 1],
      bz = p[i + 8] - p[i + 2];
    const x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx,
      len = Math.hypot(x, y, z) || 1;
    for (let k = 0; k < 3; k++) {
      faces.set([x / len, y / len, z / len], i + k * 3);
      if (angle > 0) {
        const id = ids[i / 3 + k],
          group = adjacent.get(id);
        if (group) group.push(i);
        else adjacent.set(id, [i]);
      }
    }
  }
  if (!angle) return faces;
  const result = new Float32Array(p.length),
    threshold = Math.cos(Math.min(Math.PI, angle));
  for (let i = 0; i < ids.length; i++) {
    const o = i * 3,
      group = adjacent.get(ids[i])!;
    budget.take(group.length);
    let x = 0,
      y = 0,
      z = 0;
    for (const j of group)
      if (
        faces[o] * faces[j] +
          faces[o + 1] * faces[j + 1] +
          faces[o + 2] * faces[j + 2] >=
        threshold - 1e-7
      ) {
        x += faces[j];
        y += faces[j + 1];
        z += faces[j + 2];
      }
    const len = Math.hypot(x, y, z) || 1;
    result.set([x / len, y / len, z / len], o);
  }
  return result;
}
