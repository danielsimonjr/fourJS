import { expect, it } from "vitest";
import { CatmullRomCurve3, Vector3 } from "three";
import { computePathFrames } from "../src/index.js";

it("matches r187 parallel transport and seam correction on spatial paths", () => {
  for (const closed of [false, true]) {
    const curve = new CatmullRomCurve3(
      [
        new Vector3(1, 3, 2),
        new Vector3(4, -2, 2),
        new Vector3(3, -2, 4),
        new Vector3(-1, 2, -1),
        new Vector3(0, 1, 2),
      ],
      closed,
    );
    const a = computePathFrames(curve, 22, closed),
      b = curve.computeFrenetFrames(22, closed);
    for (const key of ["normals", "binormals", "tangents"] as const)
      for (let i = 0; i <= 22; i++) {
        expect(a[key][i].toArray()).toEqual(
          b[key][i].toArray().map((n) => expect.closeTo(n, 8)),
        );
      }
  }
});
it("validates zero and nonfinite tangent samples and preserves orthogonality at axis-aligned starts", () => {
  for (const tangent of [
    new Vector3(1, 0, 0),
    new Vector3(0, 1, 0),
    new Vector3(0, 0, 1),
  ]) {
    const frames = computePathFrames({ getTangentAt: () => tangent }, 1);
    expect(frames.normals[0].dot(frames.binormals[1])).toBe(0);
  }
  for (const tangent of [new Vector3(0, 0, 0), new Vector3(NaN, 1, 0)])
    expect(() =>
      computePathFrames({ getTangentAt: () => tangent }, 1),
    ).toThrow();
  expect(() =>
    computePathFrames({ getTangentAt: () => new Vector3(0, 1, 0) }, 0),
  ).toThrow();
});
