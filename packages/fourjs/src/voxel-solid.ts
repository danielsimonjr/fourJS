import type { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Vector3, type Matrix4 } from "@fourjs/math";
import { resolveWorldTransform, type Node } from "@fourjs/scene";
import {
  visitVoxelMeshes,
  voxelMaterial,
  type VoxelSceneOptions,
} from "./voxel-scene.js";

function triangles(
  g: BufferGeometry,
  fn: (a: number, b: number, c: number) => void,
) {
  const ids = g.indices,
    count = ids?.length ?? g.positions.length / 3;
  for (let i = 0; i + 2 < count; i += 3)
    fn(ids?.[i] ?? i, ids?.[i + 1] ?? i + 1, ids?.[i + 2] ?? i + 2);
}

/** Tests even edge parity with seam vertices welded in quantized local space, and positive signed volume. */
function closedOutward(g: BufferGeometry): boolean {
  if (!g.positions.length) return false;
  const box = g.computeBounds(),
    extent = box.max.clone().sub(box.min).toArray(),
    origin = box.min.toArray();
  const keyToId = new Map<string, number>(),
    ids: number[] = [];
  for (let i = 0; i < g.positions.length; i += 3) {
    const key = extent
      .map((s, k) =>
        Math.round(
          ((g.positions[i + k] - origin[k]) * 131072) / Math.max(s, 1e-9),
        ),
      )
      .join(",");
    let id = keyToId.get(key);
    if (id === undefined) {
      id = keyToId.size;
      keyToId.set(key, id);
    }
    ids.push(id);
  }
  const open = new Set<string>();
  const toggle = (a: number, b: number) => {
    const key = a < b ? a + "," + b : b + "," + a;
    if (!open.delete(key)) open.add(key);
  };
  let volume = 0;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  triangles(g, (i, j, k) => {
    const x = ids[i],
      y = ids[j],
      z = ids[k];
    if (x === y || y === z || z === x) return;
    toggle(x, y);
    toggle(y, z);
    toggle(z, x);
    a.fromArray(g.positions, 3 * i).sub(box.min);
    b.fromArray(g.positions, 3 * j).sub(box.min);
    c.fromArray(g.positions, 3 * k).sub(box.min);
    volume += a.dot(b.cross(c));
  });
  return open.size === 0 && volume > 0;
}

function edge(a: Vector3, b: Vector3, y: number, z: number): number {
  return (a.y - y) * (b.z - z) - (a.z - z) * (b.y - y);
}

function inside(w: number, a: Vector3, b: Vector3): boolean {
  return w === 0 ? b.z < a.z || (b.z === a.z && b.y > a.y) : w > 0;
}

function fillMesh(
  g: BufferGeometry,
  world: Matrix4,
  min: Vector3,
  voxelSize: number,
  dims: readonly number[],
  target: Uint8Array,
) {
  const columns = new Map<number, number[]>(),
    sy = 2 * dims[1],
    sz = 2 * dims[2];
  const points: Vector3[] = [];
  for (let i = 0; i < g.positions.length; i += 3)
    points.push(
      new Vector3()
        .fromArray(g.positions, i)
        .applyMatrix4(world)
        .sub(min)
        .scale(2 / voxelSize),
    );
  triangles(g, (i, j, k) => {
    const a = points[i];
    let b = points[j],
      c = points[k];
    const area = edge(a, b, c.y, c.z);
    if (!area) return;
    if (area < 0) [b, c] = [c, b];
    const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) - 0.5)),
      y1 = Math.min(sy - 1, Math.floor(Math.max(a.y, b.y, c.y) - 0.5));
    const z0 = Math.max(0, Math.ceil(Math.min(a.z, b.z, c.z) - 0.5)),
      z1 = Math.min(sz - 1, Math.floor(Math.max(a.z, b.z, c.z) - 0.5));
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++) {
        const u = edge(b, c, y + 0.5, z + 0.5),
          v = edge(c, a, y + 0.5, z + 0.5),
          w = edge(a, b, y + 0.5, z + 0.5);
        if (!inside(u, b, c) || !inside(v, c, a) || !inside(w, a, b)) continue;
        const column = y + sy * z,
          cross = (u * a.x + v * b.x + w * c.x) / (u + v + w);
        const values = columns.get(column);
        if (values) values.push(cross);
        else columns.set(column, [cross]);
      }
  });
  for (const [column, values] of columns) {
    if (values.length % 2) continue;
    const y = column % sy,
      z = Math.floor(column / sy);
    const offset = dims[0] * ((y >> 1) + dims[1] * (z >> 1)),
      yz = 2 * (y & 1) + 4 * (z & 1);
    values.sort((a, b) => a - b);
    for (let i = 0; i < values.length; i += 2) {
      const start = Math.max(0, Math.ceil(values[i] - 0.5)),
        end = Math.min(2 * dims[0], Math.ceil(values[i + 1] - 0.5));
      for (let x = start; x < end; x++)
        target[offset + (x >> 1)] |= 1 << (yz + (x & 1));
    }
  }
}

/** Writes only the r187 solid interior bits. Surface coverage and emission are resolved separately. */
export function voxelSolidInterior(
  root: Node,
  options: VoxelSceneOptions,
  min: Vector3,
  voxelSize: number,
  dims: readonly number[],
): Uint8Array {
  const result = new Uint8Array(dims[0] * dims[1] * dims[2]),
    cache = new Map<BufferGeometry, boolean>();
  visitVoxelMeshes(root, options, (mesh) => {
    const materials: readonly unknown[] = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    if (
      !materials.length ||
      !materials.every(
        (m) =>
          voxelMaterial(m) &&
          !m.transparent &&
          m.side === "front" &&
          !(m instanceof StandardMaterial && (m.alphaCutoff ?? 0) > 0),
      )
    )
      return;
    const g = mesh.geometry;
    let closed = cache.get(g);
    if (closed === undefined) {
      closed = closedOutward(g);
      cache.set(g, closed);
    }
    if (closed)
      fillMesh(g, resolveWorldTransform(mesh), min, voxelSize, dims, result);
  });
  return result;
}
