import { expect, it } from "vitest";
import { expandDrawIndices } from "../src/draw-indices.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

// A cyclic rotation changes the first index but preserves winding. Native
// triangle strips retain the most recent vertex in the final position.
function oriented(indices) {
  return Array.from({ length: indices.length / 3 }, (_, i) => {
    const face = Array.from(indices.slice(i * 3, i * 3 + 3));
    const start = face.indexOf(Math.min(...face));
    return [...face.slice(start), ...face.slice(0, start)];
  });
}
it.each([["triangle-strip"], ["triangle-fan"]])(
  "matches %s faces and winding for implicit and explicit streams",
  (mode) => {
    const r187 = recording.inOrder(
      `faces and winding for implicit and explicit ${mode}`,
    );

    for (const ids of [undefined, [5, 1, 4, 3, 0, 2]]) {
      expect(oriented(expandDrawIndices(mode, 6, ids))).toEqual(
        r187("oriented"),
      );
    }
  },
);
