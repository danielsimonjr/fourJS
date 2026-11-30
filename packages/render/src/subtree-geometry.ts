import type { BufferGeometry } from "@fourjs/geometry";
import { Vector3, type Matrix4 } from "@fourjs/math";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";
import { Mesh } from "./mesh.js";
import { Renderable } from "./renderable.js";

const stats = { visited: 0, recomputed: 0 };

/** Visits each posed geometry with its resolved world transform. */
export function visitSubtreeGeometry(
  root: Node,
  visit: (geometry: BufferGeometry, world: Matrix4) => void,
): void {
  resolveWorldTransforms(root, stats);
  root.traverse((node) => {
    if (!(node instanceof Renderable)) return;
    const geometry =
      node instanceof Mesh
        ? node.updateCpuGeometry(undefined, undefined, true)
        : node.geometry;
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
