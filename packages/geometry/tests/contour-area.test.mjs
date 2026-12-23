import { expect, it } from "vitest";
import { Vector2 } from "@fourjs/math";
import { isContourClockwise, signedContourArea } from "../src/index.js";
it("matches r187 signed area and winding including implicit and explicit closure", () => {
  // Areas are three r187 ShapeUtils.area; its isClockWise is true only for a negative one.
  const fixtures = [
    [0, []],
    [0, [[1, 2]]],
    [
      0,
      [
        [0, 1],
        [3, 1],
      ],
    ],
    [
      0,
      [
        [0, 0],
        [5, 0],
        [2, 0],
      ],
    ],
    [
      7,
      [
        [0, 0],
        [4, 0],
        [4, 2],
        [2, 1],
        [0, 3],
      ],
    ],
    [
      0,
      [
        [0, 0],
        [3, 3],
        [0, 3],
        [3, 0],
      ],
    ],
    [
      12,
      [
        [2.5, -4.5],
        [3, -2],
        [-0.5, -1],
        [-3, -3],
      ],
    ],
  ];
  for (const [area, coords] of fixtures) {
    const p = coords.map(([x, y]) => new Vector2(x, y));
    for (const [ring, expected] of [
      [p, area],
      [[...p].reverse(), area && -area],
      ...(p.length ? [[[...p, p[0]], area]] : []),
    ]) {
      expect(signedContourArea(ring)).toBe(expected);
      expect(isContourClockwise(ring)).toBe(expected < 0);
    }
  }
});
