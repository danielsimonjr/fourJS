import { it, expect } from "vitest";
import * as T from "three";
import {
  captureSkeletonBindPose,
  restoreSkeletonBindPose,
  Bone,
  Group,
} from "@fourjs/scene";
import { stageSkinPalette } from "@fourjs/render";
import { Vector3 } from "@fourjs/math";
import {
  parseThreeObject,
  writeThreeObject,
  SceneRaycaster,
  cloneSceneNode,
} from "../src/index.js";

it("captures moved bind frames, stages joint matrices in bone order and restores local poses", () => {
  const root = new Group(),
    a = new Bone(),
    b = new Bone();
  const scene = new T.Group(),
    base = new T.Bone(),
    tip = new T.Bone();
  root.add(a);
  a.add(b);
  scene.add(base);
  base.add(tip);
  a.name = base.name = "arm";
  b.name = tip.name = "finger";
  a.position.set(1, 2, 3);
  base.position.set(1, 2, 3);
  b.position.set(0, 1, 0);
  tip.position.set(0, 1, 0);
  scene.updateMatrixWorld(true);
  const ref = new T.Skeleton([base, tip]);
  a.position.set(2, 2, 3);
  base.position.x = 2;
  scene.updateMatrixWorld(true);
  ref.calculateInverses();
  const native = captureSkeletonBindPose([a, b], root);
  expect(native.inverseBindMatrices).toEqual(
    Float32Array.from(ref.boneInverses.flatMap((m) => m.elements)),
  );
  const copy = native.clone(),
    rcopy = ref.clone();
  expect(copy.bones[1] === b).toBe(rcopy.bones[1] === tip);
  expect(copy.jointMatrices).not.toBe(native.jointMatrices);
  expect(rcopy.boneMatrices).not.toBe(ref.boneMatrices);
  for (const name of ["finger", "unknown"]) {
    expect(native.bones.indexOf(native.getBoneByName(name))).toBe(
      ref.bones.indexOf(ref.getBoneByName(name)),
    );
  }
  ref.init();
  expect(native.jointMatrices).toHaveLength(ref.boneMatrices.length);
  ref.computeBoneTexture();
  try {
    for (const step of [0.3, 0.75]) {
      tip.position.y = 1 + step;
      b.position.set(0, 1 + step, 0);
      base.rotation.z = step;
      a.rotation.setFromAxisAngle(new Vector3(0, 0, 1), step);
      scene.updateMatrixWorld(true);
      native.update(root);
      ref.update();
      const data = new Float32Array(ref.boneTexture.image.data.length).fill(
        123,
      );
      stageSkinPalette(native.jointMatrices, data);
      data.forEach((v, i) =>
        expect(v).toBeCloseTo(ref.boneTexture.image.data[i], 5),
      );
    }
    ref.pose();
    restoreSkeletonBindPose(native, root);
    expect(a.position.toArray()).toEqual(base.position.toArray());
    expect(b.position.toArray()).toEqual(tip.position.toArray());
    expect(a.rotation.toArray()).toEqual(base.quaternion.toArray());
  } finally {
    ref.dispose();
  }
});

it("round-trips the joint dictionary then picks posed vertices in a cloned skin", () => {
  const base = new T.Bone(),
    tip = new T.Bone(),
    scene = new T.Scene();
  base.add(tip);
  tip.position.set(0, 0.5, 0);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new T.Uint16BufferAttribute([0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new T.Float32BufferAttribute([0.25, 0.75, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  const mesh = new T.SkinnedMesh(geometry, new T.MeshBasicMaterial());
  scene.add(mesh, base);
  scene.updateMatrixWorld(true);
  const rig = new T.Skeleton([base, tip]);
  mesh.bind(rig);
  const asset = parseThreeObject(scene.toJSON());
  try {
    const authored = rig.toJSON();
    const serialized = writeThreeObject(asset.root).skeletons[0];
    expect(serialized.bones).toEqual(authored.bones);
    expect(serialized.boneInverses).toEqual(authored.boneInverses);
    const restored = new T.Skeleton();
    restored.fromJSON(serialized, { [base.uuid]: base, [tip.uuid]: tip });
    const source = asset.nodes.get(mesh.uuid);
    expect(source.skeleton.bones.map((n) => n.id)).toEqual(
      restored.bones.map((n) => n.uuid),
    );
    const skin = cloneSceneNode(source),
      ref = new T.SkinnedMesh();
    ref.copy(mesh);
    expect(skin.skeleton === source.skeleton).toBe(
      ref.skeleton === mesh.skeleton,
    );
    const moved = asset.nodes.get(tip.uuid);
    moved.position.set(0, 0.5, 0.5);
    tip.position.z = 0.5;
    scene.updateMatrixWorld(true);
    const posed = skin.updateCpuGeometry(undefined, undefined, true);
    for (let i = 0; i < 3; i++) {
      const v = ref.getVertexPosition(i, new T.Vector3());
      const src = new T.Vector3().fromBufferAttribute(
        geometry.attributes.position,
        i,
      );
      const transformed = ref.applyBoneTransform(i, src);
      const value = Array.from(posed.positions.subarray(i * 3, i * 3 + 3));
      expect(value).toEqual(v.toArray());
      expect(value).toEqual(transformed.toArray());
    }
    ref.computeBoundingBox();
    const bounds = posed.computeBounds();
    expect(bounds.min.toArray()).toEqual(ref.boundingBox.min.toArray());
    expect(bounds.max.toArray()).toEqual(ref.boundingBox.max.toArray());
    const expected = [];
    ref.raycast(
      new T.Raycaster(new T.Vector3(0.25, 0.25, 2), new T.Vector3(0, 0, -1)),
      expected,
    );
    const hits = new SceneRaycaster()
      .set(new Vector3(0.25, 0.25, 2), new Vector3(0, 0, -1))
      .intersectObject(skin);
    expect(hits).toHaveLength(1);
    expect(hits[0].distance).toBeCloseTo(expected[0].distance, 5);
    ref.pose();
    restoreSkeletonBindPose(skin.skeleton, skin);
    expect(moved.position.toArray()).toEqual(tip.position.toArray());
  } finally {
    asset.dispose();
  }
});
