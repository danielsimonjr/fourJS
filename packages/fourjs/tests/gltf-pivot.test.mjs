import { expect, it } from "vitest";
import { Group, Scene, Vector3 } from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createGltfLoader } from "@fourjs/assets";
import { resolveWorldTransform } from "@fourjs/scene";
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
