/**
 * §96: a clip or skeleton taken from a loaded model must not make a USDZ
 * export gather unbounded samples or spend quadratic time naming joints.
 */
import {
  AnimationClip as NativeClip,
  AnimationTrack,
  vector3Adapter,
} from "@fourjs/animation";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Bone, Group, Skeleton } from "@fourjs/scene";
import { expect, it } from "vitest";

import { exportMeshSceneUsdz } from "../src/usdz.js";

function rig(joints: number, name = "Joint") {
  const root = new Group();
  const bones = Array.from({ length: joints }, () => {
    const bone = new Bone();
    bone.name = name;
    root.add(bone);
    return bone;
  });
  const mesh = new Mesh(
    new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      joints: Uint16Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
      weights: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
    }),
    new StandardMaterial(),
  );
  mesh.skeleton = new Skeleton(bones);
  root.add(mesh);
  return { root, bones };
}

it("bounds the samples of a skeletal USDZ clip across all of its key spans", () => {
  const { root, bones } = rig(1);
  // Each span alone stays under the limit; together they are 500 times it.
  const keys = 600,
    span = 900_000 / 60;
  const clip = new NativeClip({
    name: "long",
    tracks: [
      new AnimationTrack({
        path: "nodes.0.transform.position",
        adapter: vector3Adapter,
        times: Array.from({ length: keys }, (_, i) => i * span),
        values: Array.from({ length: keys }, (_, i) => new Vector3(i, 0, 0)),
      }),
    ],
  });
  const started = performance.now();
  expect(() =>
    exportMeshSceneUsdz(root, { animation: { clip, nodes: bones } }),
  ).toThrow(/joint sample limit/);
  expect(performance.now() - started).toBeLessThan(5000);
});

it("names many identically named USDZ joints in linear time", () => {
  const { root } = rig(20_000, "same");
  const started = performance.now();
  const file = exportMeshSceneUsdz(root);
  expect(performance.now() - started).toBeLessThan(8000);
  const stage = new TextDecoder().decode(file);
  expect(stage).toContain('"same","same_1","same_2"');
  expect(stage).toContain('"same_19999"');
});
