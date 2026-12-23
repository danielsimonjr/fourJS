import { PlanarSurface } from "fourJS";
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
import recording from "./recorded/planar-surface-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const size = 32,
  extent = 16;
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
  cam.rotation.set(Math.sin(-Math.PI / 5), 0, 0, Math.cos(Math.PI / 5));
  const g = planeGeometry({ width: extent, height: extent });
  const results = [];
  const data = Uint8Array.from({ length: 8 * 8 * 4 }, (_, i) => {
    const x = (i >> 2) % 8,
      y = i >> 5;
    return [(x * 101 + y * 59) % 256, (x * 37 + y * 89) % 256, 0, 255][i % 4];
  });
  const dudv = new Texture({
    width: 8,
    height: 8,
    data,
    role: "data",
    wrap: "repeat",
    filter: "nearest",
  });
  for (const mode of ["reflection", "refraction", "dudv"] as const) {
    const color = [0.25, 0.6, 0.8] as const;
    const surface = new PlanarSurface(g, {
      mode: mode === "dudv" ? "refraction" : mode,
      ...(mode === "dudv" && { dudvMap: dudv }),
      width: size,
      height: size,
      color,
    });
    surface.rotation.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
    const scene = new Scene();
    scene.add(surface);
    const objects = [];
    for (const [y, x, z, scale, color] of [
      [1, 0, 0, 1, [0.25, 0.65, 0.7, 1]],
      [-1, 0, 0, 1, [0.75, 0.1, 0.4, 1]],
      [0.8, -2, -2, 0.25, [0, 1, 0, 1]],
      [-0.8, 2, 2, 0.25, [1, 1, 0, 1]],
    ] as const) {
      const obj = new Mesh(g, new UnlitMaterial({ color, side: "double" }));
      obj.scale.set(scale, scale, 1);
      obj.position.set(x, y, z);
      obj.rotation.copy(surface.rotation);
      scene.add(obj);
      objects.push(obj);
    }
    const compare = [];
    const centerColors = [];
    let previous: Uint8Array | undefined;
    let fullFrameError = 0;
    let changedPixels = 0;
    for (const frame of [0, 1]) {
      const x = mode === "dudv" ? 0 : frame * 0.7;
      if (mode === "dudv") surface.time = frame * 11;
      cam.position.set(x, 4, 0);
      for (const o of objects) o.visible = true;
      if (!surface.capture(r, scene, cam)) throw Error("Failed to capture");
      for (const o of objects) o.visible = false;
      r.render(scene, [createFullscreenViewport(cam)], undefined, nt);
      const native = new Uint8Array(await r.readPixels(nt)),
        upstream = new Uint8Array(size * size * 4);
      upstream.set(r187("upstream"));
      let totalError = 0;
      for (let i = 0; i < native.length; i += 4) {
        for (let c = 0; c < 3; c++)
          totalError += Math.abs(native[i + c] - upstream[i + c]);
      }
      fullFrameError = Math.max(fullFrameError, totalError / (3 * size * size));
      if (previous) {
        for (let i = 0; i < native.length; i += 4)
          if (Math.abs(native[i] - previous[i]) > 20) changedPixels++;
      }
      previous = native;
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
    results.push({
      mode,
      error: Math.max(...compare),
      centerColors,
      changedPixels,
      fullFrameError,
    });
    for (const obj of objects) obj.material.dispose();
    surface.dispose();
  }
  dudv.dispose();
  g.dispose();
  nt.dispose();
  r.dispose();
  return results;
}
declare global {
  interface Window {
    planarSurfaceProbe: typeof probe;
  }
}
window.planarSurfaceProbe = probe;
document.body.dataset.planarSurface = "ready";
