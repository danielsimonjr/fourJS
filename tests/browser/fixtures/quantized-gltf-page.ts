import { createGltfLoader } from "@fourjs/assets";
import type { StandardMaterial } from "@fourjs/materials";
import { type Mesh, RenderTarget } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { instantiateGltf } from "fourJS";

/** Measures visible coverage of an interleaved quantized and morphed triangle in world space. */
export async function probeQuantizedGltf(
  backend: "webgl" | "webgpu",
  bytes: number[],
) {
  const asset = await createGltfLoader().load(
    new Response(Uint8Array.from(bytes)),
    "triangle.glb",
  );
  const instance = instantiateGltf(asset),
    mesh = instance.nodes[0] as Mesh<StandardMaterial>;
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -2,
      right: 2,
      top: 2,
      bottom: -2,
      near: 0.1,
      far: 10,
    });
  camera.position.set(2, 3, 0);
  scene.add(instance.scene!, camera);
  scene.ambientLight.fill(1);
  mesh.material.metalness = 0;
  mesh.material.baseColor[0] = 0;
  mesh.material.baseColor[2] = 0;
  registerStandardPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const target = new RenderTarget({ width: 64, height: 64 });
  try {
    await renderer.initialize({ canvas });
    renderer.resize(64, 64);
    resolveWorldTransforms(scene);
    camera.updateProjectionMatrix();
    renderer.render(
      scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    const pixels = new Uint8Array(await renderer.readPixels(target));
    let count = 0,
      left = 64,
      right = -1;
    for (let i = 0; i < 64 * 64; i++) {
      if (pixels[4 * i + 1] > 200 && pixels[4 * i] === 0) {
        count++;
        left = Math.min(left, i % 64);
        right = Math.max(right, i % 64);
      }
    }
    return { count, left, right };
  } finally {
    renderer.dispose();
    target.dispose();
    asset.dispose();
  }
}
