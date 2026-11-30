import type { VrmlPrimitive } from "@fourjs/assets";
import {
  type BufferGeometry,
  boxGeometry,
  sphereGeometry,
  coneGeometry,
  cylinderGeometry,
} from "@fourjs/geometry";
/** Tessellate VRML solids in the texture frames used by the r187 importer. */
export function primitiveMesh(p: VrmlPrimitive) {
  if (p.kind === "Box") {
    const [width, height, depth] = p.size;
    return boxGeometry({ width, height, depth });
  }
  if (p.kind === "Sphere") {
    const g = sphereGeometry({
      radius: p.radius,
      widthSegments: 16,
      heightSegments: 16,
    });
    alignRoundPrimitive(g, true);
    return g;
  }
  const options = {
    radius: p.radius,
    height: p.height,
    radialSegments: 16,
    capped: p.bottom || p.top,
  };
  const g =
    p.kind === "Cone" ? coneGeometry(options) : cylinderGeometry(options);
  alignRoundPrimitive(g, false);
  if (p.side && (p.kind === "Cone" || p.top === p.bottom)) return g;
  // The primitive factories give cap vertices axial normals and side vertices sloped or radial normals.
  const indices = g.indices!,
    selected: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const ny = g.normals![indices[i] * 3 + 1];
    if (ny === 1 ? p.top : ny === -1 ? p.bottom : p.side)
      selected.push(indices[i], indices[i + 1], indices[i + 2]);
  }
  g.indices = Uint16Array.from(selected);
  const compact = g.toNonIndexed();
  g.dispose();
  return compact;
}
// The VRML sphere's U seam is at -X; the cylinder's is at +Z.
// Both placements reverse handedness relative to the native parameterization.
function alignRoundPrimitive(g: BufferGeometry, sphere: boolean) {
  const p = g.positions,
    n = g.normals!,
    uv = g.uvs!,
    index = g.indices!;
  for (let i = 0; i < g.vertexCount; i++) {
    const k = 3 * i,
      u = 2 * i;
    if (sphere) {
      p[k] = -p[k];
      n[k] = -n[k];
      if (uv[u + 1] === 0) uv[u] -= 0.5 / 16;
      if (uv[u + 1] === 1) uv[u] += 0.5 / 16;
    } else {
      [p[k], p[k + 2]] = [p[k + 2], p[k]];
      [n[k], n[k + 2]] = [n[k + 2], n[k]];
      if (n[k + 1] === -1) uv[u + 1] = 1 - uv[u + 1];
    }
  }
  for (let i = 0; i < index.length; i += 3)
    [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  g.markDirty();
}
