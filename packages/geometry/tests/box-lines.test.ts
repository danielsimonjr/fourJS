import { expect, it } from "vitest";
import { boxLineGeometry } from "../src/index.js";

it("draws only twelve box edges by default", () => {
  const g = boxLineGeometry();
  expect(g.mode).toBe("lines");
  expect(g.drawCount).toBe(24);
  expect(new Set(g.positions)).toEqual(new Set([-0.5, 0.5]));
});

it("draws the grid lines across each face once, without diagonals", () => {
  const g = boxLineGeometry({
    width: 6,
    height: 4,
    depth: 2,
    widthSegments: 3,
    heightSegments: 2,
  });
  const drawn = new Set<string>();
  const half = [3, 2, 1];
  for (let i = 0; i < g.positions.length; i += 6) {
    const a = g.positions.slice(i, i + 3),
      b = g.positions.slice(i + 3, i + 6);
    const direction = a.findIndex((x, j) => x !== b[j]);
    expect(direction).toBeGreaterThanOrEqual(0);
    expect(a[direction]).toBe(-half[direction]);
    expect(b[direction]).toBe(half[direction]);
    expect(a.some((x, j) => j !== direction && Math.abs(x) === half[j])).toBe(
      true,
    );
    expect(a.every((x, j) => j === direction || x === b[j])).toBe(true);
    drawn.add([a, b].join("/"));
  }
  expect(drawn.size).toBe(24);
  expect(g.drawCount).toBe(2 * drawn.size);
  expect(() => boxLineGeometry({ depthSegments: 0 })).toThrow(RangeError);
});
