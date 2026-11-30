import { PlanarSurface } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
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
import { Reflector } from "three/addons/objects/Reflector.js";
import { Refractor } from "three/addons/objects/Refractor.js";
const size = 32,
  extent = 16;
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
  cam.rotation.set(Math.sin(-Math.PI / 5), 0, 0, Math.cos(Math.PI / 5));
  tc.quaternion.copy(new T.Quaternion(cam.rotation.x, 0, 0, cam.rotation.w));
  const g = planeGeometry({ width: extent, height: extent }),
    tg = new T.PlaneGeometry(extent, extent);
  const results = [];
  for (const mode of ["reflection", "refraction"] as const) {
    const color = [0.25, 0.6, 0.8] as const;
    const surface = new PlanarSurface(g, {
      mode,
      width: size,
      height: size,
      color,
    });
    const opts = {
      color: new T.Color(...color),
      textureWidth: size,
      textureHeight: size,
      multisample: 0,
    };
    const referenceSurface =
      mode === "reflection" ? new Reflector(tg, opts) : new Refractor(tg, opts);
    surface.rotation.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
    referenceSurface.quaternion.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
    const scene = new Scene(),
      ts = new T.Scene();
    scene.add(surface);
    ts.add(referenceSurface);
    const objects = [],
      tObjects = [];
    for (const [y, x, z, scale, color] of [
      [1, 0, 0, 1, [0.25, 0.65, 0.7, 1]],
      [-1, 0, 0, 1, [0.75, 0.1, 0.4, 1]],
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
      obj.rotation.copy(surface.rotation);
      to.position.set(x, y, z);
      to.quaternion.copy(referenceSurface.quaternion);
      scene.add(obj);
      ts.add(to);
      objects.push(obj);
      tObjects.push(to);
    }
    const compare = [];
    const centerColors = [];
    const hook = referenceSurface.onBeforeRender.bind(referenceSurface);
    for (const x of [0, 0.7]) {
      cam.position.set(x, 4, 0);
      tc.position.set(x, 4, 0);
      for (const o of [...objects, ...tObjects]) o.visible = true;
      if (!surface.capture(r, scene, cam)) throw Error("Failed to capture");
      referenceSurface.onBeforeRender = hook;
      t.render(ts, tc);
      referenceSurface.onBeforeRender = () => {};
      for (const o of [...objects, ...tObjects]) o.visible = false;
      r.render(scene, [createFullscreenViewport(cam)], undefined, nt);
      t.render(ts, tc);
      const native = new Uint8Array(await r.readPixels(nt)),
        upstream = new Uint8Array(size * size * 4);
      t.readRenderTargetPixels(tt, 0, 0, size, size, upstream);
      let error = 0;
      const colors = new Set<string>();
      let checked = 0;
      for (let y = 1; y < size - 1; y++)
        for (let x = 1; x < size - 1; x++) {
          const i = (x + size * y) * 4;
          // Native capture filtering need not match r187's multisampling at silhouette texels.
          // Compare interiors of every distinct region across the oblique surface.
          const same = [
            -size - 1,
            -size,
            -size + 1,
            -1,
            1,
            size - 1,
            size,
            size + 1,
          ].every((offset) =>
            [0, 1, 2].every(
              (c) =>
                Math.abs(upstream[i + c] - upstream[i + offset * 4 + c]) <= 1,
            ),
          );
          if (!same) continue;
          checked++;
          colors.add(upstream.slice(i, i + 3).join(","));
          for (let k = 0; k < 3; k++)
            error = Math.max(error, Math.abs(native[i + k] - upstream[i + k]));
        }
      if (checked < 400 || colors.size < 2)
        throw new Error(
          `Insufficient spatial evidence: ${checked}, ${colors.size}`,
        );
      compare.push(error);
      centerColors.push([
        ...native.slice((16 * size + 16) * 4, (16 * size + 16) * 4 + 3),
      ]);
    }
    results.push({ mode, error: Math.max(...compare), centerColors });
    for (const obj of objects) obj.material.dispose();
    for (const o of tObjects) o.material.dispose();
    surface.dispose();
    referenceSurface.dispose();
  }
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
    planarSurfaceProbe: typeof probe;
  }
}
window.planarSurfaceProbe = probe;
document.body.dataset.planarSurface = "ready";
