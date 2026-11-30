import type { Material } from "@fourjs/materials";
import type { BufferGeometry } from "@fourjs/geometry";
import { Vector3, type Matrix4 } from "@fourjs/math";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";
import { Mesh } from "./mesh.js";
import { Renderable } from "./renderable.js";

/** Resolves current morph and joint positions for spatial queries, including GPU-rendered meshes. */
export function posedGeometryForQuery(
  node: Renderable<Material>,
): BufferGeometry {
  return node instanceof Mesh
    ? node.updateCpuGeometry(undefined, undefined, true)
    : node.geometry;
}

const stats = { visited: 0, recomputed: 0 };

/** Visits each posed geometry with its resolved world transform. */
export function visitSubtreeGeometry(
  root: Node,
  visit: (geometry: BufferGeometry, world: Matrix4) => void,
): void {
  resolveWorldTransforms(root, stats);
  root.traverse((node) => {
    if (!(node instanceof Renderable)) return;
    const geometry = posedGeometryForQuery(node);
    const world = node.transform.worldMatrix;
    visit(geometry, world);
  });
}

/** The point is scratch storage owned by the caller and reused for every vertex. */
export function visitWorldVertices(
  geometry: BufferGeometry,
  world: Matrix4,
  point: Vector3,
  visit: (point: Vector3) => void,
): void {
  const positions = geometry.positions;
  for (let i = 0; i < positions.length; i += 3)
    visit(point.fromArray(positions, i).applyMatrix4(world));
}
