import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { Group } from "@fourjs/scene";
import {
  pickFromNode,
  StaticTriangleIndex,
  TrianglePickPool,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([true, false])(
  "uses live element intervals for direct and BVH picks (indexed=%s)",
  (indexed) => {
    const positions = new Float32Array([
      -1, -1, -2, 1, -1, -2, 0, 1, -2, -1, -1, -4, 1, -1, -4, 0, 1, -4,
    ]);
    const indices = indexed ? new Uint16Array([3, 4, 5, 0, 1, 2]) : undefined;
    const drawRange = { start: 0, count: Infinity };
    const native = { positions, indices, drawRange };
    const index = new StaticTriangleIndex(native);
    const candidate = {
      node: new Group(),
      boundsMin: new Vector3(-1, -1, -4),
      boundsMax: new Vector3(1, 1, -2),
    };
    const viewer = new Group();
    for (const [start, count] of [
      [0, Infinity],
      [3, 3],
      [0, 3],
      [1, 3],
      [3, 0],
      [9, 3],
    ]) {
      Object.assign(drawRange, { start, count });
      // The nearest r187 hit, or null.
      const expected = recording(
        `indexed=${indexed} start=${start} count=${count}`,
      );
      for (const fields of [{ triangles: native }, { triangleIndex: index }]) {
        const actual = pickFromNode(
          viewer,
          [{ ...candidate, ...fields }],
          [],
          new TrianglePickPool(),
        )[0];
        expect(actual?.distance).toEqual(expected?.distance);
        expect(actual?.surface?.faceIndex).toEqual(expected?.faceIndex);
      }
    }
  },
);

it("rejects fractional draw intervals in both picking paths", () => {
  const triangles = {
    positions: new Float32Array([-1, -1, -1, 1, -1, -1, 0, 1, -1]),
    drawRange: { start: 0.5, count: 3 },
  };
  const index = new StaticTriangleIndex(triangles);
  const candidate = {
    node: new Group(),
    boundsMin: new Vector3(-1, -1, -1),
    boundsMax: new Vector3(1, 1, -1),
  };
  for (const [start, count] of [
    [0.5, 3],
    [0, NaN],
  ]) {
    Object.assign(triangles.drawRange, { start, count });
    for (const fields of [{ triangles }, { triangleIndex: index }])
      expect(() =>
        pickFromNode(new Group(), [{ ...candidate, ...fields }]),
      ).toThrow(RangeError);
  }
});
