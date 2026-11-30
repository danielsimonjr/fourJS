import * as THREE from "three";
import {
  RenderTarget,
  Texture,
  setCubeBackground,
  type CubeBackgroundOptions,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";

const colors = [0xff0000, 0x00ff00, 0xff00ff, 0xffff00, 0x00ffff, 0x0000ff];
const angles = { x: 0, y: Math.PI / 2, z: 0 };
const settings: CubeBackgroundOptions[] = [
  {},
  { intensity: 0.5 },
  { rotation: angles },
  { rotation: { x: Math.PI / 2, y: Math.PI / 2, z: 0, order: "YXZ" } },
  { blurriness: 0.5 },
  { blurriness: 1 },
  { intensity: 0 },
  { rotation: { x: Math.PI / 2, y: Math.PI / 2, z: 0, order: "XYZ" } },
];
const edge = 16;

async function native(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const data = new Uint8Array(edge * edge * 6 * 4);
  colors.forEach((c, face) => {
    for (let i = 0; i < edge * edge; i++)
      data.set(
        [c >> 16, (c >> 8) & 255, c & 255, 255],
        (face * edge * edge + i) * 4,
      );
  });
  const cube = new Texture({
    width: edge,
    height: edge,
    dimension: "cube",
    data,
    colorSpace: "linear",
    filter: "nearest",
  });
  const target = new RenderTarget({ width: 9, height: 9 }),
    scene = new Scene(),
    view = createFullscreenViewport(new PerspectiveCamera());
  const out: number[][] = [];
  try {
    for (const option of settings) {
      setCubeBackground(scene, cube, option);
      renderer.render(scene, [view], undefined, target);
      const pixels = new Uint8Array(await renderer.readPixels(target));
      out.push(Array.from(pixels.slice(160, 164)));
    }
    return out;
  } finally {
    cube.dispose();
    target.dispose();
    renderer.dispose();
  }
}

function reference() {
  const r = new THREE.WebGLRenderer();
  const cube = new THREE.WebGLCubeRenderTarget(edge);
  const out = new THREE.WebGLRenderTarget(9, 9);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera();
  try {
    colors.forEach((color, face) => {
      r.setRenderTarget(cube, face);
      r.setClearColor(color, 1);
      r.clear();
    });
    scene.background = cube.texture;
    r.setRenderTarget(out);
    return settings.map(({ intensity = 1, rotation, blurriness = 0 }) => {
      scene.backgroundIntensity = intensity;
      scene.backgroundBlurriness = blurriness;
      scene.backgroundRotation.set(
        rotation?.x ?? 0,
        rotation?.y ?? 0,
        rotation?.z ?? 0,
        rotation?.order ?? "XYZ",
      );
      r.render(scene, camera);
      const pixel = new Uint8Array(4);
      r.readRenderTargetPixels(out, 4, 4, 1, 1, pixel);
      return Array.from(pixel);
    });
  } finally {
    cube.dispose();
    out.dispose();
    r.dispose();
  }
}
declare global {
  interface Window {
    fourCubeControls?: (
      backend: "webgl" | "webgpu",
    ) => Promise<{ native: number[][]; reference: number[][] }>;
  }
}
window.fourCubeControls = async (backend) => ({
  native: await native(backend),
  reference: reference(),
});
document.body.dataset["cubeControls"] = "ready";
