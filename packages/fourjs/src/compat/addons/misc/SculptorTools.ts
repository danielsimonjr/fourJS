import {
  BufferGeometry as NativeGeometry,
  decimateSculptGeometry,
  subdivideSculptGeometry,
} from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import type { SculptorMesh } from "./SculptorMesh.js";
import { falloff, sqrDist, type SculptVec3 } from "./SculptorUtils.js";

/** Filters vertices inside `(center, radius)` facing `eyeNormal` (when provided). */
export function getFrontVertices(
  mesh: SculptorMesh,
  faces: readonly number[],
  center: SculptVec3,
  radius: number,
  eyeNormal?: SculptVec3,
): number[] {
  const verts = mesh.getVerticesFromFaces(faces);
  const positions = mesh.getVertices();
  const normals = mesh.getNormals();
  const r2 = radius * radius;
  const out: number[] = [];
  for (const v of verts) {
    const i = v * 3;
    if (
      sqrDist(
        positions[i],
        positions[i + 1],
        positions[i + 2],
        center[0],
        center[1],
        center[2],
      ) > r2
    ) {
      continue;
    }
    if (eyeNormal) {
      const dot =
        normals[i] * eyeNormal[0] +
        normals[i + 1] * eyeNormal[1] +
        normals[i + 2] * eyeNormal[2];
      if (dot < -0.1) continue;
    }
    out.push(v);
  }
  return out;
}

/** Computes the centroid of the selected vertex indices. */
export function areaCenter(
  mesh: SculptorMesh,
  vertices: readonly number[],
): [number, number, number] {
  if (vertices.length === 0) return [0, 0, 0];
  const p = mesh.getVertices();
  let x = 0,
    y = 0,
    z = 0;
  for (const v of vertices) {
    x += p[v * 3];
    y += p[v * 3 + 1];
    z += p[v * 3 + 2];
  }
  const inv = 1 / vertices.length;
  return [x * inv, y * inv, z * inv];
}

/** Computes the unit average normal of the selected vertex indices. */
export function areaNormal(
  mesh: SculptorMesh,
  vertices: readonly number[],
): [number, number, number] {
  const n = mesh.getNormals();
  let x = 0,
    y = 0,
    z = 0;
  for (const v of vertices) {
    x += n[v * 3];
    y += n[v * 3 + 1];
    z += n[v * 3 + 2];
  }
  const len = Math.hypot(x, y, z);
  return len > 0 ? [x / len, y / len, z / len] : [0, 1, 0];
}

/** Displaces vertices along `normal` weighted by brush falloff. */
export function toolBrush(
  mesh: SculptorMesh,
  vertices: readonly number[],
  center: SculptVec3,
  normal: SculptVec3,
  radius: number,
  intensity: number,
): void {
  const p = mesh.getVertices();
  for (const v of vertices) {
    const i = v * 3;
    const d = Math.sqrt(
      sqrDist(p[i], p[i + 1], p[i + 2], center[0], center[1], center[2]),
    );
    const w = falloff(d, radius) * intensity;
    p[i] += normal[0] * w;
    p[i + 1] += normal[1] * w;
    p[i + 2] += normal[2] * w;
  }
  mesh.updateTopology();
}

/** Inflates vertices along their own vertex normals. */
export function toolInflate(
  mesh: SculptorMesh,
  vertices: readonly number[],
  center: SculptVec3,
  radius: number,
  intensity: number,
): void {
  const p = mesh.getVertices();
  const n = mesh.getNormals();
  for (const v of vertices) {
    const i = v * 3;
    const d = Math.sqrt(
      sqrDist(p[i], p[i + 1], p[i + 2], center[0], center[1], center[2]),
    );
    const w = falloff(d, radius) * intensity;
    p[i] += n[i] * w;
    p[i + 1] += n[i + 1] * w;
    p[i + 2] += n[i + 2] * w;
  }
  mesh.updateTopology();
}

/** Relaxes vertices toward the average of their 1-ring neighbors. */
export function toolSmooth(
  mesh: SculptorMesh,
  vertices: readonly number[],
  center: SculptVec3,
  radius: number,
  intensity: number,
): void {
  const p = mesh.getVertices();
  const snapshot = p.slice();
  for (const v of vertices) {
    const ring = mesh.getVerticesRingVert(v);
    if (ring.length === 0) continue;
    const i = v * 3;
    const d = Math.sqrt(
      sqrDist(
        snapshot[i],
        snapshot[i + 1],
        snapshot[i + 2],
        center[0],
        center[1],
        center[2],
      ),
    );
    const w = Math.min(1, falloff(d, radius) * intensity);
    let ax = 0,
      ay = 0,
      az = 0;
    for (const nb of ring) {
      ax += snapshot[nb * 3];
      ay += snapshot[nb * 3 + 1];
      az += snapshot[nb * 3 + 2];
    }
    const inv = 1 / ring.length;
    p[i] += (ax * inv - snapshot[i]) * w;
    p[i + 1] += (ay * inv - snapshot[i + 1]) * w;
    p[i + 2] += (az * inv - snapshot[i + 2]) * w;
  }
  mesh.updateTopology();
}

