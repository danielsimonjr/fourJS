import type { BufferGeometry } from "./buffer-geometry.js";
import type { Point3D } from "./primitives-3d.js";

/** One simultaneous Laplacian step with coincident corners sharing a ring.
 * Boundary vertices prefer boundary neighbors and isolated triangles stay put.
 */
export function smoothSculptVertices(
  geometry: BufferGeometry,
  center: Point3D,
  radius: number,
  strength: number,
  vertexSelection?: Uint32Array,
): number {
  if (strength === 0) return 0;
  const p = geometry.positions;
  const source = p.slice();
  const ids = new Map<string, number>();
  const ring = new Map<number, Set<number>>();
  const faceCounts = new Uint32Array(geometry.vertexCount);
  const referenced = new Uint8Array(geometry.vertexCount);
  const vertexIds = new Uint32Array(geometry.vertexCount);
  for (let i = 0; i < geometry.vertexCount; i++) {
    const key = `${p[3 * i]},${p[3 * i + 1]},${p[3 * i + 2]}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = i;
      ids.set(key, id);
      ring.set(id, new Set());
    }
    vertexIds[i] = id;
  }
  for (let i = 0; i < geometry.drawCount; i += 3) {
    for (let corner = i; corner < i + 3; corner++)
      referenced[geometry.indices?.[corner] ?? corner] = 1;
    const a = vertexIds[geometry.indices?.[i] ?? i],
      b = vertexIds[geometry.indices?.[i + 1] ?? i + 1],
      c = vertexIds[geometry.indices?.[i + 2] ?? i + 2];
    if (a === b || a === c || b === c) continue;
    ring.get(a)!.add(b).add(c);
    ring.get(b)!.add(c).add(a);
    ring.get(c)!.add(a).add(b);
    faceCounts[a]++;
    faceCounts[b]++;
    faceCounts[c]++;
  }
  const intensity = Math.min(strength, 1);
  let changed = 0;
  const vertexCount = vertexSelection?.length ?? geometry.vertexCount;
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    const i = vertexSelection?.[vertex] ?? vertex;
    const j = 3 * i,
      id = vertexIds[i],
      neighbors = ring.get(id)!;
    if (
      !referenced[i] ||
      neighbors.size <= 2 ||
      Math.hypot(p[j] - center.x, p[j + 1] - center.y, p[j + 2] - center.z) >=
        radius
    )
      continue;
    let selected: Iterable<number> = neighbors;
    let count = neighbors.size;
    if (faceCounts[id] !== count) {
      const edge = Array.from(neighbors).filter(
        (n) => faceCounts[n] !== ring.get(n)!.size,
      );
      if (edge.length >= 2) {
        selected = edge;
        count = edge.length;
      }
    }
    const sum = [0, 0, 0];
    for (const n of selected)
      for (let k = 0; k < 3; k++) sum[k] += source[3 * n + k];
    let moved = false;
    for (let k = 0; k < 3; k++) {
      p[j + k] =
        source[j + k] * (1 - intensity) +
        Math.fround(sum[k] / count) * intensity;
      if (p[j + k] !== source[j + k]) moved = true;
    }
    if (moved) changed++;
  }
  if (changed) geometry.computeVertexNormals();
  return changed;
}
