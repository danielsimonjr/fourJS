import { Vector3 } from "@fourjs/math";
import type { Material } from "@fourjs/materials";
import { Mesh, Renderable } from "@fourjs/render";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";
import { posedPositions } from "./posed-positions.js";

function isRenderable(node: Node): node is Renderable<Material> {
  return node instanceof Renderable;
}

function isMesh(node: Node): node is Mesh<Material> {
  return node instanceof Mesh;
}

/**
 * Folds over the world-space vertices of visible geometry in a scene subtree.
 * Visits each position once per renderable, independent of its draw indices.
 * The callback receives the current morph and skin pose. Clone the shared
 * position vector if retaining it after the callback.
 */
export function reduceSceneVertices<T>(
  root: Node,
  visit: (
    result: T,
    position: Vector3,
    node: Renderable<Material>,
    index: number,
  ) => T,
  initial: T,
): T {
  resolveWorldTransforms(root);
  const point = new Vector3();
  let result = initial;
  function walk(node: Node) {
    if (!node.visible) return;
    if (isRenderable(node)) {
      const positions =
        isMesh(node)
          ? (posedPositions(node) ?? node.bindGeometry.positions)
          : node.geometry.positions;
      for (let i = 0; i < positions.length; i += 3) {
        point
          .set(positions[i], positions[i + 1], positions[i + 2])
          .applyMatrix4(node.transform.worldMatrix);
        result = visit(result, point, node, i / 3);
      }
    }
    for (const child of node.children) walk(child);
  }
  walk(root);
  return result;
}
