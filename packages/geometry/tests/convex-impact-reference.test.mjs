import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  ConvexHull,
  fractureConvexHull,
  measureConvexHull,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([1, 2, 3])(
  "matches r187 cube fragments after %i radial passes",
  (passes) => {
    const impact = new Vector3(0.5, 1, 0),
      axis = new Vector3(0, 1, 0);
    // World-space corners of r187's BoxGeometry and of the ConvexObjectBreaker pieces,
    // recorded with Math.random fixed at 0.5.
    const hullOf = (points) =>
      new ConvexHull(points.map((p) => new Vector3(...p)));
    const native = fractureConvexHull(hullOf(reference("cube")), impact, axis, {
      radialPasses: passes,
      randomPasses: 0,
      random: () => 0.5,
    });
    const ordered = (hulls) =>
      hulls
        .map(measureConvexHull)
        .sort(
          (a, b) =>
            Math.round(a.centroid.z * 1e6) - Math.round(b.centroid.z * 1e6) ||
            a.centroid.x - b.centroid.x,
        );
    const actual = ordered(native),
      expected = ordered(reference(`${passes} passes`).map(hullOf));
    expect(actual).toHaveLength(2 ** passes);
    for (let i = 0; i < actual.length; i++) {
      expect(actual[i].volume).toBeCloseTo(expected[i].volume, 6);
      for (const axis of ["x", "y", "z"])
        expect(actual[i].centroid[axis]).toBeCloseTo(
          expected[i].centroid[axis],
          6,
        );
    }
  },
);
