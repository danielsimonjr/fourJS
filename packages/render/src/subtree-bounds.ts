import { Box3, Vector3 } from "@fourjs/math";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";
import { Mesh } from "./mesh.js";
import { Renderable } from "./renderable.js";

const localBox = /* @__PURE__ */ new Box3();
const vertex = /* @__PURE__ */ new Vector3();
const stats = { visited: 0, recomputed: 0 };

/** Adds the geometry of a node and its descendants to a world-space box. By default each active pose's cached local box is transformed. Precise mode transforms every vertex. */
export function expandBoxByObject(
  box: Box3,
  root: Node,
  precise = false,
): Box3 {
  resolveWorldTransforms(root, stats);
  root.traverse((node) => {
    if (!(node instanceof Renderable)) return;
    const geometry =
      node instanceof Mesh
        ? node.updateCpuGeometry(undefined, node.material, true)
        : node.geometry;
    const world = node.transform.worldMatrix;
    if (precise) {
      const positions = geometry.positions;
      for (let i = 0; i < positions.length; i += 3)
        box.expandByPoint(vertex.fromArray(positions, i).applyMatrix4(world));
    } else {
      const bounds = geometry.computeBounds();
      box.union(localBox.set(bounds.min, bounds.max).applyMatrix4(world));
    }
  });
  return box;
}

/** Replaces a box with the world-space bounds of the subtree, clearing it when the subtree contains no geometry. */
export function setBoxFromObject(box: Box3, root: Node, precise = false): Box3 {
  return expandBoxByObject(box.makeEmpty(), root, precise);
}
