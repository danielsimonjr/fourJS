import { expect, it } from "vitest";
import {
  CatmullRom,
  CubicBezier,
  QuadraticBezier,
} from "three/src/extras/core/Interpolations.js";
import { catmullRom, cubicBezier, quadraticBezier } from "../src/index.js";

it.each([-2, 0, 0.1, 0.38, 0.5, 1, 1.75])(
  "matches the r187 scalar interpolants at %s",
  (t) => {
    for (const knots of [
      [1, -3, 2, 4],
      [5, 5, 5, 5],
      [-1, -1, 3, 3],
      [0.25, 0.7, -0.6, -2],
    ]) {
      expect(catmullRom(t, ...knots)).toBeCloseTo(CatmullRom(t, ...knots), 12);
      expect(cubicBezier(t, ...knots)).toBeCloseTo(
        CubicBezier(t, ...knots),
        12,
      );
      expect(quadraticBezier(t, ...knots)).toBeCloseTo(
        QuadraticBezier(t, ...knots),
        12,
      );
    }
  },
);
