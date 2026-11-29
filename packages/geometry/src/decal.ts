import { Matrix3, Matrix4, type Quaternion, Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import type { Point3D } from "./primitives-3d.js";

/** World-space pose and dimensions of a decal projector. */
export interface DecalGeometryOptions {
  /** Source mesh's local-to-world affine transform. Defaults to identity. */
  worldMatrix?: Matrix4;
  /** Projector center in world space. Defaults to the origin. */
  position?: Point3D;
  /** Unit quaternion orienting the projector. Its local XY plane defines UVs. */
  orientation?: Quaternion;
  /** Full projector dimensions. Negative X or Y mirrors that texture coordinate. Defaults to (1,1,1). */
  size?: Point3D;
}

interface Vertex {
  position: Vector3;
  normal?: Vector3;
}

function clip(
  input: Vertex[],
  axis: "x" | "y" | "z",
  sign: number,
  extent: number,
): Vertex[] {
  if (!input.length) return input;
  const result: Vertex[] = [];
  let a = input[input.length - 1];
  let da = sign * a.position[axis] - extent;
  for (const b of input) {
    const db = sign * b.position[axis] - extent;
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      result.push({
        position: a.position.clone().lerp(b.position, t),
        normal:
          a.normal && b.normal ? a.normal.clone().lerp(b.normal, t) : undefined,
      });
    }
    if (db <= 0) result.push(b);
    a = b;
    da = db;
  }
  return result;
}

/**
 * Projects a decal onto the base triangles of a mesh. Clips against all six
 * faces of the projector, preserves winding, and returns nonindexed world-space
 * triangles with projected UVs. Supplied vertex normals are inverse-transposed,
 * normalized, and then linearly interpolated when an edge is cut.
 */
export function decalGeometry(
  geometry: BufferGeometry,
  options: DecalGeometryOptions = {},
): BufferGeometry {
  if (geometry.mode !== "triangles")
    throw new RangeError("Decal projection requires triangle geometry.");
  const { worldMatrix, position, orientation } = options;
  const size = options.size ?? { x: 1, y: 1, z: 1 };
  if (
    !Number.isFinite(size.x) ||
    !Number.isFinite(size.y) ||
    !Number.isFinite(size.z) ||
    size.x === 0 ||
    size.y === 0
  )
    throw new RangeError(
      "Decal dimensions must be finite and the texture width and height must be nonzero.",
    );
  const projector = new Matrix4();
  if (orientation) projector.makeRotationFromQuaternion(orientation);
  if (position) projector.setPosition(position.x, position.y, position.z);
  const toProjector = projector.clone().invert();
  if (worldMatrix) toProjector.multiply(worldMatrix);
  const { positions, normals, indices } = geometry;
  const normalMatrix = new Matrix3();
  if (normals && worldMatrix) normalMatrix.getNormalMatrix(worldMatrix);
  const vertices: number[] = [],
    outputNormals: number[] = [],
    uvs: number[] = [];
  const triangleCorners = indices?.length ?? geometry.vertexCount;
  const read = (corner: number): Vertex => {
    const index = 3 * (indices?.[corner] ?? corner);
    return {
      position: new Vector3()
        .fromArray(positions, index)
        .applyMatrix4(toProjector),
      normal: normals
        ? new Vector3()
            .fromArray(normals, index)
            .applyNormalMatrix(normalMatrix)
        : undefined,
    };
  };
  const world = new Vector3(),
    ab = new Vector3(),
    ac = new Vector3();
  for (let corner = 0; corner < triangleCorners; corner += 3) {
    let polygon = [read(corner), read(corner + 1), read(corner + 2)];
    for (const axis of ["x", "y", "z"] as const) {
      const extent = 0.5 * Math.abs(size[axis]);
      polygon = clip(polygon, axis, 1, extent);
      polygon = clip(polygon, axis, -1, extent);
      if (polygon.length < 3) break;
    }
    for (let i = 1; i + 1 < polygon.length; i++) {
      const a = polygon[0],
        b = polygon[i],
        c = polygon[i + 1];
      if (
        ab
          .subVectors(b.position, a.position)
          .cross(ac.subVectors(c.position, a.position))
          .lengthSq() === 0
      )
        continue;
      for (const { position: p, normal: n } of [a, b, c]) {
        uvs.push(0.5 + p.x / size.x, 0.5 + p.y / size.y);
        world.copy(p).applyMatrix4(projector);
        vertices.push(world.x, world.y, world.z);
        if (n) outputNormals.push(n.x, n.y, n.z);
      }
    }
  }
  return new BufferGeometry({
    positions: new Float32Array(vertices),
    uvs: new Float32Array(uvs),
    normals: outputNormals.length ? new Float32Array(outputNormals) : undefined,
  });
}
