import type { StandardMaterial } from "@fourjs/materials";
import type { Mesh } from "@fourjs/render";
import { createGltfLoader } from "@fourjs/assets";
import {
  createRenderStatistics,
  resetRenderStatistics,
  RenderTarget,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
  createGlBatching,
} from "@fourjs/render-webgl";
import { WebgpuRenderer, createWgpuBatching } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { instantiateGltf } from "fourJS";

/** Compare the batched and individual cube draws in Khronos SimpleInstancing. */
export async function probeInstancedGltf(
  backend: "webgl" | "webgpu",
  bytes: number[],
) {
  const asset = await createGltfLoader().load(
    new Response(Uint8Array.from(bytes)),
    "instances.glb",
  );
  const instance = instantiateGltf(asset);
  const scene = new Scene();
  scene.ambientLight.fill(1);
  (instance.nodes[0].children[0] as Mesh<StandardMaterial>).material.metalness =
    0;
  const camera = new OrthographicCamera({
    left: -8,
    right: 8,
    top: 8,
    bottom: -8,
    near: 0.1,
    far: 40,
  });
  camera.position.set(5, 5, 20);
  scene.add(instance.scene!, camera);
  resolveWorldTransforms(scene);
  camera.updateProjectionMatrix();
  registerStandardPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const target = new RenderTarget({ width: 64, height: 64 });
  try {
    await renderer.initialize({ canvas });
    renderer.resize(64, 64);
    const stats = createRenderStatistics();
    renderer.statistics = stats;
    const views = [
      {
        ...createFullscreenViewport(camera),
        clearColor: [0, 0, 0, 1] as [number, number, number, number],
      },
    ];
    async function draw() {
      resetRenderStatistics(stats);
      renderer.render(scene, views, undefined, target);
      return {
        pixels: new Uint8Array(await renderer.readPixels(target)),
        calls: stats.drawCalls,
      };
    }
    const individual = await draw();
    if (renderer instanceof WebgpuRenderer)
      renderer.batching = createWgpuBatching();
    else renderer.batching = createGlBatching();
    const batched = await draw();
    return {
      individual: individual.calls,
      batched: batched.calls,
      visible: individual.pixels.filter((v, i) => i % 4 === 0 && v > 0).length,
      mismatches: individual.pixels.filter(
        (v, i) => Math.abs(v - batched.pixels[i]) > 1,
      ).length,
    };
  } finally {
    renderer.dispose();
    target.dispose();
    asset.dispose();
  }
}
