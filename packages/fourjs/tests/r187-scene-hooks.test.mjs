import * as T from "three";
import { it, expect, vi } from "vitest";
import { ParametricTrajectory } from "@fourjs/motion";
import { parseThreeObject } from "../src/three-object.js";

it("requires a point implementation for the base curve and compares a supplied parameterization", () => {
  const ref = new T.Curve();
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(ref.getPoint(0.5)).toBeUndefined();
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining("getPoint() not implemented"),
    );
  } finally {
    warning.mockRestore();
  }
  // Native trajectories require the position function at construction.
  const native = new ParametricTrajectory({
    duration: 1,
    position: (t, out) => out.set(2 * t, t * t, 1 - t),
  });
  ref.getPoint = (t) => new T.Vector3(2 * t, t * t, 1 - t);
  const points = ref.getPoints(8);
  points.forEach((p, i) =>
    expect(native.samplePosition(i / 8).toArray()).toEqual(p.toArray()),
  );
});

it("does not create a shared influence array or discard per-instance poses when refreshing morph targets", () => {
  const g = new T.BufferGeometry().setFromPoints([
    new T.Vector3(),
    new T.Vector3(1, 0, 0),
    new T.Vector3(0, 1, 0),
  ]);
  g.morphAttributes.position = [
    new T.Float32BufferAttribute([0, 0, 1, 1, 0, 2, 0, 1, 3], 3),
  ];
  const ref = new T.InstancedMesh(g, new T.MeshBasicMaterial(), 2);
  const carrier = new T.Mesh(g, ref.material);
  const asset = parseThreeObject(ref.toJSON());
  try {
    const weights = [0.25, 0.75];
    for (const [i, w] of weights.entries()) {
      carrier.morphTargetInfluences[0] = w;
      ref.setMorphAt(i, carrier);
      asset.root.children[i].morphTargetWeights[0] = w;
    }
    const texture = ref.morphTexture;
    ref.updateMorphTargets();
    expect(ref.morphTexture).toBe(texture);
    expect(ref.morphTargetInfluences).toBeUndefined();
    for (const [i, draw] of asset.root.children.entries()) {
      ref.getMorphAt(i, carrier);
      const positions = draw.updateCpuGeometry(
        undefined,
        undefined,
        true,
      ).positions;
      expect(positions[8]).toBe(
        carrier.getVertexPosition(2, new T.Vector3()).z,
      );
      expect(positions[8]).toBe(3 * weights[i]);
    }
  } finally {
    asset.dispose();
    ref.dispose();
    ref.material.dispose();
    g.dispose();
  }
});
