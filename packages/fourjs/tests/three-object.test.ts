import { AnimationMixer } from "@fourjs/animation";
import { buildRenderList, Mesh } from "@fourjs/render";
import { Group, resolveWorldTransform } from "@fourjs/scene";
import * as THREE from "three";
import { expect, it } from "vitest";
import { createThreeObjectLoader, parseThreeObject } from "../src/index.js";

function producer() {
  const scene = new THREE.Scene(),
    parent = new THREE.Group(),
    g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.addGroup(0, 3, 0);
  g.addGroup(3, 3, 1);
  g.morphAttributes.position = [g.getAttribute("position").clone()];
  g.morphAttributes.position[0].name = "Smile";
  const red = new THREE.MeshBasicMaterial({ color: 0xff0000 }),
    blue = new THREE.MeshStandardMaterial({ color: 0x0000ff });
  const left = new THREE.Mesh(g, [red, blue]),
    right = new THREE.Mesh(g, red);
  parent.position.set(3, -2, 1);
  parent.rotation.z = 0.6;
  parent.scale.set(-2, 3, 1);
  left.position.set(-1, 0, 0);
  left.pivot = new THREE.Vector3(0.4, 0.5, 0);
  left.rotation.z = 0.3;
  left.layers.set(2);
  left.userData = { kind: "hero" };
  left.castShadow = true;
  left.morphTargetInfluences![0] = 0.4;
  right.position.set(2, 0, 0);
  right.visible = false;
  right.updateMatrix();
  right.matrixAutoUpdate = false;
  right.matrix.elements[4] = 0.2;
  parent.add(left, right);
  scene.add(parent);
  const clip = new THREE.AnimationClip("shape", 1, [
    new THREE.NumberKeyframeTrack(
      ".morphTargetInfluences[Smile]",
      [0, 1],
      [0, 1],
    ),
  ]);
  left.animations = [clip];
  scene.updateMatrixWorld(true);
  return {
    scene,
    left,
    right,
    parent,
    red,
    blue,
    g,
    clip,
    json: JSON.parse(JSON.stringify(scene.toJSON())),
  };
}
it("imports an actual Three scene, shares UUID resources, and submits each geometry group with its authored material", async () => {
  const p = producer(),
    oracle = new THREE.ObjectLoader().parse(p.json);
  const asset = await createThreeObjectLoader().load(
    new Response(JSON.stringify(p.json)),
    "stage.json",
  );
  const left = asset.nodes.get(p.left.uuid)!,
    right = asset.nodes.get(p.right.uuid)!,
    parent = asset.nodes.get(p.parent.uuid)!;
  expect(asset.root.children[0]).toBe(parent);
  expect(parent.children).toEqual([left, right]);
  expect(left).toBeInstanceOf(Mesh);
  expect(right).toBeInstanceOf(Mesh);
  const l = left as Mesh,
    r = right as Mesh;
  expect(l.geometry).toBe(r.geometry);
  expect(l.geometry).toBe(asset.geometries.get(p.g.uuid)!.geometry);
  expect(l.material).toEqual([
    r.material,
    asset.materials.get(p.blue.uuid)!.material,
  ]);
  expect(l.visible).toBe(true);
  expect(r.visible).toBe(false);
  expect(l.layers).toBe(4);
  expect(l.castShadow).toBe(true);
  expect(r.receiveShadow).toBe(false);
  expect(l.metadata.kind).toBe("hero");
  oracle.updateMatrixWorld(true);
  for (const n of [p.left, p.right, p.parent]) {
    const reference = oracle.getObjectByProperty("uuid", n.uuid)!;
    reference.updateWorldMatrix(true, false);
    const native = resolveWorldTransform(asset.nodes.get(n.uuid)!).elements;
    for (let i = 0; i < 16; i++)
      expect(native[i]).toBeCloseTo(reference.matrixWorld.elements[i], 5);
  }
  const items = buildRenderList(asset.root, []);
  expect(items.map((item) => item.material)).toEqual(l.material);
  expect(items.map((item) => item.drawStart ?? 0)).toEqual([0, 3]);
  expect(items.map((item) => item.drawCount)).toEqual([3, 3]);
  expect(l.morphTargetWeights?.[0]).toBeCloseTo(0.4);
  const clip = asset.animations.get(p.clip.uuid)!;
  expect(asset.nodeAnimations.get(l)).toEqual([clip]);
  new AnimationMixer(asset.animationTarget(l)).play(clip).seek(0.75);
  expect(l.morphTargetWeights?.[0]).toBeCloseTo(0.75);
  const host = new Group();
  host.add(asset.root);
  asset.dispose();
  asset.dispose();
  expect(host.children.length).toBe(0);
  expect(l.geometry.disposed).toBe(true);
  expect(r.material.disposed).toBe(true);
});
it("rejects missing or duplicate references and unsupported node families", () => {
  const p = producer();
  for (const object of [
    {
      ...p.json.object,
      children: [p.json.object.children[0], p.json.object.children[0]],
    },
    { uuid: "x", type: "Mesh", geometry: "missing", material: p.red.uuid },
    { uuid: "x", type: "UnsupportedNodeType" },
    { uuid: "x", type: "Group", animations: ["missing"] },
    { uuid: "x", type: "Mesh", geometry: p.g.uuid, material: "missing" },
    { uuid: "x", type: "Group", matrix: [1, 2] },
  ]) {
    expect(() => parseThreeObject({ ...p.json, object })).toThrow();
  }
  expect(() =>
    parseThreeObject({
      ...p.json,
      geometries: [...p.json.geometries, ...p.json.geometries],
    }),
  ).toThrow(/Duplicate/);
  expect(() => parseThreeObject({ ...p.json, animations: "invalid" })).toThrow(
    /array/,
  );
});
it("loads root groups and explicit translation, quaternion and scale", () => {
  const asset = parseThreeObject({
    object: {
      uuid: "root",
      type: "Object3D",
      position: [2, 3, 4],
      quaternion: [0, 1, 0, 0],
      scale: [1, 2, 3],
    },
  });
  expect(asset.root.id).toBe("root");
  expect(asset.root.position.z).toBe(4);
  expect(asset.root.rotation.y).toBe(1);
  expect(asset.root.scale.y).toBe(2);
  asset.dispose();
});
it("preserves authored Euler turns and axis order through component animation", () => {
  const initial = new THREE.Euler(2 * Math.PI + 0.5, -0.2, 0.4, "YZX");
  const clip = new THREE.AnimationClip("turn", 1, [
    new THREE.NumberKeyframeTrack(".rotation[y]", [0, 1], [-0.2, 0.8]),
  ]);
  const asset = parseThreeObject({
    object: {
      type: "Group",
      uuid: "root",
      rotation: initial.toArray(),
      animations: [clip.uuid],
    },
    animations: [clip.toJSON()],
  });
  asset.root.transformAuthority = "animation";
  const result = new AnimationMixer(asset.animationTarget()).play(
    asset.animations.get(clip.uuid),
  );
  result.seek(0.5);
  initial.y = 0.3;
  const q = new THREE.Quaternion().setFromEuler(initial);
  expect(asset.root.rotation.x).toBeCloseTo(q.x, 6);
  expect(asset.root.rotation.y).toBeCloseTo(q.y, 6);
  expect(asset.root.rotation.z).toBeCloseTo(q.z, 6);
  expect(asset.root.rotation.w).toBeCloseTo(q.w, 6);
  for (const rotation of [
    [0, 0],
    [0, 0, 0, "BAD"],
  ])
    expect(() =>
      parseThreeObject({ object: { type: "Group", uuid: "n", rotation } }),
    ).toThrow(/Euler/);
});
