import { expect, it } from "vitest";
import { catmullRom, cubicBezier, quadraticBezier } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([-2, 0, 0.1, 0.38, 0.5, 1, 1.75])(
  "matches the r187 scalar interpolants at %s",
  (t) => {
    const r187 = recording.inOrder(`scalar interpolants ${t}`);

    for (const knots of [
      [1, -3, 2, 4],
      [5, 5, 5, 5],
      [-1, -1, 3, 3],
      [0.25, 0.7, -0.6, -2],
    ]) {
      expect(catmullRom(t, ...knots)).toBeCloseTo(r187("CatmullRom"), 12);
      expect(cubicBezier(t, ...knots)).toBeCloseTo(r187("CubicBezier"), 12);
      expect(quadraticBezier(t, ...knots)).toBeCloseTo(
        r187("QuadraticBezier"),
        12,
      );
    }
  },
);
