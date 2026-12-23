import { expect, it } from "vitest";
import { createGltfLoader } from "@fourjs/assets";
import { exportMeshSceneGlb } from "../src/export-mesh-scene.ts";
import { instantiateGltf } from "../src/gltf.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readGltfByThree } from "./gltf-export.mjs";

const recording = recorded(import.meta.url);

it.each([
  ["authored", ["mouthSmile", "eyeBlink"]],
  ["repeated", ["expression", "expression"]],
  ["missing", undefined],
  ["incorrect length", ["expression"]],
])(
  "matches r187 live morph dictionaries for %s names",
  async (kind, targetNames) => {
    const accessor = {
      componentType: 5126,
      count: 3,
      type: "VEC3",
      min: [0, 0, 0],
      max: [0, 0, 0],
    };
    const primitive = {
      attributes: { POSITION: 0 },
      targets: [{ POSITION: 1 }, { POSITION: 2 }],
    };
    const document = {
      asset: { version: "2.0" },
      buffers: [{ byteLength: 36 }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      accessors: [0, 1, 2].map(() => ({ ...accessor, bufferView: 0 })),
      meshes: [{ primitives: [primitive, primitive], extras: { targetNames } }],
      nodes: [{ mesh: 0 }, { mesh: 0, weights: [0.5, 0.25] }, {}],
      scenes: [{ nodes: [0, 1, 2] }],
      scene: 0,
    };
    const json = Buffer.from(JSON.stringify(document));
    const padded = Math.ceil(json.length / 4) * 4;
    const bytes = Buffer.alloc(padded + 64);
    bytes.write("glTF");
    bytes.writeUInt32LE(2, 4);
    bytes.writeUInt32LE(bytes.length, 8);
    bytes.writeUInt32LE(padded, 12);
    bytes.write("JSON", 16);
    bytes.fill(32, 20, 20 + padded);
    json.copy(bytes, 20);
    bytes.writeUInt32LE(36, 20 + padded);
    bytes.write("BIN\0", 24 + padded);
    const buffer = Uint8Array.from(bytes).buffer;
    // The first mesh of each morphed node as r187 reads it.
    const meshes = recording(`${kind} names`);
    const asset = await createGltfLoader().load(
      new Response(buffer),
      "/fixture.glb",
    );
    const native = instantiateGltf(asset);
    expect(native.morphTargetIndices[2]).toBeNull();
    for (const [i, node] of meshes.entries()) {
      const dict = native.morphTargetIndices[i];
      expect(Object.fromEntries(dict)).toEqual(node.morphTargetDictionary);
      expect(Array.from(native.morphWeights[i])).toEqual(
        node.morphTargetInfluences,
      );
      const name = Array.from(dict.keys()).at(-1);
      native.morphWeights[i][dict.get(name)] = 0.75;
      for (const mesh of native.nodes[i].children)
        expect(mesh.morphTargetWeights[dict.get(name)]).toBe(0.75);
    }
    const bytesOut = exportMeshSceneGlb(native.scene);
    const emitted = JSON.parse(
      new TextDecoder().decode(
        new Uint8Array(
          bytesOut,
          20,
          new DataView(bytesOut).getUint32(12, true),
        ),
      ),
    );
    const expectedNames = targetNames?.length === 2 ? targetNames : undefined;
    for (const mesh of emitted.meshes)
      expect(mesh.extras?.targetNames).toEqual(expectedNames);
    const read = readGltfByThree(
      recording,
      `morph export with ${kind} names`,
      bytesOut,
    );
    expect(read.dictionaries).toHaveLength(4);
    for (const dictionary of read.dictionaries)
      expect(dictionary).toEqual(meshes[0].morphTargetDictionary);
    const roundTrip = await createGltfLoader().load(
      new Response(bytesOut),
      "/round-trip.glb",
    );
    const dictionaries =
      instantiateGltf(roundTrip).morphTargetIndices.filter(Boolean);
    expect(dictionaries).toHaveLength(4);
    for (const dict of dictionaries)
      expect(Object.fromEntries(dict)).toEqual(meshes[0].morphTargetDictionary);
    roundTrip.dispose();
    asset.dispose();
  },
);
