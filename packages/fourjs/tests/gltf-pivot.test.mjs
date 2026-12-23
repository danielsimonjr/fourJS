import { expect, it } from "vitest";
import { createGltfLoader } from "@fourjs/assets";
import { Group as NativeGroup, resolveWorldTransform } from "@fourjs/scene";
import { Vector3 as NativeVector } from "@fourjs/math";
import {
  AnimationClip,
  AnimationMixer,
  AnimationTrack,
  vector3Adapter,
} from "@fourjs/animation";
import {
  exportMeshSceneGlb,
  exportMeshSceneGltf,
} from "../src/export-mesh-scene.ts";
import { instantiateGltf } from "../src/gltf.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readGltfByThree } from "./gltf-export.mjs";

const recording = recorded(import.meta.url);

it("restores an editable r187 pivot from GLTFExporter and keeps its animated world transforms", async () => {
  const r187 = recording.inOrder("restores an editable pivot");

  const json = recording("exported hinge");
  const asset = await createGltfLoader().load(
    Response.json(json),
    "hinge.gltf",
  );
  const actual = instantiateGltf(asset);
  const pivot = actual.nodes.find((n) => n.name === "hinge");
  const child = actual.nodes.find((n) => n.name === "handle");
  expect(pivot.transform.pivot.toArray()).toEqual([1, -2, 3]);
  expect(pivot.transform.position.toArray()).toEqual([4, 5, -6]);
  for (const radians of [0.7, -1.5, 2.2]) {
    pivot.transform.rotation.set(
      0,
      0,
      Math.sin(radians / 2),
      Math.cos(radians / 2),
    );
    const expected = r187("expected");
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

it("exports an editable r187 pivot and plays translation and scale correctly with and without its metadata", async () => {
  const r187 = recording.inOrder("exports an editable pivot and plays");

  const node = new NativeGroup(),
    marker = new NativeGroup();
  node.name = "hinge";
  marker.name = "marker";
  node.add(marker);
  node.position.set(3, 4, 0);
  node.transform.pivot.set(2, 0, 0);
  marker.position.set(4, 0, 0);
  const doc = JSON.parse(exportMeshSceneGltf(node));
  // r187's GLTFExporter writes the same three vectors for this hierarchy.
  const hinge = doc.nodes.find((n) => n.name === "hinge");
  expect(hinge.translation).toEqual([5, 4, 0]);
  expect(hinge.extras.pivot).toEqual([2, 0, 0]);
  expect(doc.nodes[hinge.children[0]].translation.map((v) => v + 0)).toEqual([
    -2, 0, 0,
  ]);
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
  // A player without the r187 convention treats the two offsets as plain TRS.
  const jsonLength = new DataView(glb).getUint32(12, true);
  const json = JSON.parse(
    new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength)),
  );
  const binary = new Uint8Array(glb, 28 + jsonLength);
  json.buffers[0].uri =
    "data:application/octet-stream;base64," +
    Buffer.from(binary).toString("base64");
  for (const n of json.nodes) delete n.extras;
  for (const [written, url] of [
    [glb, "pivot.glb"],
    [JSON.stringify(json), "plain.gltf"],
  ]) {
    const { matrices } = readGltfByThree(recording, `hinge ${url}`, written);
    const asset = await createGltfLoader().load(new Response(written), url);
    const loaded = instantiateGltf(asset);
    const mixer = new AnimationMixer(loaded);
    mixer.play(loaded.animations[0]);
    let time = 0;
    for (const [step, t] of [0, 0.25, 0.75].entries()) {
      mixer.advance(t - time);
      time = t;
      const actual = resolveWorldTransform(
        loaded.nodes.find((n) => n.name === "marker"),
      ).elements;
      for (let i = 0; i < 16; i++) {
        const expected = r187("matrixWorld");
        expect(actual[i]).toBeCloseTo(expected, 5);
        expect(matrices[step][i]).toBeCloseTo(expected, 5);
      }
    }
    asset.dispose();
  }
});
