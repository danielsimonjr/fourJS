import type { BufferGeometry } from "./buffer-geometry.js";
import type { Point3D } from "./primitives-3d.js";

/** Selects triangle mesh vertices inside a brush and derives their average position
 * and normalized sum of normals. Supply the local eye-to-surface direction to
 * reject back-facing vertices. Missing normals are generated on the mesh.
 */
export function selectSculptSurface(
  geometry: BufferGeometry,
  center: Point3D,
  radius: number,
  eyeDirection?: Point3D,
) {
  if (
    geometry.disposed ||
    geometry.mode !== "triangles" ||
    !(radius > 0) ||
    ![
      radius,
      center.x,
      center.y,
      center.z,
      eyeDirection?.x ?? 0,
      eyeDirection?.y ?? 0,
      eyeDirection?.z ?? 0,
    ].every(Number.isFinite)
  )
    throw new RangeError(
      "Expected a live triangle mesh and finite brush coordinates with positive radius.",
    );
  const indices: number[] = [];
  let x = 0,
    y = 0,
    z = 0,
    nx = 0,
    ny = 0,
    nz = 0;
  const p = geometry.positions;
  for (let i = 0; i < p.length; i += 3) {
    if (
      Math.hypot(p[i] - center.x, p[i + 1] - center.y, p[i + 2] - center.z) >=
      radius
    )
      continue;
    if (!geometry.normals) geometry.computeVertexNormals();
    const n = geometry.normals!;
    if (
      eyeDirection &&
      n[i] * eyeDirection.x +
        n[i + 1] * eyeDirection.y +
        n[i + 2] * eyeDirection.z >
        0
    )
      continue;
    indices.push(i / 3);
    x += p[i];
    y += p[i + 1];
    z += p[i + 2];
    nx += n[i];
    ny += n[i + 1];
    nz += n[i + 2];
  }
  const count = indices.length,
    length = Math.hypot(nx, ny, nz);
  return {
    indices: Uint32Array.from(indices),
    center: count ? { x: x / count, y: y / count, z: z / count } : null,
    normal: length ? { x: nx / length, y: ny / length, z: nz / length } : null,
  };
}
