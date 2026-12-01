import * as T from "three";
import { parseThreeObject, writeThreeObject } from "fourJS";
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
  async function sample() {
    const asset = parseThreeObject(scene.toJSON());
    const exported = new T.ObjectLoader().parse(
      writeThreeObject(asset.root),
    ) as T.Scene;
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
    oracle.render(exported, rc);
    const roundTrip = new Uint8Array(reference.length);
    oracle.readRenderTargetPixels(rt, 0, 0, 17, 17, roundTrip);
    const rgb = (pixels: Uint8Array, index: number) =>
      Array.from(pixels.subarray(index * 4, index * 4 + 3));
    const result = {
      sky: rgb(read, 18),
      refSky: rgb(reference, 18),
      metal: rgb(read, 144),
      refMetal: rgb(reference, 144),
      exportedSky: rgb(roundTrip, 18),
      exportedMetal: rgb(roundTrip, 144),
    };
    for (const texture of new Set([exported.background, exported.environment]))
      if (texture instanceof T.Texture) texture.dispose();
    exported.traverse((node) => {
      if (node instanceof T.Mesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
    asset.root.remove(camera);
    asset.dispose();
    return result;
  }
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
    results.push(await sample());
  }
  const screen = new T.DataTexture(
    Uint8Array.of(
      250,
      45,
      15,
      255,
      20,
      195,
      32,
      255,
      75,
      50,
      200,
      255,
      17,
      25,
      35,
      255,
    ),
    2,
    2,
  );
  screen.center.set(0.5, 0.5);
  screen.rotation = Math.PI / 2;
  screen.needsUpdate = true;
  scene.background = screen;
  scene.backgroundIntensity = 0.5;
  scene.environment = null;
  mesh.visible = false;
  const flat = await sample();
  const colorsByLongitude = new Uint8Array(64 * 32 * 4);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 64; x++)
      colorsByLongitude.set(
        [...colors[Math.floor(x / 16)], 255],
        (y * 64 + x) * 4,
      );
  const panorama = new T.DataTexture(colorsByLongitude, 64, 32);
  panorama.mapping = T.EquirectangularReflectionMapping;
  panorama.needsUpdate = true;
  scene.background = scene.environment = panorama;
  scene.backgroundRotation.y = 0.5;
  scene.environmentRotation.y = -0.5;
  mesh.visible = true;
  scene.environmentIntensity = 0.75;
  const pano = await sample();
  screen.dispose();
  panorama.dispose();
  mat.dispose();
  g.dispose();
  cube.dispose();
  rt.dispose();
  target.dispose();
  oracle.dispose();
  renderer.dispose();
  return { cubes: results, flat, pano };
}
declare global {
  interface Window {
    threeSceneEnvironment: typeof probe;
  }
}
window.threeSceneEnvironment = probe;
document.body.dataset["threeSceneEnvironment"] = "ready";
