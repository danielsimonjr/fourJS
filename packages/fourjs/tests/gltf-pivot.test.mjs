import { expect, it, vi } from "vitest";
import { AnimationMixer, Group, Scene, Vector3 } from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createGltfLoader } from "@fourjs/assets";
import { Group as NativeGroup, resolveWorldTransform } from "@fourjs/scene";
import { Vector3 as NativeVector } from "@fourjs/math";
import {
  AnimationClip,
  AnimationTrack,
  vector3Adapter,
} from "@fourjs/animation";
import {
  exportMeshSceneGlb,
  exportMeshSceneGltf,
} from "../src/export-mesh-scene.ts";
import { instantiateGltf } from "../src/gltf.ts";

it("restores an editable r187 pivot from GLTFExporter and keeps its animated world transforms", async () => {
  const scene = new Scene(),
    joint = new Group(),
    marker = new Group();
  joint.name = "hinge";
  marker.name = "handle";
  joint.position.set(4, 5, -6);
  joint.scale.set(2, 3, 0.5);
  joint.rotation.z = 0.7;
  joint.pivot = new Vector3(1, -2, 3);
  marker.position.set(3, -2, 1);
  scene.add(joint);
  joint.add(marker);
  const json = await new GLTFExporter().parseAsync(scene);
  const reference = await new GLTFLoader().parseAsync(JSON.stringify(json), "");
  const asset = await createGltfLoader().load(
    Response.json(json),
    "hinge.gltf",
  );
  const actual = instantiateGltf(asset);
  const pivot = actual.nodes.find((n) => n.name === "hinge");
  const child = actual.nodes.find((n) => n.name === "handle");
  const r = reference.scene.getObjectByName("hinge");
  expect(pivot.transform.pivot.toArray()).toEqual(r.pivot.toArray());
  expect(pivot.transform.position.toArray()).toEqual(r.position.toArray());
  for (const radians of [0.7, -1.5, 2.2]) {
    r.rotation.z = radians;
    pivot.transform.rotation.set(
      0,
      0,
      Math.sin(radians / 2),
      Math.cos(radians / 2),
    );
    reference.scene.updateMatrixWorld(true);
    const expected =
      reference.scene.getObjectByName("handle").matrixWorld.elements;
    const world = resolveWorldTransform(child).elements;
    for (let i = 0; i < 16; i++) expect(world[i]).toBeCloseTo(expected[i], 5);
  }
  asset.dispose();
});

it("keeps unrelated application pivot metadata and child translations intact", async () => {
  const doc = {
    asset: { version: "2.0" },
    scenes: [{ nodes: [0] }],
    scene: 0,
    nodes: [
      { extras: { pivot: [1, 2, 3] }, children: [1] },
      { translation: [4, 5, 6] },
    ],
  };
  const asset = await createGltfLoader().load(
    Response.json(doc),
    "custom.gltf",
  );
  const { nodes } = instantiateGltf(asset);
  expect(nodes[0].metadata.gltfExtras.pivot).toEqual([1, 2, 3]);
  expect(nodes[0].transform.pivot.toArray()).toEqual([0, 0, 0]);
  expect(nodes[1].transform.position.toArray()).toEqual([4, 5, 6]);
  asset.dispose();
});

it("exports an editable r187 pivot and plays translation and scale correctly in a generic glTF player", async () => {
  const node = new NativeGroup(),
    marker = new NativeGroup();
  node.name = "hinge";
  marker.name = "marker";
  node.add(marker);
  node.position.set(3, 4, 0);
  node.transform.pivot.set(2, 0, 0);
  marker.position.set(4, 0, 0);
  const original = new Group(),
    tip = new Group();
  original.name = node.name;
  tip.name = marker.name;
  original.position.set(3, 4, 0);
  original.pivot = new Vector3(2, 0, 0);
  tip.position.x = 4;
  original.add(tip);
  const threeDoc = await new GLTFExporter().parseAsync(original);
  const doc = JSON.parse(exportMeshSceneGltf(node));
  for (const d of [threeDoc, doc]) {
    const hinge = d.nodes.find((n) => n.name === "hinge");
    expect(hinge.translation).toEqual([5, 4, 0]);
    expect(hinge.extras.pivot).toEqual([2, 0, 0]);
    expect(d.nodes[hinge.children[0]].translation.map((v) => v + 0)).toEqual([
      -2, 0, 0,
    ]);
  }
  const tracks = [
    ["position", node.position, new NativeVector(7, 8, 0)],
    ["scale", node.scale, new NativeVector(2, 1, 1)],
  ].map(
    ([property, initial, end]) =>
      new AnimationTrack({
        path: "transform." + property,
        adapter: vector3Adapter,
        times: [0, 1],
        values: [initial, end],
      }),
  );
  const clip = new AnimationClip({ name: "open", tracks });
  const glb = exportMeshSceneGlb(node, { animations: [{ clip }] });
  const ref = await new GLTFLoader().parseAsync(glb, "");
  // A player without the r187 convention treats the two offsets as plain TRS.
  const jsonLength = new DataView(glb).getUint32(12, true);
  const json = JSON.parse(
    new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength)),
  );
  const binary = new Uint8Array(glb, 28 + jsonLength);
  const bufferUri =
    "data:application/octet-stream;base64," +
    Buffer.from(binary).toString("base64");
  json.buffers[0].uri = bufferUri;
  for (const n of json.nodes) delete n.extras;
  vi.stubGlobal("ProgressEvent", Event);
  try {
    const bare = await new GLTFLoader().parseAsync(JSON.stringify(json), "");
    for (const loaded of [ref, bare]) {
      const mixer = new AnimationMixer(loaded.scene);
      mixer.clipAction(loaded.animations[0]).play();
      for (const t of [0, 0.25, 0.75]) {
        mixer.setTime(t);
        loaded.scene.updateMatrixWorld(true);
        original.position.set(3 + 4 * t, 4 + 4 * t, 0);
        original.scale.set(1 + t, 1, 1);
        original.updateMatrixWorld(true);
        const actual =
          loaded.scene.getObjectByName("marker").matrixWorld.elements;
        for (let i = 0; i < 16; i++)
          expect(actual[i]).toBeCloseTo(tip.matrixWorld.elements[i], 5);
      }
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
