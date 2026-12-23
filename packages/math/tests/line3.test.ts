import { describe, expect, it } from "vitest";
import { Line3, Matrix4, Vector3 } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

describe("Line3", () => {
  it("retains constructor arguments, copies endpoint values and extrapolates", () => {
    const a = new Vector3(1, 2, 3),
      b = new Vector3(1, 5, 7),
      line = new Line3(a, b);
    expect(line.start).toBe(a);
    expect(line.end).toBe(b);
    expect(line.distanceSq()).toBe(25);
    expect(line.distance()).toBe(5);
    const out = new Vector3();
    expect(line.getCenter(out)).toBe(out);
    expect(out.equalsApprox(new Vector3(1, 3.5, 5))).toBe(true);
    expect(line.delta(out).equalsApprox(new Vector3(0, 3, 4))).toBe(true);
    expect(line.at(2, out).equalsApprox(new Vector3(1, 8, 11))).toBe(true);
    expect(line.closestPointToPointParameter(out, false)).toBe(2);
    expect(line.closestPointToPoint(out, true, out).equalsApprox(b)).toBe(true);
    const copy = new Line3().copy(line);
    expect(copy.equals(line.clone())).toBe(true);
    line.set(b, a);
    expect(line.equals(copy)).toBe(false);
    expect(line.start.equalsApprox(copy.end)).toBe(true);
    expect(line.end.equalsApprox(copy.start)).toBe(true);
    expect(new Line3().closestPointToPointParameter(b, true)).toBe(0);
  });

  it("matches Three.js r187 witnesses for interior, boundary, parallel and collapsed segments", () => {
    // Coordinates below are the expected witness pair and squared distance.
    const cases = [
      [[0, 0, 0], [2, 0, 0], [1, -1, 1], [1, 1, 1], [1, 0, 0], [1, 0, 1], 1],
      [[0, 0, 0], [2, 0, 0], [3, 1, 0], [3, 2, 0], [2, 0, 0], [3, 1, 0], 2],
      [[0, 0, 0], [2, 0, 0], [3, 2, 0], [3, 1, 0], [2, 0, 0], [3, 1, 0], 2],
      [[0, 0, 0], [2, 0, 0], [1, 0, 0], [4, 0, 0], [1, 0, 0], [1, 0, 0], 0],
      [[2, 1, 0], [2, 1, 0], [1, 0, 0], [4, 0, 0], [2, 1, 0], [2, 0, 0], 1],
      [[1, 0, 0], [4, 0, 0], [2, 1, 0], [2, 1, 0], [2, 0, 0], [2, 1, 0], 1],
      [[1, 0, 0], [1, 0, 0], [2, 1, 0], [2, 1, 0], [1, 0, 0], [2, 1, 0], 2],
    ] as const;
    for (const [a, b, c, d, p, q, squared] of cases) {
      const first = new Line3(new Vector3(...a), new Vector3(...b));
      const second = new Line3(new Vector3(...c), new Vector3(...d));
      const left = new Vector3(),
        right = new Vector3();
      expect(first.distanceSqToLine3(second)).toBe(squared);
      expect(first.distanceSqToLine3(second, left, right)).toBe(squared);
      expect(left.equalsApprox(new Vector3(...p))).toBe(true);
      expect(right.equalsApprox(new Vector3(...q))).toBe(true);
    }
  });

  it("applies the full homogeneous transform including perspective division", () => {
    const matrix = new Matrix4();
    matrix.elements[3] = 1;
    const line = new Line3(new Vector3(1, 2, 4), new Vector3(3, 8, 16));
    expect(line.applyMatrix4(matrix)).toBe(line);
    expect(line.start.equalsApprox(new Vector3(0.5, 1, 2))).toBe(true);
    expect(line.end.equalsApprox(new Vector3(0.75, 2, 4))).toBe(true);
  });
});

it("matches r187 closest witnesses and projections across 1000 seeded pairs", () => {
  const r187 = recording.inOrder("closest witnesses and projections across");

  let seed = 3041;
  const next = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 30 - 2;
  };
  const vector = () => new Vector3(next(), next(), next());
  const here = new Vector3(),
    there = new Vector3();
  for (let i = 0; i < 1000; i++) {
    const first = new Line3(vector(), vector()),
      second = new Line3(vector(), vector());
    expect(first.distanceSqToLine3(second, here, there)).toBeCloseTo(
      r187("distanceSqToLine3"),
      12,
    );
    expect(
      here.distanceTo(
        new Vector3(r187("refHere.x"), r187("refHere.y"), r187("refHere.z")),
      ),
    ).toBeLessThan(1e-12);
    expect(
      there.distanceTo(
        new Vector3(r187("refThere.x"), r187("refThere.y"), r187("refThere.z")),
      ),
    ).toBeLessThan(1e-12);
    expect(first.closestPointToPointParameter(second.start, false)).toBeCloseTo(
      r187("closestPointToPointParameter"),
      12,
    );
  }
});
