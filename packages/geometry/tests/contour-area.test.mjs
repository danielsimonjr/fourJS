import { expect, it } from "vitest";
import { ShapeUtils, Vector2 } from "three";
import { isContourClockwise, signedContourArea } from "../src/index.js";
it("matches r187 signed area and winding including implicit and explicit closure", () => {
  const fixtures = [
    [],
    [[1, 2]],
    [
      [0, 1],
      [3, 1],
    ],
    [
      [0, 0],
      [5, 0],
      [2, 0],
    ],
    [
      [0, 0],
      [4, 0],
      [4, 2],
      [2, 1],
      [0, 3],
    ],
    [
      [0, 0],
      [3, 3],
      [0, 3],
      [3, 0],
    ],
    [
      [2.5, -4.5],
      [3, -2],
      [-0.5, -1],
      [-3, -3],
    ],
  ];
  for (const coords of fixtures) {
    const p = coords.map(([x, y]) => new Vector2(x, y));
    for (const ring of [
      p,
      [...p].reverse(),
      ...(p.length ? [[...p, p[0]]] : []),
    ]) {
      expect(signedContourArea(ring)).toBe(ShapeUtils.area(ring));
      expect(isContourClockwise(ring)).toBe(ShapeUtils.isClockWise(ring));
    }
  }
});
