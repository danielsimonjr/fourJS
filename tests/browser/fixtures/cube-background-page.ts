import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix3, Vector3 } from "@fourjs/math";
import {
  Renderable,
  RenderTarget,
  Texture,
  setCubeBackground,
  setSceneBackgroundColor,
  setSceneTextureBackground,
  type Renderer,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourCubeBackgroundProbe?: (
      backend: "webgl" | "webgpu",
    ) => Promise<number[][]>;
  }
}
window.fourCubeBackgroundProbe = async (backend) => {
  const canvas = document.createElement("canvas");
  const renderer: Renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas });
  const scene = new Scene();
  const cube = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    filter: "nearest",
    data: new Uint8Array([
      255, 0, 0, 255, 0, 255, 0, 255, 255, 0, 255, 255, 255, 255, 0, 255, 0,
      255, 255, 255, 0, 0, 255, 255,
    ]),
  });
  setCubeBackground(scene, cube);
  const image = new Texture({
    width: 2,
    height: 1,
    filter: "nearest",
    data: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]),
  });

  const left = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const right = new PerspectiveCamera({
    aspect: 1,
    fieldOfView: 0.75,
    near: 0.1,
    far: 10,
  });
  const rig = new Group();
  rig.transform.position.set(11, 0, 12);
  rig.add(left, right);
  scene.add(rig);
  right.transform.rotation.setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);
  const views = [left, right].map((camera, index) => ({
    ...createFullscreenViewport(camera, "cube-" + index),
    x: index * 0.5,
    width: 0.5,
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  }));
  const geometry = planeGeometry({ width: 0.75, height: 0.75 });
  const frontMaterial = new UnlitMaterial({ color: [1, 1, 1, 1] });
  const front = new Renderable(geometry, frontMaterial);
  front.transform.position.set(11, 0, 10);
  scene.add(front);
  const target = new RenderTarget({ width: 16, height: 8, depth: true });
  const pixels: number[][] = [];
  async function frame(): Promise<void> {
    resolveWorldTransforms(scene);
    renderer.render(scene, views, undefined, target);
    const bytes = new Uint8Array(await renderer.readPixels!(target));
    for (const [x, y] of [
      [0, 0],
      [4, 4],
      [12, 4],
    ]) {
      const start = (y * 16 + x) * 4;
      pixels.push(Array.from(bytes.slice(start, start + 4)));
    }
  }
  try {
    await frame();
    setSceneTextureBackground(scene, image);
    await frame();
    const matrix = new Matrix3().set(-1, 0, 1, 0, 1, 0, 0, 0, 1);
    setSceneTextureBackground(scene, image, { matrix, intensity: 0.5 });
    await frame();
    setSceneTextureBackground(scene, null);
    rig.transform.position.set(111, 70, 93);
    await frame();
    setCubeBackground(scene, null);
    await frame();
    setSceneBackgroundColor(scene, [0, 1, 0]);
    await frame();
    setSceneBackgroundColor(scene, null);
    await frame();
    return pixels;
  } finally {
    image.dispose();
    cube.dispose();
    geometry.dispose();
    frontMaterial.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset["cubeProbe"] = "ready";
