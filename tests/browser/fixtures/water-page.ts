import { WaterSurface } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline as registerGL,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline as registerGPU,
} from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/water-page.json" with { type: "json" };

const recorded = recordedPage(recording);
const size = 32,
  extent = 16;
const normal = (other: boolean) => {
  const data = new Uint8Array(8 * 8 * 4);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const i = (8 * y + x) * 4;
      data.set(
        [
          other ? 65 : 150 + 20 * (x % 4),
          other ? 120 + 20 * (y % 3) : 90,
          238,
          255,
        ],
        i,
      );
    }
  return data;
};
function nativeNormal(data: Uint8Array) {
  return new Texture({
    width: 8,
    height: 8,
    data,
    role: "data",
    filter: "nearest",
    wrap: "repeat",
  });
}
const modes = ["flow", "flow-map", "sunlit"] as const;
async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerGL();
  registerGPU();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(size, size);
  const nt = new RenderTarget({ width: size, height: size });
  const cam = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1,
    near: 0.2,
    far: 50,
  });
  cam.position.set(0, 4, 0);
  cam.rotation.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  const g = planeGeometry({ width: extent, height: extent });
  const maps = [
    nativeNormal(normal(false)),
    nativeNormal(normal(true)),
  ] as const;
  const results = [];
  for (const mode of modes) {
    const water = new WaterSurface(
      g,
      mode !== "sunlit"
        ? {
            mode: "flow",
            ...(mode === "flow-map" && { flowMap: maps[1] }),
            normalMaps: maps,
            reflectivity: 0.4,
            flowSpeed: 0.03,
            width: size,
            height: size,
          }
        : {
            mode,
            normalMap: maps[0],
            color: [0.25, 0.2, 0.15],
            sunColor: [0.3, 0.5, 0.7],
            distortionScale: 0.3,
            width: size,
            height: size,
          },
    );
    water.rotation.copy(cam.rotation);
    const scene = new Scene();
    scene.add(water);
    const objects = [];
    for (const [y, x, z, scale, color] of [
      [1, 0, 0, 1, [1, 0, 0, 1]],
      [-1, 0, 0, 1, [0, 0, 1, 1]],
      [0.8, -2, -2, 0.25, [0, 1, 0, 1]],
      [-0.8, 2, 2, 0.25, [1, 1, 0, 1]],
    ] as const) {
      const obj = new Mesh(g, new UnlitMaterial({ color, side: "double" }));
      obj.scale.set(scale, scale, 1);
      obj.position.set(x, y, z);
      obj.rotation.copy(cam.rotation);
      scene.add(obj);
      objects.push(obj);
    }
    const compare = [];
    const phases = [];
    for (const time of [0, 2.5]) {
      for (const o of objects) o.visible = true;
      if (!water.capture(r, scene, cam, time)) throw Error("Failed to capture");
      for (const o of objects) o.visible = false;
      r.render(scene, [createFullscreenViewport(cam)], undefined, nt);
      const native = new Uint8Array(await r.readPixels(nt)),
        upstream = new Uint8Array(size * size * 4);
      upstream.set(r187("upstream"));
      let error = 0;
      for (const [x, y] of [
        [9, 8],
        [8, 24],
        [24, 8],
        [23, 20],
      ]) {
        const i = (x + size * y) * 4;
        for (let k = 0; k < 3; k++)
          error = Math.max(error, Math.abs(native[i + k] - upstream[i + k]));
      }
      compare.push(error);
      phases.push([
        ...native.slice((16 * size + 16) * 4, (16 * size + 16) * 4 + 3),
      ]);
    }
    results.push({ mode, error: Math.max(...compare), phases });
    for (const obj of objects) obj.material.dispose();
    water.dispose();
  }
  maps.forEach((m) => m.dispose());
  g.dispose();
  nt.dispose();
  r.dispose();
  return results;
}
declare global {
  interface Window {
    waterProbe: typeof probe;
  }
}
window.waterProbe = probe;
document.body.dataset.water = "ready";
