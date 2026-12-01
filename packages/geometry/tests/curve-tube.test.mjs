import { expect, it } from "vitest";
import {
  CatmullRomCurve3,
  CubicBezierCurve3,
  TubeGeometry,
  Vector3,
} from "three";
import { curveTubeGeometry } from "../src/index.js";
const points = [
  [2, 1, 0],
  [-1, 4, 2],
  [1, -2, 3],
  [3, 0, 1],
].map((p) => new Vector3(...p));
it.each([false, true])(
  "transports actual r187 curve tangents with closed=%s",
  (closed) => {
    const path = closed
      ? new CatmullRomCurve3(points, true)
      : new CubicBezierCurve3(...points);
    const actual = curveTubeGeometry(path, {
        closed,
        tubularSegments: 7,
        radialSegments: 5,
        radius: 0.4,
      }),
      ref = new TubeGeometry(path, 7, 0.4, 5, closed);
    try {
      expect(actual.indices).toEqual(ref.index.array);
      expect(actual.uvs).toEqual(ref.attributes.uv.array);
      for (const [a, b] of [
        [actual.positions, ref.attributes.position.array],
        [actual.normals, ref.attributes.normal.array],
      ])
        for (let i = 0; i < a.length; i++) expect(a[i]).toBeCloseTo(b[i], 5);
    } finally {
      actual.dispose();
      ref.dispose();
    }
  },
);
it("uses default tube subdivisions and rejects invalid samples", () => {
  const p = new CubicBezierCurve3(...points);
  const g = curveTubeGeometry(p);
  expect(g.vertexCount).toBe(65 * 9);
  g.dispose();
  expect(() => curveTubeGeometry(p, { radius: NaN })).toThrow(/radius/);
  expect(() =>
    curveTubeGeometry({
      getPointAt: () => ({ x: NaN, y: 0, z: 0 }),
      getTangentAt: () => ({ x: 1, y: 0, z: 0 }),
    }),
  ).toThrow(/positions/);
});
