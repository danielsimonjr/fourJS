import { it, expect } from "vitest";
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
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("captures moved bind frames, stages joint matrices in bone order and restores local poses", () => {
  const root = new Group(),
    a = new Bone(),
    b = new Bone();
  root.add(a);
  a.add(b);
  a.name = "arm";
  b.name = "finger";
  a.position.set(2, 2, 3);
  b.position.set(0, 1, 0);
  const native = captureSkeletonBindPose([a, b], root);
  expect(native.inverseBindMatrices).toEqual(
    Float32Array.from(reference("inverse bind matrices")),
  );
  const copy = native.clone();
  // An r187 Skeleton clone shares its bones and gets its own matrix storage.
  expect(copy.bones[1]).toBe(b);
  expect(copy.jointMatrices).not.toBe(native.jointMatrices);
  expect(native.bones.indexOf(native.getBoneByName("finger"))).toBe(1);
  expect(native.bones.indexOf(native.getBoneByName("unknown"))).toBe(-1);
  expect(native.jointMatrices).toHaveLength(32); // r187 boneMatrices
  for (const step of [0.3, 0.75]) {
    b.position.set(0, 1 + step, 0);
    a.rotation.setFromAxisAngle(new Vector3(0, 0, 1), step);
    native.update(root);
    const texture = reference(`bone texture ${step}`);
    const data = new Float32Array(texture.length).fill(123);
    stageSkinPalette(native.jointMatrices, data);
    data.forEach((v, i) => expect(v).toBeCloseTo(texture[i], 5));
  }
  restoreSkeletonBindPose(native, root);
  const pose = reference("restored pose");
  expect(a.position.toArray()).toEqual(pose.arm);
  expect(b.position.toArray()).toEqual(pose.finger);
  expect(a.rotation.toArray()).toEqual(pose.rotation);
});

it("round-trips the joint dictionary then picks posed vertices in a cloned skin", () => {
  const authored = reference("skinned scene");
  const asset = parseThreeObject(authored.scene);
  try {
    const serialized = writeThreeObject(asset.root).skeletons[0];
    expect(serialized.bones).toEqual(authored.skeleton.bones);
    expect(serialized.boneInverses).toEqual(authored.skeleton.boneInverses);
    const source = asset.nodes.get(authored.mesh);
    expect(source.skeleton.bones.map((n) => n.id)).toEqual(
      authored.skeleton.bones,
    );
    const skin = cloneSceneNode(source);
    // r187 SkinnedMesh.copy keeps the source skeleton.
    expect(skin.skeleton).toBe(source.skeleton);
    const moved = asset.nodes.get(authored.tip);
    moved.position.set(0, 0.5, 0.5);
    const posed = skin.updateCpuGeometry(undefined, undefined, true);
    // getVertexPosition and applyBoneTransform return the same r187 vertices.
    for (const [i, vertex] of reference("posed vertices").entries())
      expect(Array.from(posed.positions.subarray(i * 3, i * 3 + 3))).toEqual(
        vertex,
      );
    const box = reference("posed bounds");
    const bounds = posed.computeBounds();
    expect(bounds.min.toArray()).toEqual(box.min);
    expect(bounds.max.toArray()).toEqual(box.max);
    const hits = new SceneRaycaster()
      .set(new Vector3(0.25, 0.25, 2), new Vector3(0, 0, -1))
      .intersectObject(skin);
    expect(hits).toHaveLength(1);
    expect(hits[0].distance).toBeCloseTo(reference("posed hit distance"), 5);
    restoreSkeletonBindPose(skin.skeleton, skin);
    expect(moved.position.toArray()).toEqual([0, 0.5, 0]);
  } finally {
    asset.dispose();
  }
});
