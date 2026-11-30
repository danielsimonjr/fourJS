import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createGltfLoader } from "@fourjs/assets";
import { RenderTarget } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { instantiateGltf } from "fourJS";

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
  const ref = await new GLTFLoader().parseAsync(JSON.stringify(json), "");
  const asset = await createGltfLoader().load(
    Response.json(json),
    "modes.gltf",
  );
  const native = instantiateGltf(asset);
  const rc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rr = new THREE.WebGLRenderer();
  rr.setSize(16, 16);
  const rt = new THREE.WebGLRenderTarget(16, 16);
  rr.setRenderTarget(rt);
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
    scene.add(native.scene);
    resolveWorldTransforms(scene);
    const result = [];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++)
        native.nodes[j].visible = ref.scene.children[j].visible = i === j;
      rr.render(ref.scene, rc);
      const oracle = new Uint8Array(16 * 16 * 4);
      rr.readRenderTargetPixels(rt, 0, 0, 16, 16, oracle);
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const actual = new Uint8Array(await renderer.readPixels(target));
      const red = (pixels) =>
        pixels.filter(
          (v, k) =>
            k % 4 === 0 && v > 240 && pixels[k + 1] < 10 && pixels[k + 2] < 10,
        ).length;
      result.push([red(oracle), red(actual)]);
    }
    return result;
  } finally {
    rt.dispose();
    rr.dispose();
    renderer.dispose();
    target.dispose();
    asset.dispose();
  }
}
