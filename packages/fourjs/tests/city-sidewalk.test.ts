import { expect, it } from "vitest";
import { sidewalkGeometry } from "../src/city-sidewalk.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function surface(positions: ArrayLike<number>, indices?: ArrayLike<number>) {
  const points = new Set<string>();
  let volume = 0;
  const size = indices?.length ?? positions.length / 3;
  for (let i = 0; i < size; i += 3) {
    const triangle = [];
    for (let j = 0; j < 3; j++) {
      const k = (indices?.[i + j] ?? i + j) * 3;
      const p = [positions[k], positions[k + 1], positions[k + 2]];
      points.add(p.map((v) => Math.round(v * 1e4)).join(","));
      triangle.push(p);
    }
    const [a, b, c] = triangle;
    volume +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) +
        a[1] * (b[2] * c[0] - b[0] * c[2]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6;
  }
  return { points, volume };
}
it.each([{}, { width: 20, depth: 15, height: 0.3, curbWidth: 0.7, radius: 2 }])(
  "matches rounded slab and curb positions and enclosed volumes",
  (opts) => {
    const r187 = recording.inOrder(`sidewalk ${JSON.stringify(opts)}`);
    const { slab, curb } = sidewalkGeometry(opts);
    try {
      for (const g of [slab, curb]) {
        const geometry = r187("part"),
          expected = surface(geometry.positions, geometry.indices),
          actual = surface(g.positions, g.indices);
        expect(actual.points).toEqual(expected.points);
        expect(actual.volume).toBeCloseTo(expected.volume, 3);
      }
    } finally {
      slab.dispose();
      curb.dispose();
    }
  },
);
it("rejects invalid dimensions", () => {
  expect(() => sidewalkGeometry({ width: 1, curbWidth: 0.8 })).toThrow();
});
