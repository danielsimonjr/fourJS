import { expect, it } from "vitest";
import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { createPrimitivePickable, pickFromNode } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([true, false])(
  "picks a line loop's closing segment for a single visible entry (indexed=%s)",
  (indexed) => {
    const positions = new Float32Array([3, 0, -2, 0.25, 0, -3, -0.125, 0, -4]);
    const indices = indexed ? new Uint16Array([1, 2, 0]) : undefined;
    const drawRange = { start: 0, count: Infinity };
    const node = Object.assign(new Group(), {
      geometry: {
        positions,
        indices,
        mode: "lines",
        drawRange,
        computeBounds: () => ({
          min: new Vector3(-1, -1, -4),
          max: new Vector3(3, 1, -2),
        }),
      },
    });
    const viewer = new Group();
    Object.assign(drawRange, { start: 1, count: 1 });
    for (const threshold of [0, 0.25, 1]) {
      // Index, distance and point of each r187 LineLoop hit.
      const expected = recording(`indexed=${indexed} threshold=${threshold}`);
      const pickable = createPrimitivePickable(node, {
        kind: "line-loop",
        threshold,
      });
      const actual = pickFromNode(viewer, [pickable]);
      expect(
        actual.map((hit) => [
          hit.primitive.index,
          hit.distance,
          hit.point.toArray(),
        ]),
      ).toEqual(expected);
      for (const kind of ["line-strip", "line-segments"])
        expect(
          pickFromNode(viewer, [
            createPrimitivePickable(node, { kind, threshold }),
          ]),
        ).toHaveLength(0);
    }
    drawRange.count = 0;
    expect(
      pickFromNode(viewer, [
        createPrimitivePickable(node, { kind: "line-loop" }),
      ]),
    ).toHaveLength(0);
  },
);