/** Projects vertices toward the tangent plane defined by `(center, normal)`. */
export function toolFlatten(
  mesh: SculptorMesh,
  vertices: readonly number[],
  center: SculptVec3,
  normal: SculptVec3,
  radius: number,
  intensity: number,
): void {
  const p = mesh.getVertices();
  for (const v of vertices) {
    const i = v * 3;
    const dx = p[i] - center[0];
    const dy = p[i + 1] - center[1];
    const dz = p[i + 2] - center[2];
    const w = Math.min(1, falloff(Math.hypot(dx, dy, dz), radius) * intensity);
    const dist = dx * normal[0] + dy * normal[1] + dz * normal[2];
    p[i] -= normal[0] * dist * w;
    p[i + 1] -= normal[1] * dist * w;
    p[i + 2] -= normal[2] * dist * w;
  }
  mesh.updateTopology();
}

/** Pulls vertices radially toward `center`. */
export function toolPinch(
  mesh: SculptorMesh,
  vertices: readonly number[],
  center: SculptVec3,
  radius: number,
  intensity: number,
): void {
  const p = mesh.getVertices();
  for (const v of vertices) {
    const i = v * 3;
    const dx = center[0] - p[i];
    const dy = center[1] - p[i + 1];
    const dz = center[2] - p[i + 2];
    const w = falloff(Math.hypot(dx, dy, dz), radius) * intensity * 0.5;
    p[i] += dx * w;
    p[i + 1] += dy * w;
    p[i + 2] += dz * w;
  }
  mesh.updateTopology();
}

/** Combines pinching and normal indentation to carve a crease. */
export function toolCrease(
  mesh: SculptorMesh,
  vertices: readonly number[],
  center: SculptVec3,
  normal: SculptVec3,
  radius: number,
  intensity: number,
): void {
  toolPinch(mesh, vertices, center, radius, intensity);
  toolBrush(mesh, vertices, center, normal, radius, -intensity * 0.5);
}

/** Translates vertices along a drag delta weighted by brush falloff. */
export function toolDrag(
  mesh: SculptorMesh,
  vertices: readonly number[],
  center: SculptVec3,
  radius: number,
  delta: SculptVec3,
): void {
  const p = mesh.getVertices();
  for (const v of vertices) {
    const i = v * 3;
    const d = Math.sqrt(
      sqrDist(p[i], p[i + 1], p[i + 2], center[0], center[1], center[2]),
    );
    const w = falloff(d, radius);
    p[i] += delta[0] * w;
    p[i + 1] += delta[1] * w;
    p[i + 2] += delta[2] * w;
  }
  mesh.updateTopology();
}

/** Scales vertices radially outward or inward around `center`. */
export function toolScale(
  mesh: SculptorMesh,
  vertices: readonly number[],
  center: SculptVec3,
  radius: number,
  intensity: number,
): void {
  const p = mesh.getVertices();
  for (const v of vertices) {
    const i = v * 3;
    const dx = p[i] - center[0];
    const dy = p[i + 1] - center[1];
    const dz = p[i + 2] - center[2];
    const w = falloff(Math.hypot(dx, dy, dz), radius) * intensity;
    p[i] += dx * w;
    p[i + 1] += dy * w;
    p[i + 2] += dz * w;
  }
  mesh.updateTopology();
}

function toNativeGeometry(mesh: SculptorMesh): NativeGeometry {
  return new NativeGeometry({
    positions: mesh
      .getVertices()
      .subarray(0, mesh.getNbVertices() * 3)
      .slice(),
    indices: mesh
      .getTriangles()
      .subarray(0, mesh.getNbTriangles() * 3)
      .slice(),
  });
}

/**
 * Rebuilds the mesh only when a pass changed the triangle count. A pass without
 * changes returns a copy of its input.
 */
function applyRemesh(
  mesh: SculptorMesh,
  source: ReturnType<typeof toNativeGeometry>,
  next: ReturnType<typeof toNativeGeometry>,
): void {
  if (next.indices?.length !== source.indices?.length)
    mesh.initFromGeometry(next);
  source.dispose();
  next.dispose();
}

/** Refines long edges inside `(center, radius)` via native `@fourjs/geometry`. */
export function subdivisionPass(
  mesh: SculptorMesh,
  center: SculptVec3,
  radius: number,
  maxEdgeLength: number,
): void {
  const src = toNativeGeometry(mesh);
  const next = subdivideSculptGeometry(
    src,
    new Vector3(center[0], center[1], center[2]),
    radius,
    maxEdgeLength,
  );
  applyRemesh(mesh, src, next);
}

/** Collapses short edges inside `(center, radius)` via native `@fourjs/geometry`. */
export function decimationPass(
  mesh: SculptorMesh,
  center: SculptVec3,
  radius: number,
  minEdgeLength: number,
): void {
  const src = toNativeGeometry(mesh);
  const next = decimateSculptGeometry(
    src,
    new Vector3(center[0], center[1], center[2]),
    radius,
    minEdgeLength,
  );
  applyRemesh(mesh, src, next);
}
