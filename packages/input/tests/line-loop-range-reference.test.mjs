import { expect, it } from "vitest";
import * as Three from "three";
import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { createPrimitivePickable, pickFromNode } from "../src/index.js";

it.each([true, false])(
  "picks a line loop's closing segment for a single visible entry (indexed=%s)",
  (indexed) => {
    const positions = new Float32Array([3, 0, -2, 0.25, 0, -3, -0.125, 0, -4]);
    const indices = indexed ? new Uint16Array([1, 2, 0]) : undefined;
    const geometry = new Three.BufferGeometry().setAttribute(
      "position",
      new Three.BufferAttribute(positions, 3),
    );
    if (indices) geometry.setIndex(new Three.BufferAttribute(indices, 1));
    const ref = new Three.LineLoop(geometry);
    const rq = new Three.Raycaster(
      new Three.Vector3(),
      new Three.Vector3(0, 0, -1),
    );
    const node = Object.assign(new Group(), {
      geometry: {
        positions,
        indices,
        mode: "lines",
        drawRange: geometry.drawRange,
        computeBounds: () => ({
          min: new Vector3(-1, -1, -4),
          max: new Vector3(3, 1, -2),
        }),
      },
    });
    const viewer = new Group();
    geometry.setDrawRange(1, 1);
    for (const threshold of [0, 0.25, 1]) {
      rq.params.Line.threshold = threshold;
      const expected = rq.intersectObject(ref);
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
      ).toEqual(
        expected.map((hit) => [hit.index, hit.distance, hit.point.toArray()]),
      );
      for (const kind of ["line-strip", "line-segments"])
        expect(
          pickFromNode(viewer, [
            createPrimitivePickable(node, { kind, threshold }),
          ]),
        ).toHaveLength(0);
    }
    geometry.setDrawRange(1, 0);
    expect(
      pickFromNode(viewer, [
        createPrimitivePickable(node, { kind: "line-loop" }),
      ]),
    ).toHaveLength(0);
  },
);
