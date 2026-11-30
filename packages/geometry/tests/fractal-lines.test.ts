import { expect, it } from "vitest";
import { hilbertGeometry, gosperGeometry } from "../src/index.js";
it("visits each grid point once using equal adjacent steps", () => {
  for (const d of [2, 3] as const) {
    const g = hilbertGeometry(d, { order: 3, size: 2 });
    expect(g.vertexCount).toBe((2 ** d) ** 3);
    const points = new Set<string>();
    for (let i = 0; i < g.vertexCount; i++) {
      const p = g.positions.slice(3 * i, 3 * i + 3);
      points.add(p.join(","));
      if (i)
        expect(
          Math.hypot(...p.map((x, k) => x - g.positions[3 * (i - 1) + k])),
        ).toBe(0.5);
    }
    expect(points.size).toBe(g.vertexCount);
    expect(g.indices!.length).toBe(2 * (g.vertexCount - 1));
  }
  expect(() => hilbertGeometry(2, { cornerOrder: [1, 1, 2, 3] })).toThrow();
  expect(() => hilbertGeometry(3, { order: 10 })).toThrow();
});
it("builds Gosper paths without intermediate expansion strings", () => {
  const g = gosperGeometry(2, 3);
  expect(g.vertexCount).toBe(343);
  for (let i = 3; i < g.positions.length; i += 3)
    expect(
      Math.hypot(
        g.positions[i] - g.positions[i - 3],
        g.positions[i + 1] - g.positions[i - 2],
      ),
    ).toBeCloseTo(2, 4);
  expect(() => gosperGeometry(Infinity)).toThrow();
  expect(() => hilbertGeometry(2, { order: 0 })).toThrow();
});
