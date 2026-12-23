import { it, expect } from "vitest";
import { ParametricTrajectory } from "@fourjs/motion";
import { parseThreeObject } from "../src/three-object.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("requires a point implementation for the base curve and compares a supplied parameterization", () => {
  // The r187 Curve warns when getPoint is missing. Native trajectories require
  // the position function at construction.
  const native = new ParametricTrajectory({
    duration: 1,
    position: (t, out) => out.set(2 * t, t * t, 1 - t),
  });
  // Curve.getPoints(8) from r187
  const points = [
    [0, 0, 1],
    [0.25, 0.015625, 0.875],
    [0.5, 0.0625, 0.75],
    [0.75, 0.140625, 0.625],
    [1, 0.25, 0.5],
    [1.25, 0.390625, 0.375],
    [1.5, 0.5625, 0.25],
    [1.75, 0.765625, 0.125],
    [2, 1, 0],
  ];
  points.forEach((p, i) =>
    expect(native.samplePosition(i / 8).toArray()).toEqual(p),
  );
});

it("does not create a shared influence array or discard per-instance poses when refreshing morph targets", () => {
  const asset = parseThreeObject(reference("morphed instances"));
  try {
    const weights = [0.25, 0.75];
    for (const [i, w] of weights.entries())
      asset.root.children[i].morphTargetWeights[0] = w;
    for (const [i, draw] of asset.root.children.entries()) {
      const positions = draw.updateCpuGeometry(
        undefined,
        undefined,
        true,
      ).positions;
      // r187 getVertexPosition after getMorphAt
      expect(positions[8]).toBe([0.75, 2.25][i]);
      expect(positions[8]).toBe(3 * weights[i]);
    }
  } finally {
    asset.dispose();
  }
});
