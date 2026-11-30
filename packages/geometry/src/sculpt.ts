import { selectSculptSurface } from "./sculpt-selection.js";
import { smoothSculptVertices } from "./sculpt-smooth.js";
import type { BufferGeometry } from "./buffer-geometry.js";
import type { Point3D } from "./primitives-3d.js";

/** Local deformation for one sculpt stroke. Pinch and scale accept signed strengths. */
export type SculptDeformation =
  | { readonly tool: "drag"; readonly offset: Point3D }
  | {
      readonly tool: "brush" | "crease";
      readonly normal: Point3D;
      readonly strength: number;
    }
  | {
      readonly tool: "flatten";
      readonly normal: Point3D;
      readonly planePoint: Point3D;
      readonly strength: number;
    }
  | {
      readonly tool: "pinch" | "scale" | "inflate" | "smooth";
      readonly strength: number;
    };

/** Deforms vertices inside a local-space sphere with the r187 sculpt falloff.
 * Refreshes surface normals and cached bounds through the geometry's normal update.
 * Returns the number of vertices whose stored positions changed.
 */
export function sculptGeometry(
  geometry: BufferGeometry,
  center: Point3D,
  radius: number,
  stroke: SculptDeformation,
  eyeDirection?: Point3D,
): number {
  const direction =
    stroke.tool === "drag"
      ? stroke.offset
      : "normal" in stroke
        ? stroke.normal
        : undefined;
  let amount = 1;
  switch (stroke.tool) {
    case "inflate":
    case "brush":
      amount = stroke.strength * radius * 0.1;
      break;
    case "smooth":
      amount = stroke.strength;
      break;
    case "crease":
      amount = Math.abs(stroke.strength) * 0.07;
      break;
    case "flatten":
      amount = Math.abs(stroke.strength);
      break;
    case "pinch":
      amount = stroke.strength * -0.05;
      break;
    case "scale":
      amount = stroke.strength * 0.01;
      break;
  }
  if (
    geometry.disposed ||
    geometry.mode !== "triangles" ||
    !(radius > 0) ||
    ![
      radius,
      center.x,
      center.y,
      center.z,
      amount,
      direction?.x ?? 0,
      direction?.y ?? 0,
      direction?.z ?? 0,
      ...(stroke.tool === "flatten"
        ? [stroke.planePoint.x, stroke.planePoint.y, stroke.planePoint.z]
        : []),
    ].every(Number.isFinite)
  )
    throw new RangeError(
      "Expected live triangle geometry and finite brush parameters with a positive radius.",
    );
  const selected = eyeDirection
    ? selectSculptSurface(geometry, center, radius, eyeDirection).indices
    : undefined;
  if (stroke.tool === "smooth")
    return smoothSculptVertices(
      geometry,
      center,
      radius,
      stroke.strength,
      selected,
    );
  const positions = geometry.positions;
  let changed = 0;
  const count = selected?.length ?? geometry.vertexCount;
  for (let vertex = 0; vertex < count; vertex++) {
    const i = 3 * (selected?.[vertex] ?? vertex);
    const x = positions[i],
      y = positions[i + 1],
      z = positions[i + 2];
    const dx = x - center.x,
      dy = y - center.y,
      dz = z - center.z;
    const t = Math.hypot(dx, dy, dz) / radius;
    if (t >= 1) continue;
    const falloff = (1 - t) * (1 - t) * (1 + 2 * t + 3 * t * t);
    let weight = falloff * amount;
    let ox = direction?.x ?? dx,
      oy = direction?.y ?? dy,
      oz = direction?.z ?? dz;
    if (stroke.tool === "crease") {
      const lift = falloff ** 4 * radius * Math.sign(stroke.strength);
      ox = ox * lift - dx;
      oy = oy * lift - dy;
      oz = oz * lift - dz;
    } else if (stroke.tool === "flatten") {
      const point = stroke.planePoint;
      const distance =
        (x - point.x) * ox + (y - point.y) * oy + (z - point.z) * oz;
      if (distance * Math.sign(stroke.strength) > 0) continue;
      weight *= -distance;
    } else if (stroke.tool === "inflate") {
      if (weight === 0) continue;
      if (!geometry.normals) geometry.computeVertexNormals();
      const normals = geometry.normals!;
      ox = normals[i];
      oy = normals[i + 1];
      oz = normals[i + 2];
      weight /= Math.hypot(ox, oy, oz) || 1;
    }
    positions[i] = x + ox * weight;
    positions[i + 1] = y + oy * weight;
    positions[i + 2] = z + oz * weight;
    if (positions[i] !== x || positions[i + 1] !== y || positions[i + 2] !== z)
      changed++;
  }
  if (changed) geometry.computeVertexNormals();
  return changed;
}
