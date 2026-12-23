import { expect, it } from "vitest";
import { Ray, Vector3 } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 on shared edges for each dominant axis, winding and ray direction", () => {
  const r187 = recording.inOrder("shared edges for each dominant axis");

  const seed = [
    [66, 148, -15],
    [-121, -93, -16],
    [-112, 81, 28],
    [-33, -86, -69],
  ];
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const [a, b, c, origin] = seed.map(
        (row) =>
          new Vector3(...[0, 1, 2].map((i) => sign * row[(i + axis) % 3])),
      );
      const d = a.clone().add(b).sub(c);
      const point = a.clone().lerp(b, 0.8046440596226603);
      const direction = point.clone().sub(origin).normalize();
      for (const scale of [1, 4]) {
        const ray = new Ray(origin, direction.clone().multiplyScalar(scale));
        let hits = 0;
        for (const cull of [false, true])
          for (const vertices of [
            [c, a, b],
            [d, b, a],
            [b, a, c],
            [a, b, d],
          ]) {
            const target = new Vector3(17, 18, 19);
            const actual = ray.intersectTriangle(...vertices, cull, target);
            expect(Boolean(actual)).toBe(Boolean(r187("expected")));
            if (r187("expected 2")) {
              if (!cull) hits++;
              for (const axis of ["x", "y", "z"])
                expect(actual[axis]).toBeCloseTo(r187("axis"), 10);
            } else expect(target.toArray()).toEqual([17, 18, 19]);
          }
        expect(hits).toBeGreaterThan(0);
      }
    }
});
