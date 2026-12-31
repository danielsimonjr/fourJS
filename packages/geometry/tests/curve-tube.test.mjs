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

it("captures the actual transported frames without sampling the path again", () => {
  let tangents = 0;
  const captured = [];
  const tube = curveTubeGeometry(
    {
      getPointAt: (u) => ({ x: 0, y: 0, z: u }),
      getTangentAt() {
        tangents++;
        return { x: 0, y: 0, z: 1 };
      },
    },
    {
      tubularSegments: 3,
      radialSegments: 4,
      onFrames: (frames) => captured.push(frames),
    },
  );
  try {
    expect(captured).toHaveLength(1);
    expect(tangents).toBe(4);
    const [frames] = captured;
    expect(frames.tangents).toHaveLength(4);
    for (const [i, t] of frames.tangents.entries()) {
      const start = 3 * i * 5;
      expect(t.z).toBe(1);
      expect(t.dot(frames.binormals[i])).toBe(0);
      expect(frames.normals[i].dot(frames.binormals[i])).toBe(0);
      expect(frames.normals[i].z).toBe(0);
      // The first sample around a ring is the opposite of its normal.
      const first = Array.from(tube.normals.slice(start, start + 3));
      expect(first.map((x) => x || 0)).toEqual(
        frames.normals[i].toArray().map((x) => -x || 0),
      );
    }
    frames.normals[0].set(0, 0, 0);
    expect(Math.hypot(...tube.normals.slice(0, 3))).toBeCloseTo(1);
  } finally {
    tube.dispose();
  }
});
