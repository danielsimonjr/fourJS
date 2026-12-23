import { expect, it } from "vitest";
import { curveTubeGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
/** An r187 CatmullRomCurve3 (closed) or CubicBezierCurve3 (open), recorded at eight arc-length fractions. */
function sampledCurve({ points, tangents }) {
  const at = (rows) => (fraction) => {
    const row = Math.round(fraction * (rows.length - 1));
    if (Math.abs(row - fraction * (rows.length - 1)) > 1e-9)
      throw new RangeError(`No recorded curve sample at ${fraction}.`);
    const [x, y, z] = rows[row];
    return { x, y, z };
  };
  return { getPointAt: at(points), getTangentAt: at(tangents) };
}
it.each([false, true])(
  "transports actual r187 curve tangents with closed=%s",
  (closed) => {
    const ref = reference(`closed=${closed}`);
    const actual = curveTubeGeometry(sampledCurve(ref.curve), {
      closed,
      tubularSegments: 7,
      radialSegments: 5,
      radius: 0.4,
    });
    try {
      expect(actual.indices).toEqual(ref.indices);
      expect(actual.uvs).toEqual(ref.uvs);
      for (const [a, b] of [
        [actual.positions, ref.positions],
        [actual.normals, ref.normals],
      ])
        for (let i = 0; i < a.length; i++) expect(a[i]).toBeCloseTo(b[i], 5);
    } finally {
      actual.dispose();
    }
  },
);
it("uses default tube subdivisions and rejects invalid samples", () => {
  const p = {
    getPointAt: (u) => ({ x: Math.sin(u), y: Math.cos(u), z: 0 }),
    getTangentAt: (u) => ({ x: Math.cos(u), y: -Math.sin(u), z: 0 }),
  };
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
