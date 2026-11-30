import { Box3, Vector3 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import {
  visitSubtreeGeometry,
  visitWorldVertices,
} from "./subtree-geometry.js";

const localBox = /* @__PURE__ */ new Box3();
const vertex = /* @__PURE__ */ new Vector3();
/** Adds the geometry of a node and its descendants to a world-space box. By default each active pose's cached local box is transformed. Precise mode transforms every vertex. */
export function expandBoxByObject(
  box: Box3,
  root: Node,
  precise = false,
): Box3 {
  visitSubtreeGeometry(root, (geometry, world) => {
    if (precise) {
      visitWorldVertices(geometry, world, vertex, (point) =>
        box.expandByPoint(point),
      );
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
