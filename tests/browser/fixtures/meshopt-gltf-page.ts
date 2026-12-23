import { MeshoptDecoder } from "../../fixtures/gltf/meshopt/recorded-codec.js";
import { createGltfLoader } from "@fourjs/assets";
import { AnimationMixer } from "@fourjs/animation";
import { RenderTarget, type Mesh } from "@fourjs/render";
import type { StandardMaterial } from "@fourjs/materials";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { instantiateGltf } from "fourJS";

/** Loads a real compressed cube, then measures its footprint after applying the compressed rotation track. */
export async function probeMeshoptGltf(
  backend: "webgl" | "webgpu",
  bytes: number[],
) {
  const asset = await createGltfLoader({ meshoptDecoder: MeshoptDecoder }).load(
    new Response(Uint8Array.from(bytes)),
    "cube.glb",
  );
  const instance = instantiateGltf(asset),
    mesh = instance.nodes[0] as Mesh<StandardMaterial>;
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 3;
  scene.add(instance.scene!, camera);
  scene.ambientLight.fill(1);
  mesh.material.metalness = 0;
  registerStandardPipeline();
  const renderer =
      backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer(),
    target = new RenderTarget({ width: 64, height: 64 });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  try {
    await renderer.initialize({ canvas });
    renderer.resize(64, 64);
    camera.updateProjectionMatrix();
    async function read() {
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      const data = new Uint8Array(await renderer.readPixels(target));
      let count = 0;
      for (let p = 0; p < data.length; p += 4)
        if (data[p] + data[p + 1] + data[p + 2] > 40) count++;
      return count;
    }
    const before = await read();
    const mixer = new AnimationMixer(instance);
    mixer.play(instance.animations[0]);
    mixer.advance(0.5);
    return [before, await read()];
  } finally {
    renderer.dispose();
    target.dispose();
    asset.dispose();
  }
}
