import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture, encodeFloat16 } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourBakedLightMap: (backend: "webgl" | "webgpu") => Promise<number[][]>;
  }
}
window.fourBakedLightMap = async (backend) => {
  registerStandardPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const geometry = planeGeometry({ width: 2, height: 2 });
  geometry.uvs1 = geometry.uvs!.map((v, i) => (i % 2 ? v : 0.75));
  const lightMap = new Texture({
    width: 2,
    height: 1,
    format: "rgba16float",
    filter: "nearest",
    data: new Uint8Array(
      Uint16Array.from([2, 0, 0, 1, 0, 4, 0, 1], encodeFloat16).buffer,
    ),
  });
  const ao = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(128, 0, 0, 255),
  });
  const srgb = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(128, 0, 0, 255),
    colorSpace: "srgb",
  });
  const material = new StandardMaterial({
    lightMap,
    baseColor: [0.5, 0.25, 1, 1],
    metalness: 0,
    specularIntensity: 0,
    roughness: 1,
  });
  const scene = new Scene(),
    mesh = new Mesh(geometry, material);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(mesh, camera);
  const target = new RenderTarget({ width: 16, height: 16 }),
    view = createFullscreenViewport(camera);
  const pixels: number[][] = [];
  async function frame() {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const bytes = new Uint8Array(await renderer.readPixels(target));
    pixels.push(
      Array.from(bytes.slice(4 * (8 * 16 + 3), 4 * (8 * 16 + 3) + 3)),
    );
  }
  try {
    await frame();
    material.lightMapChannel = 1;
    await frame();
    material.lightMapIntensity = 0.5;
    await frame();
    material.occlusionMap = ao;
    await frame();
    const lamp = new DirectionalLight({ color: [0, 0, 1], intensity: 0.25 });
    scene.add(lamp);
    await frame();
    material.lightMap = null;
    await frame();
    scene.remove(lamp);
    material.occlusionMap = null;
    material.lightMap = srgb;
    material.lightMapIntensity = Math.PI;
    await frame();
    material.metalness = 1;
    await frame();
    material.unlit = true;
    srgb.dispose();
    await frame();
    return pixels;
  } finally {
    for (const resource of [
      renderer,
      target,
      geometry,
      lightMap,
      ao,
      srgb,
      material,
    ])
      resource.dispose();
  }
};
document.body.dataset.baked = "ready";
