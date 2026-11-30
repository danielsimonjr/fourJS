import { planeGeometry } from "@fourjs/geometry";
import {
  LitMaterial,
  NodeMaterialBuilder,
  SpriteMaterial,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import {
  Renderable,
  RenderTarget,
  Sprite,
  setSceneFog,
  setCubeBackground,
  Texture,
  type Renderer,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  registerStandardPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  PerspectiveCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";

declare global {
  interface Window {
    fourFogProbe?: (
      backend: "webgl" | "webgpu",
      reversedDepthBuffer?: boolean,
    ) => Promise<number[][]>;
  }
}
window.fourFogProbe = async (backend, reversedDepthBuffer = false) => {
  registerStandardPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer: Renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer,
  });
  const scene = new Scene();
  scene.ambientLight.fill(1);
  const nearCamera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 50,
  });
  const farCamera = new PerspectiveCamera({
    aspect: 1,
    fieldOfView: 0.5,
    near: 0.1,
    far: 50,
  });
  nearCamera.transform.position.z = 3;
  farCamera.transform.position.z = 7;
  const geometry = planeGeometry({ width: 1, height: 1 });
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.constant([1, 0, 0, 1]);
  const translucent = new UnlitMaterial({
    color: [1, 0, 0, 1],
    transparent: true,
  });
  const materials = [
    translucent,
    new LitMaterial({ color: [1, 0, 0, 1] }),
    new StandardMaterial({ baseColor: [1, 0, 0, 1], metalness: 0 }),
    builder.build(),
  ];
  const cube = new Texture({
    width: 1,
    height: 1,
    dimension: "cube",
    data: new Uint8Array(Array(6).fill([0, 255, 0, 255]).flat()),
  });
  setCubeBackground(scene, cube);
  scene.add(nearCamera, farCamera);
  const redTexel = new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([255, 0, 0, 255]),
  });
  const spriteMaterial = new SpriteMaterial({ texture: redTexel });
  const meshes = [
    ...materials.map((m) => new Renderable(geometry, m)),
    new Sprite(spriteMaterial, { width: 1, height: 1 }),
  ];
  scene.add(...meshes);
  const target = new RenderTarget({ width: 32, height: 16 });
  const views = [nearCamera, farCamera].map((camera, i) => ({
    ...createFullscreenViewport(camera),
    x: i * 0.5,
    width: 0.5,
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  }));
  const result: number[][] = [];
  const sample = async () => {
    resolveWorldTransforms(scene);
    renderer.render(scene, views, undefined, target);
    const pixels = new Uint8Array(await renderer.readPixels!(target));
    for (const [x, y] of [
      [8, 8],
      [24, 8],
      [0, 0],
    ]) {
      const start = 4 * (y * 32 + x);
      result.push(Array.from(pixels.slice(start, start + 3)));
    }
  };
  try {
    for (let i = 0; i < meshes.length; i++) {
      meshes.forEach((m, j) => {
        m.visible = i === j;
      });
      setSceneFog(scene, { kind: "linear", near: 1, far: 9, color: [0, 0, 1] });
      await sample();
      setSceneFog(scene, { kind: "exp2", density: 0.2, color: [0, 0, 1] });
      await sample();
    }
    setSceneFog(scene, null);
    await sample();
    meshes.forEach((m, i) => {
      m.visible = i === 0;
    });
    translucent.opacity = 0.5;
    setSceneFog(scene, { kind: "linear", near: 1, far: 9, color: [0, 0, 1] });
    await sample();
    return result;
  } finally {
    renderer.dispose();
    target.dispose();
    geometry.dispose();
    materials.forEach((m) => m.dispose());
    cube.dispose();
    redTexel.dispose();
    spriteMaterial.dispose();
  }
};
document.body.dataset["fogProbe"] = "ready";
