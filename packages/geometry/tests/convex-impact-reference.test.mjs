import { BoxGeometry, Mesh, Vector3 } from "three";
import { ConvexObjectBreaker } from "three/addons/misc/ConvexObjectBreaker.js";
import { expect, it } from "vitest";
import {
  ConvexHull,
  fractureConvexHull,
  measureConvexHull,
} from "../src/index.js";

it("matches both r187 fragments of a cube's initial impact cut", () => {
  const mesh = new Mesh(new BoxGeometry(2, 2, 2));
  const impact = new Vector3(1, 1, 0),
    axis = new Vector3(0, 1, 0);
  const breaker = new ConvexObjectBreaker();
  breaker.prepareBreakableObject(mesh, 8, new Vector3(), new Vector3(), true);
  const pieces = breaker.subdivideByImpact(mesh, impact, axis, 0, 0);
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
      radialPasses: 1,
      randomPasses: 0,
      random: () => 0.5,
    });
    const ordered = (hulls) =>
      hulls.map(measureConvexHull).sort((a, b) => a.centroid.z - b.centroid.z);
    const actual = ordered(native),
      expected = ordered(pieces.map(hullOf));
    expect(actual).toHaveLength(2);
    expect(expected).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      expect(actual[i].volume).toBeCloseTo(expected[i].volume, 8);
      for (const axis of ["x", "y", "z"])
        expect(actual[i].centroid[axis]).toBeCloseTo(
          expected[i].centroid[axis],
          8,
        );
    }
  } finally {
    for (const piece of pieces) piece.geometry.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});
