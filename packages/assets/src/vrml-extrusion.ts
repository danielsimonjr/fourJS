import {
  invalidVrml,
  vrmlFlag,
  vrmlNumbers,
  type VrmlNode,
} from "./vrml-fields.js";
import type { ModelBudget } from "./model-package.js";

type Vec = [number, number, number];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function unit(v: Vec): Vec {
  const l = Math.hypot(...v);
  return l ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0];
}
function rotate(v: Vec, axis: Vec, angle: number): Vec {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    t = dot(axis, v) * (1 - c),
    w = cross(axis, v);
  return [
    v[0] * c + w[0] * s + axis[0] * t,
    v[1] * c + w[1] * s + axis[1] * t,
    v[2] * c + w[2] * s + axis[2] * t,
  ];
}

/** Sweep a cross section through VRML spine-coordinate frames, preserving side UV seams and cap winding. */
export function vrmlExtrusionFaces(
  node: VrmlNode,
  budget: ModelBudget,
): VrmlNode {
  const section = vrmlNumbers(
    node,
    "crossSection",
    undefined,
    [1, 1, 1, -1, -1, -1, -1, 1, 1, 1],
  );
  const path = vrmlNumbers(node, "spine", undefined, [0, 0, 0, 0, 1, 0]);
  const scales = vrmlNumbers(node, "scale", undefined, [1, 1]),
    rotations = vrmlNumbers(node, "orientation", undefined, [0, 0, 1, 0]);
  const count = path.length / 3,
    ring = section.length / 2;
  if (
    !Number.isInteger(count) ||
    !Number.isInteger(ring) ||
    count < 2 ||
    ring < 2 ||
    ![2, count * 2].includes(scales.length) ||
    ![4, count * 4].includes(rotations.length) ||
    scales.some((n) => n < 0)
  )
    invalidVrml("Invalid VRML Extrusion section, spine, scale or orientation.");
  budget.take(count * ring * 128 + count * 144 + ring * 64);
  const spine: Vec[] = Array.from({ length: count }, (_, i) => [
    path[i * 3],
    path[i * 3 + 1],
    path[i * 3 + 2],
  ]);
  const closedPath = spine[0].every((v, k) => v === spine[count - 1][k]);
  const closedRing =
    section[0] === section.at(-2) && section[1] === section.at(-1);
  const arc = [0],
    height = [0];
  for (let j = 1; j < ring; j++)
    arc.push(
      arc[j - 1] +
        Math.hypot(
          section[2 * j] - section[2 * j - 2],
          section[2 * j + 1] - section[2 * j - 1],
        ),
    );
  const centers: Vec[] = [spine[0]],
    centerIndex = [0];
  for (let i = 1; i < count; i++) {
    const d = Math.hypot(...minus(spine[i], spine[i - 1]));
    if (d) centers.push(spine[i]);
    centerIndex.push(centers.length - 1);
    height.push(height[i - 1] + d);
  }
  if (centers.length < 2)
    invalidVrml("VRML Extrusion requires distinct spine points.");
  const tangents: Vec[] = [],
    bends: Vec[] = [];
  for (let i = 0; i < count; i++) {
    const k = centerIndex[i],
      prev = centers[k - 1] ?? centers[closedPath ? centers.length - 2 : 0],
      next = centers[k + 1] ?? centers[closedPath ? 1 : centers.length - 1];
    const tangent = unit(minus(next, prev));
    tangents.push(
      dot(tangent, tangent) ? tangent : unit(minus(spine[i], prev)),
    );
    bends.push(unit(cross(minus(next, spine[i]), minus(prev, spine[i]))));
  }
  let z = bends.find((b) => dot(b, b) > 0);
  if (!z) {
    const y = tangents[0],
      axis = unit(cross([0, 1, 0], y));
    z = dot(axis, axis)
      ? rotate([0, 0, 1], axis, Math.acos(Math.max(-1, Math.min(1, y[1]))))
      : [0, 0, 1];
  }
  const points: number[] = [],
    uv: number[] = [],
    ids: number[] = [],
    texIds: number[] = [];
  for (let i = 0; i < count; i++) {
    const y = tangents[i],
      bend = bends[i];
    if (dot(bend, bend))
      z = dot(bend, z) < 0 ? [-bend[0], -bend[1], -bend[2]] : bend;
    const x = unit(cross(y, z));
    z = unit(cross(x, y));
    const si = scales.length === 2 ? 0 : 2 * i,
      ri = rotations.length === 4 ? 0 : 4 * i;
    const axis = unit([rotations[ri], rotations[ri + 1], rotations[ri + 2]]),
      angle = rotations[ri + 3];
    if (angle && !dot(axis, axis))
      invalidVrml("Invalid VRML Extrusion rotation axis.");
    for (let j = 0; j < ring; j++) {
      const v = rotate(
        [section[2 * j] * scales[si], 0, section[2 * j + 1] * scales[si + 1]],
        axis,
        angle,
      );
      for (let k = 0; k < 3; k++) {
        const p = Math.fround(
          spine[i][k] + v[0] * x[k] + v[1] * y[k] + v[2] * z[k],
        );
        if (!Number.isFinite(p))
          invalidVrml("VRML Extrusion coordinate overflow.");
        points.push(p);
      }
      uv.push(arc[j] / (arc[ring - 1] || 1), height[i] / height[count - 1]);
    }
  }
  const joinEnds =
    closedPath &&
    points
      .slice(0, ring * 3)
      .every((p, k) => p === points[(count - 1) * ring * 3 + k]);
  const vertex = (i: number, j: number) =>
    (joinEnds && i === count - 1 ? 0 : i) * ring +
    (closedRing && j === ring - 1 ? 0 : j);
  for (let i = 0; i < count - 1; i++)
    for (let j = 0; j < ring - 1; j++) {
      const a = vertex(i, j),
        b = vertex(i, j + 1),
        c = vertex(i + 1, j),
        d = vertex(i + 1, j + 1),
        u = i * ring + j;
      ids.push(a, b, c, -1, c, b, d, -1);
      texIds.push(u, u + 1, u + ring, -1, u + ring, u + 1, u + ring + 1, -1);
    }
  const capCount = ring - Number(closedRing);
  if (
    capCount >= 3 &&
    (vrmlFlag(node, "beginCap", true) || vrmlFlag(node, "endCap", true))
  ) {
    let minX = Infinity,
      minZ = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity,
      area = 0;
    for (let j = 0; j < capCount; j++) {
      const x = section[2 * j],
        z = section[2 * j + 1],
        k = (j + 1) % capCount;
      area += x * section[2 * k + 1] - z * section[2 * k];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const offset = uv.length / 2,
      extent = Math.max(maxX - minX, maxZ - minZ) || 1;
    for (let j = 0; j < capCount; j++)
      uv.push(
        (section[2 * j] - minX) / extent,
        (section[2 * j + 1] - minZ) / extent,
      );
    for (const [i, key] of [
      [0, "beginCap"],
      [count - 1, "endCap"],
    ] as const) {
      const si = scales.length === 2 ? 0 : i * 2;
      if (!vrmlFlag(node, key, true) || !scales[si] || !scales[si + 1])
        continue;
      for (let j = 0; j < capCount; j++) {
        const k = area < 0 === (i === 0) ? capCount - 1 - j : j;
        ids.push(i * ring + k);
        texIds.push(offset + k);
      }
      ids.push(-1);
      texIds.push(-1);
    }
  }
  const fields = new Map(node.fields);
  fields.set("convex", false);
  fields.set("coordIndex", ids);
  fields.set("texCoordIndex", texIds);
  fields.set("coord", {
    kind: "Coordinate",
    name: "",
    fields: new Map([["point", points]]),
  });
  fields.set("texCoord", {
    kind: "TextureCoordinate",
    name: "",
    fields: new Map([["point", uv]]),
  });
  return { kind: "IndexedFaceSet", name: node.name, fields };
}
