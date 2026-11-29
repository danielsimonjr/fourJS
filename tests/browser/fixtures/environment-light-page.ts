import { planeGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import {
  Renderable,
  RenderTarget,
  Texture,
  setCubeBackground,
  setEnvironmentLight,
  type Renderer,
} from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourEnvironmentProbe?: (backend: "webgl" | "webgpu") => Promise<number[][]>;
  }
}
window.fourEnvironmentProbe = async (backend) => {
  registerStandardPipeline();
  const renderer: Renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.transform.position.z = 2;
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  const geometry = planeGeometry({ width: 1, height: 1 });
  const material = new StandardMaterial({
    baseColor: [1, 1, 1, 1],
    roughness: 0,
    metalness: 1,
  });
  scene.add(camera, new Renderable(geometry, material));
  const target = new RenderTarget({ width: 16, height: 16 });
  function makeCube(faces: number[][]): Texture {
    return new Texture({
      width: 1,
      height: 1,
      dimension: "cube",
      filter: "nearest",
      data: new Uint8Array(faces.flatMap((rgb) => [...rgb, 255])),
    });
  }
  const blue = [0, 0, 255],
    red = [255, 0, 0],
    green = [0, 255, 0];
  const sky = makeCube(Array(6).fill(green));
  const light = makeCube([blue, blue, blue, blue, red, blue]);
  const albedo = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    data: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]),
  });
  setCubeBackground(scene, sky);
  const pixels: number[][] = [];
  async function sample(): Promise<void> {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    const rgba = new Uint8Array(await renderer.readPixels!(target));
    for (const start of [0, (8 * 16 + 8) * 4])
      pixels.push(Array.from(rgba.subarray(start, start + 3)));
  }
  try {
    setEnvironmentLight(scene, light);
    await sample();
    material.roughness = 1;
    await sample();
    material.metalness = 0;
    await sample();
    setCubeBackground(scene, null);
    setEnvironmentLight(scene, light, 0.5);
    await sample();
    setEnvironmentLight(scene, null);
    await sample();
    // A transformed albedo selects the black texel; an optically matched
    // substrate lets the clearcoat reflection be measured in isolation.
    material.map = albedo;
    material.setTextureTransform("map", {
      repeat: [0, 0],
      offset: [0.75, 0.5],
    });
    material.ior = 1;
    setEnvironmentLight(scene, light);
    await sample();
    material.clearcoat = 1;
    await sample();
    material.clearcoatRoughness = 1;
    await sample();
    return pixels;
  } finally {
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    material.dispose();
    albedo.dispose();
    sky.dispose();
    light.dispose();
  }
};
document.body.dataset["environmentProbe"] = "ready";
