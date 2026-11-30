import * as T from "three";
import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function probe(gpu: boolean) {
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const oracle = new T.WebGLRenderer(),
    rt = new T.WebGLRenderTarget(17, 17),
    target = new RenderTarget({ width: 17, height: 17 });
  oracle.setRenderTarget(rt);
  const scene = new T.Scene();
  const colors = [
    [240, 40, 20],
    [18, 225, 32],
    [20, 38, 224],
    [211, 194, 14],
    [164, 24, 170],
    [19, 174, 186],
  ];
  const cube = new T.CubeTexture(
    colors.map(
      (rgb) =>
        new T.DataTexture(
          new Uint8Array(
            Array.from({ length: 16 }, () => [...rgb, 255]).flat(),
          ),
          4,
          4,
        ),
    ),
  );
  cube.needsUpdate = true;
  const g = new T.BufferGeometry().copy(new T.PlaneGeometry(0.65, 0.65));
  const mat = new T.MeshStandardMaterial({
    metalness: 1,
    roughness: 0,
    color: 0xffffff,
  });
  const mesh = new T.Mesh(g, mat);
  scene.add(mesh);
  scene.background = cube;
  scene.environment = cube;
  const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      near: 0.1,
      far: 10,
      aspect: 1,
    }),
    rc = new T.PerspectiveCamera(60, 1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const results = [];
  for (const [sky, light, intensity] of [
    [0, 0, 1],
    [Math.PI / 2, -Math.PI / 2, 0.5],
    [-Math.PI / 2, Math.PI / 2, 0.75],
  ]) {
    scene.backgroundRotation.y = sky;
    scene.environmentRotation.y = light;
    scene.backgroundIntensity = 0.6;
    scene.environmentIntensity = intensity;
    const asset = parseThreeObject(scene.toJSON());
    asset.root.add(camera);
    resolveWorldTransforms(asset.root);
    renderer.render(
      asset.root,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    oracle.render(scene, rc);
    const read = new Uint8Array(await renderer.readPixels(target)),
      reference = new Uint8Array(17 * 17 * 4);
    oracle.readRenderTargetPixels(rt, 0, 0, 17, 17, reference);
    const rgb = (pixels: Uint8Array, index: number) =>
      Array.from(pixels.subarray(index * 4, index * 4 + 3));
    results.push({
      sky: rgb(read, 18),
      refSky: rgb(reference, 18),
      metal: rgb(read, 144),
      refMetal: rgb(reference, 144),
    });
    asset.root.remove(camera);
    asset.dispose();
  }
  mat.dispose();
  g.dispose();
  cube.dispose();
  rt.dispose();
  target.dispose();
  oracle.dispose();
  renderer.dispose();
  return results;
}
declare global {
  interface Window {
    threeSceneEnvironment: typeof probe;
  }
}
window.threeSceneEnvironment = probe;
document.body.dataset["threeSceneEnvironment"] = "ready";
