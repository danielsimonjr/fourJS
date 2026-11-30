import { BoxGeometry, Mesh, Vector3 } from "three";
import { ConvexObjectBreaker } from "three/addons/misc/ConvexObjectBreaker.js";
import { expect, it, vi } from "vitest";
import {
  ConvexHull,
  fractureConvexHull,
  measureConvexHull,
} from "../src/index.js";

it.each([1, 2, 3])(
  "matches r187 cube fragments after %i radial passes",
  (passes) => {
    const mesh = new Mesh(new BoxGeometry(2, 2, 2));
    const impact = new Vector3(0.5, 1, 0),
      axis = new Vector3(0, 1, 0);
    const breaker = new ConvexObjectBreaker();
    breaker.prepareBreakableObject(mesh, 8, new Vector3(), new Vector3(), true);
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    let pieces;
    try {
      pieces = breaker.subdivideByImpact(mesh, impact, axis, passes - 1, 0);
    } finally {
      random.mockRestore();
    }
    function hullOf(mesh) {
      const positions = mesh.geometry.attributes.position;
      return new ConvexHull(
        Array.from({ length: positions.count }, (_, i) =>
          new Vector3().fromBufferAttribute(positions, i).add(mesh.position),
        ),
      );
    }
    try {
      const native = fractureConvexHull(hullOf(mesh), impact, axis, {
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
        expected = ordered(pieces.map(hullOf));
      expect(actual).toHaveLength(2 ** passes);
      expect(expected).toHaveLength(2 ** passes);
      for (let i = 0; i < actual.length; i++) {
        expect(actual[i].volume).toBeCloseTo(expected[i].volume, 6);
        for (const axis of ["x", "y", "z"])
          expect(actual[i].centroid[axis]).toBeCloseTo(
            expected[i].centroid[axis],
            6,
          );
      }
    } finally {
      for (const piece of pieces) piece.geometry.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  },
);
