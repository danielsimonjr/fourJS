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
import * as T from "three";
import { Water } from "three/addons/objects/Water.js";
import { Water as Flow } from "three/addons/objects/Water2.js";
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
function threeNormal(data: Uint8Array) {
  const tex = new T.DataTexture(new Uint8Array(data), 8, 8);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}
const modes = ["flow", "flow-map", "sunlit"] as const;
async function probe(gpu: boolean) {
  registerGL();
  registerGPU();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(size, size);
  const t = new T.WebGLRenderer({ antialias: false });
  t.setSize(size, size);
  t.setClearColor(0, 1);
  const nt = new RenderTarget({ width: size, height: size }),
    tt = new T.WebGLRenderTarget(size, size);
  t.setRenderTarget(tt);
  const cam = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1,
      near: 0.2,
      far: 50,
    }),
    tc = new T.PerspectiveCamera(60, 1, 0.2, 50);
  for (const c of [cam, tc]) {
    c.position.set(0, 4, 0);
  }
  cam.rotation.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  tc.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  const g = planeGeometry({ width: extent, height: extent }),
    tg = new T.PlaneGeometry(extent, extent);
  const maps = [
      nativeNormal(normal(false)),
      nativeNormal(normal(true)),
    ] as const,
    tm = [threeNormal(normal(false)), threeNormal(normal(true))] as const;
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
    const tw =
      mode !== "sunlit"
        ? new Flow(tg, {
            ...(mode === "flow-map" && { flowMap: tm[1] }),
            normalMap0: tm[0],
            normalMap1: tm[1],
            reflectivity: 0.4,
            flowSpeed: 0,
            textureWidth: size,
            textureHeight: size,
          })
        : new Water(tg, {
            waterNormals: tm[0],
            waterColor: new T.Color(0.25, 0.2, 0.15),
            sunColor: new T.Color(0.3, 0.5, 0.7),
            distortionScale: 0.3,
            textureWidth: size,
            textureHeight: size,
          });
    water.rotation.copy(cam.rotation);
    tw.quaternion.copy(tc.quaternion);
    const scene = new Scene(),
      ts = new T.Scene();
    scene.add(water);
    ts.add(tw);
    const objects = [],
      tObjects = [];
    for (const [y, x, z, scale, color] of [
      [1, 0, 0, 1, [1, 0, 0, 1]],
      [-1, 0, 0, 1, [0, 0, 1, 1]],
      [0.8, -2, -2, 0.25, [0, 1, 0, 1]],
      [-0.8, 2, 2, 0.25, [1, 1, 0, 1]],
    ] as const) {
      const obj = new Mesh(g, new UnlitMaterial({ color, side: "double" })),
        to = new T.Mesh(
          tg,
          new T.MeshBasicMaterial({
            color: new T.Color(color[0], color[1], color[2]),
            side: T.DoubleSide,
          }),
        );
      obj.scale.set(scale, scale, 1);
      to.scale.set(scale, scale, 1);
      obj.position.set(x, y, z);
      obj.rotation.copy(cam.rotation);
      to.position.set(x, y, z);
      to.quaternion.copy(tc.quaternion);
      scene.add(obj);
      ts.add(to);
      objects.push(obj);
      tObjects.push(to);
    }
    const compare = [];
    const phases = [];
    const hook = tw.onBeforeRender.bind(tw);
    for (const time of [0, 2.5]) {
      for (const o of [...objects, ...tObjects]) o.visible = true;
      if (!water.capture(r, scene, cam, time)) throw Error("Failed to capture");
      tw.onBeforeRender = hook;
      if (mode === "sunlit") tw.material.uniforms.time.value = time;
      t.render(ts, tc);
      tw.onBeforeRender = () => {};
      for (const o of [...objects, ...tObjects]) o.visible = false;
      if (mode !== "sunlit") {
        const c = tw.material.uniforms.config.value as T.Vector4;
        c.x = time * 0.03;
        c.y = (c.x + 0.075) % 0.15;
      }
      r.render(scene, [createFullscreenViewport(cam)], undefined, nt);
      t.render(ts, tc);
      const native = new Uint8Array(await r.readPixels(nt)),
        upstream = new Uint8Array(size * size * 4);
      t.readRenderTargetPixels(tt, 0, 0, size, size, upstream);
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
    for (const o of tObjects) o.material.dispose();
    water.dispose();
    tw.material.dispose();
  }
  maps.forEach((m) => m.dispose());
  tm.forEach((m) => m.dispose());
  tg.dispose();
  g.dispose();
  nt.dispose();
  tt.dispose();
  r.dispose();
  t.dispose();
  return results;
}
declare global {
  interface Window {
    waterProbe: typeof probe;
  }
}
window.waterProbe = probe;
document.body.dataset.water = "ready";
