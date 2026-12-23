import { createGltfLoader } from "@fourjs/assets";
import { RenderTarget } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  DirectionalLight,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { instantiateGltf } from "fourJS";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/gltf-basic-primitives.json" with { type: "json" };

const recorded = recordedPage(recording);

export async function probeGltfBasicPrimitives(backend) {
  const positions = new Float32Array([
    -7 / 16,
    1 / 16,
    0,
    9 / 16,
    1 / 16,
    0,
    1 / 16,
    9 / 16,
    0,
  ]);
  const uri =
    "data:application/octet-stream;base64," +
    btoa(String.fromCharCode(...new Uint8Array(positions.buffer)));
  const json = {
    asset: { version: "2.0" },
    buffers: [{ uri, byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [3, 2].map((count) => ({
      bufferView: 0,
      componentType: 5126,
      type: "VEC3",
      count,
      min: [-7 / 16, 1 / 16, 0],
      max: [9 / 16, 9 / 16, 0],
    })),
    materials: [
      {
        pbrMetallicRoughness: {
          baseColorFactor: [1, 0, 0, 1],
          metallicFactor: 1,
        },
      },
    ],
    meshes: [0, 1, 4].map((mode) => ({
      primitives: [
        { attributes: { POSITION: mode === 1 ? 1 : 0 }, material: 0, mode },
      ],
    })),
    nodes: [0, 1, 2].map((mesh) => ({ mesh })),
    scenes: [{ nodes: [0, 1, 2] }],
    scene: 0,
  };
  const red = (pixels) =>
    pixels.filter(
      (v, k) =>
        k % 4 === 0 && v > 240 && pixels[k + 1] < 10 && pixels[k + 2] < 10,
    ).length;

  return renderImported(backend, json, false, (ref, native) => [
    red(ref),
    red(native),
  ]);
}

export async function probeGltfMissingNormals(backend) {
  const positions = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, -3]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const indices = new Uint16Array([0, 1, 2, 1, 3, 2]);
  const bytes = new Uint8Array(108);
  bytes.set(new Uint8Array(positions.buffer));
  bytes.set(new Uint8Array(normals.buffer), 48);
  bytes.set(new Uint8Array(indices.buffer), 96);
  const json = {
    asset: { version: "2.0" },
    buffers: [
      {
        byteLength: 108,
        uri:
          "data:application/octet-stream;base64," +
          btoa(String.fromCharCode(...bytes)),
      },
    ],
    bufferViews: [
      { buffer: 0, byteLength: 48 },
      { buffer: 0, byteLength: 48, byteOffset: 48 },
      { buffer: 0, byteLength: 12, byteOffset: 96 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        type: "VEC3",
        count: 4,
        min: [-1, -1, -3],
        max: [1, 1, 0],
      },
      { bufferView: 1, componentType: 5126, type: "VEC3", count: 4 },
      { bufferView: 2, componentType: 5123, type: "SCALAR", count: 6 },
    ],
    materials: [
      { pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1 } },
    ],
    meshes: [{ POSITION: 0 }, { POSITION: 0, NORMAL: 1 }].map((attributes) => ({
      primitives: [{ attributes, material: 0, indices: 2 }],
    })),
    nodes: [{ mesh: 0 }, { mesh: 1 }],
    scenes: [{ nodes: [0, 1] }],
    scene: 0,
  };
  const sample = (pixels) => [
    pixels[(8 * 16 + 2) * 4],
    pixels[(8 * 16 + 13) * 4],
  ];
  return renderImported(backend, json, true, (ref, native) => [
    ...sample(ref),
    ...sample(native),
  ]);
}

async function renderImported(backend, json, illuminate, measure) {
  const r187 = recorded.inOrder(
    illuminate ? "missing normals" : "points and lines",
  );
  const asset = await createGltfLoader().load(
    Response.json(json),
    "modes.gltf",
  );
  const native = instantiateGltf(asset);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  registerStandardPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 16, height: 16 });
  try {
    await renderer.initialize({ canvas });
    renderer.resize(16, 16);
    const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
    camera.position.z = 2;
    camera.updateProjectionMatrix();
    resolveWorldTransforms(camera);
    const scene = new Scene();
    scene.ambientLight.fill(0);
    if (illuminate) {
      scene.add(new DirectionalLight({ intensity: 0.65 }));
    }
    scene.add(native.scene);
    resolveWorldTransforms(scene);
    const result = [];
    for (let i = 0; i < json.nodes.length; i++) {
      for (let j = 0; j < json.nodes.length; j++)
        native.nodes[j].visible = i === j;
      const oracle = r187("node");
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const actual = new Uint8Array(await renderer.readPixels(target));
      result.push(measure(oracle, actual));
    }
    return result;
  } finally {
    renderer.dispose();
    target.dispose();
    asset.dispose();
  }
}
