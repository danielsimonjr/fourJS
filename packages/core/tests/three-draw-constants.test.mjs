import { expect, it } from "vitest";
import * as T from "three";
import { toTrianglesDrawMode } from "three/addons/utils/BufferGeometryUtils.js";
import { expandDrawIndices } from "../src/draw-indices.js";

// A cyclic rotation changes the first index but preserves winding. Native
// triangle strips retain the most recent vertex in the final position.
function oriented(indices) {
  return Array.from({ length: indices.length / 3 }, (_, i) => {
    const face = Array.from(indices.slice(i * 3, i * 3 + 3));
    const start = face.indexOf(Math.min(...face));
    return [...face.slice(start), ...face.slice(0, start)];
  });
}
it.each([
  ["triangle-strip", T.TriangleStripDrawMode],
  ["triangle-fan", T.TriangleFanDrawMode],
])(
  "matches %s faces and winding for implicit and explicit streams",
  (mode, constant) => {
    for (const ids of [undefined, [5, 1, 4, 3, 0, 2]]) {
      const geometry = new T.BufferGeometry();
      geometry.setAttribute(
        "position",
        new T.BufferAttribute(new Float32Array(18), 3),
      );
      if (ids) geometry.setIndex(ids);
      const converted = toTrianglesDrawMode(geometry, constant);
      expect(oriented(expandDrawIndices(mode, 6, ids))).toEqual(
        oriented(converted.index.array),
      );
      converted.dispose();
      geometry.dispose();
    }
  },
);
