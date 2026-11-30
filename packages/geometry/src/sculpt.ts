import type { BufferGeometry } from "./buffer-geometry.js";
import type { Point3D } from "./primitives-3d.js";

/** Local deformation for one sculpt stroke. Pinch and scale accept signed strengths. */
export type SculptDeformation =
  | { readonly tool: "drag"; readonly offset: Point3D }
  | { readonly tool: "pinch" | "scale"; readonly strength: number };

/** Deforms vertices inside a local-space sphere with the r187 sculpt falloff.
 * Refreshes surface normals and cached bounds through the geometry's normal update.
 * Returns the number of vertices whose stored positions changed.
 */
export function sculptGeometry(
  geometry: BufferGeometry,
  center: Point3D,
  radius: number,
  stroke: SculptDeformation,
): number {
  const drag = stroke.tool === "drag" ? stroke.offset : undefined;
  const amount =
    stroke.tool === "drag"
      ? 1
      : stroke.strength * (stroke.tool === "pinch" ? -0.05 : 0.01);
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
      drag?.x ?? 0,
      drag?.y ?? 0,
      drag?.z ?? 0,
    ].every(Number.isFinite)
  )
    throw new RangeError(
      "Expected live triangle geometry and finite brush parameters with a positive radius.",
    );
  const positions = geometry.positions;
  let changed = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i],
      y = positions[i + 1],
      z = positions[i + 2];
    const dx = x - center.x,
      dy = y - center.y,
      dz = z - center.z;
    const t = Math.hypot(dx, dy, dz) / radius;
    if (t >= 1) continue;
    const weight = (1 - t) * (1 - t) * (1 + 2 * t + 3 * t * t) * amount;
    positions[i] = x + (drag?.x ?? dx) * weight;
    positions[i + 1] = y + (drag?.y ?? dy) * weight;
    positions[i + 2] = z + (drag?.z ?? dz) * weight;
    if (positions[i] !== x || positions[i + 1] !== y || positions[i + 2] !== z)
      changed++;
  }
  if (changed) geometry.computeVertexNormals();
  return changed;
}
