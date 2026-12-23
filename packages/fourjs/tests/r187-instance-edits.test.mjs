import { it, expect } from "vitest";
import { Box3, Sphere, Vector3 } from "@fourjs/math";
import { setBoxFromObject } from "@fourjs/render";
import { resolveWorldTransform } from "@fourjs/scene";
import {
  parseThreeObject,
  cloneSceneNode,
  SceneRaycaster,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("retains per-instance colors, bounds and hits when transforms change after copy", () => {
  const r187 = recording.inOrder("retains per-instance colors, bounds");

  const asset = parseThreeObject(r187("document"));
  try {
    const native = cloneSceneNode(asset.root);
    asset.root.children[0].transform.setLocalMatrix(
      resolveWorldTransform(asset.root.children[1]),
    );
    const box = setBoxFromObject(new Box3(), native),
      sphere = new Sphere().makeEmpty();
    // three r187 InstancedMesh.boundingBox
    expect(box.min.toArray()).toEqual([-1, -1, -2]);
    expect(box.max.toArray()).toEqual([1, 1, 0]);
    for (const [i, m] of native.children.entries()) {
      expect(Array.from(m.material.color).slice(0, 3)).toEqual(r187("color"));
      const bound = m.geometry.computeBounds();
      sphere.union(
        new Sphere()
          .set(bound.center, bound.radius)
          .applyMatrix4(resolveWorldTransform(m)),
      );
    }
    expect(sphere.radius).toBeCloseTo(r187("sphere radius"), 6);
    sphere.center
      .toArray()
      .forEach((v, i) => expect(v).toBeCloseTo(r187("sphere center"), 10));
    const query = new SceneRaycaster().set(
      new Vector3(0.1, 0.25, 4),
      new Vector3(0, 0, -1),
    );
    const copiedHits = query.intersectObject(native);
    // three r187 InstancedMesh.raycast
    expect(copiedHits.map((h) => h.distance)).toEqual([4, 5, 6]);
    expect(copiedHits.map((h) => native.children.indexOf(h.object))).toEqual([
      0, 1, 2,
    ]);
  } finally {
    asset.dispose();
  }
});

it("reads and writes independent instance morphs, including a nonzero base contribution", () => {
  const r187 = recording.inOrder("reads and writes independent instance");

  const asset = parseThreeObject(r187("document"));
  try {
    const weights = [
      [0.125, 0.625],
      [0.75, 0.25],
    ];
    for (const [i, w] of weights.entries()) {
      asset.root.children[i].morphTargetWeights.set(w);
    }
    for (const i of [1, 0, 1]) {
      const native = asset.root.children[i];
      expect(Array.from(native.morphTargetWeights)).toEqual(r187("weights"));
      const posed = native.updateCpuGeometry(undefined, undefined, true);
      for (let v = 0; v < 3; v++)
        expect(Array.from(posed.positions.slice(v * 3, v * 3 + 3))).toEqual(
          r187("vertex"),
        );
    }
  } finally {
    asset.dispose();
  }
});
