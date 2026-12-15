import { it, expect } from "vitest";
import * as T from "three";
import { Box3, Sphere, Vector3 } from "@fourjs/math";
import { setBoxFromObject } from "@fourjs/render";
import { resolveWorldTransform } from "@fourjs/scene";
import {
  parseThreeObject,
  cloneSceneNode,
  SceneRaycaster,
} from "../src/index.js";

it("retains per-instance colors, bounds and hits when transforms change after copy", () => {
  const geometry = new T.PlaneGeometry(2, 2);
  const source = new T.InstancedMesh(geometry, new T.MeshBasicMaterial(), 3);
  for (let i = 0; i < 3; i++) {
    source.setColorAt(i, new T.Color(i / 4, 0.5, 1));
    source.setMatrixAt(i, new T.Matrix4().makeTranslation(0, 0, -i));
  }
  source.computeBoundingBox();
  source.computeBoundingSphere();
  const ref = new T.InstancedMesh(geometry, source.material, 3);
  ref.copy(source);
  const asset = parseThreeObject(source.toJSON());
  try {
    const native = cloneSceneNode(asset.root);
    source.setMatrixAt(0, new T.Matrix4().makeTranslation(5, 0, 0));
    asset.root.children[0].transform.setLocalMatrix(
      resolveWorldTransform(asset.root.children[1]),
    );
    const box = setBoxFromObject(new Box3(), native),
      sphere = new Sphere().makeEmpty();
    expect(box.min.toArray()).toEqual(source.boundingBox.min.toArray());
    expect(box.max.toArray()).toEqual(source.boundingBox.max.toArray());
    for (const [i, m] of native.children.entries()) {
      const rgb = new T.Color();
      ref.getColorAt(i, rgb);
      expect(Array.from(m.material.color).slice(0, 3)).toEqual(rgb.toArray());
      const bound = m.geometry.computeBounds();
      sphere.union(
        new Sphere()
          .set(bound.center, bound.radius)
          .applyMatrix4(resolveWorldTransform(m)),
      );
    }
    expect(sphere.radius).toBeCloseTo(ref.boundingSphere.radius, 6);
    sphere.center
      .toArray()
      .forEach((v, i) =>
        expect(v).toBeCloseTo(ref.boundingSphere.center.toArray()[i], 10),
      );
    const rq = new T.Raycaster(
      new T.Vector3(0.1, 0.25, 4),
      new T.Vector3(0, 0, -1),
    );
    const expected = [];
    ref.raycast(rq, expected);
    const query = new SceneRaycaster().set(
      new Vector3(0.1, 0.25, 4),
      new Vector3(0, 0, -1),
    );
    const copiedHits = query.intersectObject(native);
    expect(copiedHits.map((h) => h.distance)).toEqual(
      expected.map((h) => h.distance),
    );
    expect(copiedHits.map((h) => native.children.indexOf(h.object))).toEqual(
      expected.map((h) => h.instanceId),
    );
  } finally {
    asset.dispose();
    source.dispose();
    ref.dispose();
    geometry.dispose();
  }
});

it("reads and writes independent instance morphs, including a nonzero base contribution", () => {
  const geometry = new T.BufferGeometry().setFromPoints([
    new T.Vector3(),
    new T.Vector3(1, 0, 0),
    new T.Vector3(0, 1, 0),
  ]);
  geometry.morphAttributes.position = [
    new T.Float32BufferAttribute([1, 0, 0, 3, 0, 0, 2, 1, 0], 3),
    new T.Float32BufferAttribute([0, 0, 2, 1, 0, 2, 0, 1, 2], 3),
  ];
  const ref = new T.InstancedMesh(geometry, new T.MeshBasicMaterial(), 2);
  const asset = parseThreeObject(ref.toJSON());
  try {
    const carrier = new T.Mesh(geometry);
    const weights = [
      [0.125, 0.625],
      [0.75, 0.25],
    ];
    for (const [i, w] of weights.entries()) {
      carrier.morphTargetInfluences = w.slice();
      ref.setMorphAt(i, carrier);
      asset.root.children[i].morphTargetWeights.set(w);
    }
    for (const i of [1, 0, 1]) {
      const native = asset.root.children[i];
      ref.getMorphAt(i, carrier);
      expect(Array.from(native.morphTargetWeights)).toEqual(
        carrier.morphTargetInfluences,
      );
      const posed = native.updateCpuGeometry(undefined, undefined, true);
      for (let v = 0; v < 3; v++)
        expect(Array.from(posed.positions.slice(v * 3, v * 3 + 3))).toEqual(
          carrier.getVertexPosition(v, new T.Vector3()).toArray(),
        );
    }
  } finally {
    asset.dispose();
    ref.dispose();
    geometry.dispose();
  }
});
