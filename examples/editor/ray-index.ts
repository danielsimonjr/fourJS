import type { TraceMesh } from "./trace-types.js";
import type { Vec } from "./types.js";

interface Branch {
  lo: Vec;
  hi: Vec;
  start: number;
  end: number;
  left?: Branch;
  right?: Branch;
  axis: number;
}
/** World-space hit with barycentric coordinates for vertex attribute interpolation. */
export interface SurfaceHit {
  mesh: TraceMesh;
  a: number;
  b: number;
  c: number;
  u: number;
  v: number;
  normal: Vec;
  distance: number;
}

/** Split triangle centroids on the longest extent, limiting depth even for skewed geometry. */
export function rayIndex(meshes: TraceMesh[]) {
  const counts = meshes.map(
    (m) => (m.indices?.length ?? m.positions.length / 3) / 3,
  );
  const total = counts.reduce((a, b) => a + b, 0);
  if (!Number.isInteger(total) || total > 500000)
    throw Error("Path tracing supports up to 500,000 triangles.");
  const order = new Uint32Array(total);
  const owner = new Uint32Array(total);
  const offsets = new Uint32Array(total);
  const centers = new Float32Array(total * 3);
  let size = 0;
  for (const [i, mesh] of meshes.entries()) {
    const { indices, positions } = mesh;
    for (let j = 0; j < counts[i]; j++) {
      order[size] = size;
      owner[size] = i;
      offsets[size] = 3 * j;
      for (let k = 0; k < 3; k++) {
        const at = 3 * (indices?.[3 * j + k] ?? 3 * j + k);
        for (let axis = 0; axis < 3; axis++)
          centers[3 * size + axis] += positions[at + axis] / 3;
      }
      size++;
    }
  }
  function split(start: number, end: number, depth: number): Branch {
    const lo: Vec = [Infinity, Infinity, Infinity],
      hi: Vec = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) {
      const tri = order[i],
        { positions, indices } = meshes[owner[tri]];
      for (let k = 0; k < 3; k++) {
        const p = offsets[tri] + k;
        const at = 3 * (indices?.[p] ?? p);
        for (let d = 0; d < 3; d++) {
          lo[d] = Math.min(lo[d], positions[at + d]);
          hi[d] = Math.max(hi[d], positions[at + d]);
        }
      }
    }
    const node: Branch = { lo, hi, start, end, axis: 0 };
    if (end - start <= 6 || depth >= 32) return node;
    let axis = 0;
    for (let d = 1; d < 3; d++)
      if (hi[d] - lo[d] > hi[axis] - lo[axis]) axis = d;
    node.axis = axis;
    const mid = (lo[axis] + hi[axis]) / 2;
    let pivot = start;
    for (let i = start; i < end; i++) {
      if (centers[order[i] * 3 + axis] >= mid) continue;
      const first = order[pivot];
      order[pivot++] = order[i];
      order[i] = first;
    }
    if (pivot === start || pivot === end) pivot = (start + end) >>> 1;
    node.left = split(start, pivot, depth + 1);
    node.right = split(pivot, end, depth + 1);
    return node;
  }
  const root = split(0, size, 0);
  const stack: Branch[] = [];
  return function hit(
    origin: Vec,
    ray: Vec,
    min = 0.00001,
    max = Infinity,
    accept?: (candidate: SurfaceHit) => boolean,
  ): SurfaceHit | undefined {
    if (!size) return;
    const inv: Vec = [
      1 / (ray[0] || 1e-30),
      1 / (ray[1] || 1e-30),
      1 / (ray[2] || 1e-30),
    ];
    const [x, y, z] = ray;
    let result: SurfaceHit | undefined;
    stack.push(root);
    while (stack.length) {
      const node = stack.pop()!;
      let enter = min,
        exit = max;
      for (let d = 0; d < 3; d++) {
        const t0 = (node.lo[d] - origin[d]) * inv[d],
          t1 = (node.hi[d] - origin[d]) * inv[d];
        enter = Math.max(enter, Math.min(t0, t1));
        exit = Math.min(exit, Math.max(t0, t1));
      }
      if (enter > exit) continue;
      if (node.left && node.right) {
        if (ray[node.axis] >= 0) stack.push(node.right, node.left);
        else stack.push(node.left, node.right);
        continue;
      }
      for (let i = node.start; i < node.end; i++) {
        const tri = order[i],
          mesh = meshes[owner[tri]],
          { positions: p, indices } = mesh;
        const j = offsets[tri];
        const a = indices?.[j] ?? j,
          b = indices?.[j + 1] ?? j + 1,
          c = indices?.[j + 2] ?? j + 2;
        const ax = p[a * 3],
          ay = p[a * 3 + 1],
          az = p[a * 3 + 2];
        const ex = p[b * 3] - ax,
          ey = p[b * 3 + 1] - ay,
          ez = p[b * 3 + 2] - az;
        const fx = p[c * 3] - ax,
          fy = p[c * 3 + 1] - ay,
          fz = p[c * 3 + 2] - az;
        const px = y * fz - z * fy,
          py = z * fx - x * fz,
          pz = x * fy - y * fx;
        const determinant = ex * px + ey * py + ez * pz;
        if (
          Math.abs(determinant) < 1e-12 ||
          (mesh.side === "front" && determinant < 0) ||
          (mesh.side === "back" && determinant > 0)
        )
          continue;
        const dx = origin[0] - ax,
          dy = origin[1] - ay,
          dz = origin[2] - az;
        const u = (dx * px + dy * py + dz * pz) / determinant;
        if (u < 0 || u > 1) continue;
        const qx = dy * ez - dz * ey,
          qy = dz * ex - dx * ez,
          qz = dx * ey - dy * ex;
        const v = (x * qx + y * qy + z * qz) / determinant;
        if (v < 0 || u + v > 1) continue;
        const t = (fx * qx + fy * qy + fz * qz) / determinant;
        if (t <= min || t >= max) continue;
        const candidate: SurfaceHit = {
          mesh,
          a,
          b,
          c,
          u,
          v,
          distance: t,
          normal: [ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx],
        };
        // Transparent texels and non-casters are skipped without advancing the
        // ray, consuming a bounce or restarting traversal from the BVH root.
        if (accept && !accept(candidate)) continue;
        max = t;
        result = candidate;
      }
    }
    return result;
  };
}
