import { WaterSurface } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerGlShadowAtlas,
  registerShadowPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  createFullscreenViewport,
} from "@fourjs/scene";

async function sample(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerShadowPipeline();
  registerGlShadowAtlas();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(32, 32);
  const norm = new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([128, 128, 255, 255]),
    role: "data",
  });
  const plane = planeGeometry({ width: 2, height: 2 }),
    patch = planeGeometry({ width: 0.7, height: 2 });
  const water = new WaterSurface(plane, {
    mode: "sunlit",
    width: 32,
    height: 32,
    color: [0.5, 0.6, 0.8],
    normalMap: norm,
    sunColor: [0, 0, 0],
  });
  const mat = new UnlitMaterial({
      colorWrite: false,
      depthWrite: false,
      shadowSide: "double",
    }),
    blocker = new Mesh(patch, mat);
  const scene = new Scene(),
    cam = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 12,
    }),
    sun = new DirectionalLight({
      castShadow: true,
      shadow: { extent: 2, far: 8, mapSize: 128 },
    });
  for (const node of [water, blocker, cam, sun])
    node.rotation.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  water.castShadow = false;
  cam.position.set(0, 4, 0);
  sun.position.set(0, 3, 0);
  scene.add(water, blocker, sun);
  const target = new RenderTarget({ width: 32, height: 32 });
  const frame = async (x: number) => {
    blocker.position.set(x, 0.4, 0);
    water.capture(renderer, scene, cam, 0);
    renderer.render(scene, [createFullscreenViewport(cam)], undefined, target);
    const data = new Uint8Array(await renderer.readPixels(target));
    return [8, 24].map((x) => data[(32 * 16 + x) * 4 + 2]);
  };
  try {
    const left = await frame(-0.5),
      right = await frame(0.5);
    water.receiveShadow = false;
    const disabled = await frame(0.5);
    water.receiveShadow = true;
    scene.remove(sun);
    const noLight = await frame(0.5);
    return { left, right, disabled, noLight };
  } finally {
    renderer.dispose();
    target.dispose();
    water.dispose();
    plane.dispose();
    patch.dispose();
    norm.dispose();
    mat.dispose();
  }
}
declare global {
  interface Window {
    waterShadow: typeof sample;
  }
}
window.waterShadow = sample;
document.body.dataset.waterShadow = "ready";
