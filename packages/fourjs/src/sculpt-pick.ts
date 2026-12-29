import type { BufferGeometry } from "@fourjs/geometry";
import { Ray, Vector3 } from "@fourjs/math";
import { resolveWorldTransform, type Node } from "@fourjs/scene";

/** Converts a finite world ray to the local frame of a uniformly scaled sculpt mesh. */
export function localSculptRay(mesh: Node, ray: Ray) {
  const world = resolveWorldTransform(mesh);
  const axes = [0, 1, 2].map((i) =>
    new Vector3().setFromMatrixColumn(world, i),
  );
  const scales = axes.map((axis) => axis.lengthSq()),
    max = Math.max(...scales),
    min = Math.min(...scales),
    tolerance = max * 1e-10;
  if (
    !Number.isFinite(max) ||
    min <= Number.EPSILON ||
    max - min > tolerance ||
    axes.some((a, i) =>
      axes.slice(i + 1).some((b) => Math.abs(a.dot(b)) > tolerance),
    )
  )
    throw new RangeError(
      "Sculpting requires a nonzero uniform world scale without shear.",
    );
  if (
    ![ray.origin.x, ray.origin.y, ray.origin.z, ray.direction.lengthSq()].every(
      Number.isFinite,
    ) ||
    ray.direction.lengthSq() === 0
  )
    throw new RangeError("Expected a finite, nonzero sculpt ray.");
  const local = ray.clone().applyMatrix4(world.clone().invert());
  local.direction.normalize();
  return {
    ray: local,
    scale: Math.sqrt((scales[0] + scales[1] + scales[2]) / 3),
  };
}

const frames = /* @__PURE__ */ new WeakMap<
  BufferGeometry,
  { version: number; normals: Float32Array }
>();

/** Returns the incident-face mean cross products used by r187 for cursor and clay frames. */
export function sculptFrameNormals(geometry: BufferGeometry): Float32Array {
  const cached = frames.get(geometry);
  if (cached?.version === geometry.version) return cached.normals;
  const indices = geometry.indices!,
    positions = geometry.positions;
  const sums = new Float64Array(positions.length),
    counts = new Uint32Array(geometry.vertexCount);
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    a.fromArray(positions, 3 * indices[i]);
    b.fromArray(positions, 3 * indices[i + 1]).sub(a);
    c.fromArray(positions, 3 * indices[i + 2]).sub(a);
    b.cross(c);
    for (let j = i; j < i + 3; j++) {
      const v = indices[j];
      counts[v]++;
      sums[3 * v] += Math.fround(b.x);
      sums[3 * v + 1] += Math.fround(b.y);
      sums[3 * v + 2] += Math.fround(b.z);
    }
  }
  const normals = Float32Array.from(
    sums,
    (value, i) => value / counts[Math.floor(i / 3)],
  );
  frames.set(geometry, { version: geometry.version, normals });
  return normals;
}

/** Finds the nearest two-sided triangle and interpolates its sculpt normals by inverse corner distance. */
export function pickSculptFace(geometry: BufferGeometry, ray: Ray) {
  const indices = geometry.indices!,
    positions = geometry.positions;
  const corners = [new Vector3(), new Vector3(), new Vector3()],
    point = new Vector3(),
    closest = new Vector3();
  let face = -1,
    distance = Infinity;
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++)
      corners[j].fromArray(positions, 3 * indices[i + j]);
    if (
      !ray.intersectTriangle(corners[0], corners[1], corners[2], false, point)
    )
      continue;
    const d = point.distanceToSq(ray.origin);
    if (d < distance) {
      distance = d;
      face = i;
      closest.copy(point);
    }
  }
  if (face < 0) return null;
  return {
    point: closest,
    face,
    normal: sculptHitNormal(geometry, face, closest),
  };
}

/** Updates the retained face frame at a dragged cursor, even when the pointer ray has left the surface. */
export function sculptHitNormal(
  geometry: BufferGeometry,
  face: number,
  closest: Vector3,
) {
  const indices = geometry.indices!,
    positions = geometry.positions,
    normals = sculptFrameNormals(geometry);
  const point = new Vector3(),
    normal = new Vector3();
  for (let j = 0; j < 3; j++) {
    const offset = 3 * indices[face + j],
      d = point.fromArray(positions, offset).distanceTo(closest);
    point.fromArray(normals, offset);
    if (d === 0) {
      normal.copy(point);
      break;
    }
    normal.addScaled(point, 1 / d);
  }
  return normal.normalize();
}
