import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Measures clearcoat alone over a black index-matched substrate under a frontal lamp. */
export async function probeClearcoat(backend: "webgl" | "webgpu") {
  registerStandardPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 17;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(17, 17);
  const target = new RenderTarget({ width: 17, height: 17 });
  const scene = new Scene();
  const geometry = planeGeometry({ width: 2, height: 2 });
  const material = new StandardMaterial({
    baseColor: [0, 0, 0, 1],
    ior: 1,
    roughness: 1,
    clearcoatRoughness: 0.3,
  });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(
    new Mesh(geometry, material),
    new DirectionalLight({ intensity: 0.4 }),
    camera,
  );
  resolveWorldTransforms(scene);
  const view = createFullscreenViewport(camera);
  const read = async () => {
    renderer.render(scene, [view], undefined, target);
    return new Uint8Array(await renderer.readPixels(target))[(8 * 17 + 8) * 4];
  };
  try {
    const bare = await read();
    material.clearcoat = 1;
    const shiny = await read();
    material.clearcoatRoughness = 1;
    const rough = await read();
    material.clearcoat = 0;
    const reset = await read();
    return { bare, shiny, rough, reset };
  } finally {
    geometry.dispose();
    material.dispose();
    target.dispose();
    renderer.dispose();
  }
}
