import { expect, it } from "vitest";
import { computePathFrames, Vector3 } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("matches r187 parallel transport and seam correction on spatial paths", () => {
  const r187 = recording.inOrder("parallel transport and seam correction");

  for (const closed of [false, true]) {
    const path = {
      getTangentAt() {
        const { x, y, z } = r187("getTangentAt");
        return new Vector3(x, y, z);
      },
    };
    const a = computePathFrames(path, 22, closed);
    for (const key of ["normals", "binormals", "tangents"] as const)
      for (let i = 0; i <= 22; i++) {
        expect(a[key][i].toArray()).toEqual(
          r187<number[]>("key").map((n) => expect.closeTo(n, 8)),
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
