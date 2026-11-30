import {
  AnimationClip,
  AnimationTrack,
  vector3Adapter,
} from "@fourjs/animation";
import { createUsdLoader } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Bone, Group, Skeleton } from "@fourjs/scene";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/usd.js";
import { exportMeshSceneUsdz } from "../src/usdz.js";

function fixture() {
  const root = new Group(),
    hip = new Bone(),
    hand = new Bone(),
    spacer = new Group();
  hip.name = "Hip";
  hand.name = "Hand";
  hip.add(spacer);
  spacer.add(hand);
  spacer.transform.position.y = 1;
  const g = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    indices: Uint16Array.of(0, 1, 2, 2, 0, 1),
    joints: Uint16Array.of(1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
    weights: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
  });
  g.addGroup(0, 3, 0);
  g.addGroup(3, 3, 1);
  const mesh = new Mesh(g, [
    new StandardMaterial(),
    new StandardMaterial({ baseColor: [1, 0, 0, 1] }),
  ]);
  mesh.skeleton = new Skeleton([hand, hip]);
  root.add(mesh, hip);
  const clip = new AnimationClip({
    name: "reach",
    tracks: [
      new AnimationTrack({
        path: "nodes.0.transform.position",
        adapter: vector3Adapter,
        times: [0, 1],
        values: [new Vector3(), new Vector3(2, 0, 0)],
      }),
    ],
  });
  return { root, mesh, hip, hand, clip };
}

it("round-trips child-first joint indices through reordered material draws and animated intermediate transforms", async () => {
  const { root, hand, clip } = fixture();
  const archive = exportMeshSceneUsdz(root, {
    animation: { clip, nodes: [hand] },
    animationSampleRate: 2,
  });
  const asset = instantiateUsd(
    await createUsdLoader().load(new Response(archive), "rig.usdz"),
  );
  expect(asset.meshes).toHaveLength(2);
  asset.timeline.setTime(0.5);
  expect([...asset.meshes[0].geometry.positions]).toEqual([
    0, 0, 0, 2, 1, 0, 1, 2, 0,
  ]);
  expect([...asset.meshes[1].geometry.positions]).toEqual([
    1, 2, 0, 0, 0, 0, 2, 1, 0,
  ]);
  expect(asset.meshes[1].material.baseColor[1]).toBe(0);
  asset.dispose();
});

it("rejects unrepresentable skeleton indices, external bones and singular binds", () => {
  const { root, mesh, hip, hand } = fixture();
  mesh.bindGeometry.joints![0] = 7;
  expect(() => exportMeshSceneUsdz(root)).toThrow("influence");
  mesh.bindGeometry.joints![0] = 1;
  mesh.skeleton = new Skeleton([hand, hip, new Bone()]);
  expect(() => exportMeshSceneUsdz(root)).toThrow("subtree");
  mesh.skeleton = new Skeleton([hand, hip], new Float32Array(32));
  expect(() => exportMeshSceneUsdz(root)).toThrow("Singular");
});

it("holds a stepped joint pose and bounds dense pose sampling", async () => {
  const { root, clip, hand } = fixture();
  expect(() =>
    exportMeshSceneUsdz(root, {
      animation: { clip, nodes: [hand] },
      animationSampleRate: 1_000_000,
    }),
  ).toThrow("joint sample limit");
  const stepped = new AnimationClip({
    name: "snap",
    tracks: [
      new AnimationTrack({
        path: "transform.position",
        adapter: vector3Adapter,
        interpolation: "step",
        times: [0, 1],
        values: [new Vector3(), new Vector3(2, 0, 0)],
      }),
    ],
  });
  const archive = exportMeshSceneUsdz(root, {
    animation: { clip: stepped, target: hand },
  });
  const asset = instantiateUsd(
    await createUsdLoader().load(new Response(archive), "snap.usdz"),
  );
  asset.timeline.setTime(0.75);
  expect(asset.meshes[0].geometry.positions[3]).toBe(1);
  asset.timeline.setTime(1);
  expect(asset.meshes[0].geometry.positions[3]).toBe(3);
  asset.dispose();
});

it("preserves displaced bind frames and static rigs with colliding joint names", async () => {
  const { root, mesh, hip, hand } = fixture();
  const sibling = new Bone();
  hip.add(sibling);
  const binds = new Float32Array(48);
  for (let i = 0; i < 3; i++)
    for (let axis = 0; axis < 4; axis++) binds[i * 16 + axis * 5] = 1;
  binds[13] = -1;
  hand.name = "1-hand";
  sibling.name = "1 hand";
  mesh.skeleton = new Skeleton([hand, hip, sibling], binds);
  const asset = instantiateUsd(
    await createUsdLoader().load(
      new Response(exportMeshSceneUsdz(root)),
      "bind.usdz",
    ),
  );
  expect(asset.meshes[0].skeleton!.bones.map((joint) => joint.name)).toEqual([
    "Hip",
    "_1_hand",
    "_1_hand_1",
  ]);
  expect([...asset.meshes[0].geometry.positions]).toEqual([
    0, 0, 0, 1, 0, 0, 0, 1, 0,
  ]);
  asset.dispose();
});
