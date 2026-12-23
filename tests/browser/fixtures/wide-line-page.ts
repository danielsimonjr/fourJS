import { wideLineGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Returns observed raster thickness for horizontal lines at two camera depths. */
export async function probeWideLines(backend: "webgl" | "webgpu") {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const target = new RenderTarget({ width: 64, height: 64 });
  const scene = new Scene(),
    camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: 1,
      near: 1,
      far: 20,
    });
  camera.updateProjectionMatrix();
  const options = {
    clipFromLocal: camera.projectionMatrix,
    viewportWidth: 64,
    viewportHeight: 64,
    width: 8,
  };
  const build = (depth: number, y: number) =>
    wideLineGeometry(
      [
        { x: -depth / 2, y, z: -depth },
        { x: depth / 2, y, z: -depth },
      ],
      options,
    );
  const near = build(2, 0.75),
    far = build(8, -3),
    red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    green = new UnlitMaterial({ color: [0, 1, 0, 1] });
  try {
    scene.add(camera, new Mesh(near, red), new Mesh(far, green));
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const bytes = new Uint8Array(await renderer.readPixels(target));
    let r = 0,
      g = 0;
    for (let y = 0; y < 64; y++) {
      const i = 4 * (y * 64 + 32);
      if (bytes[i] > 200) r++;
      if (bytes[i + 1] > 200) g++;
    }
    return [r, g];
  } finally {
    near.dispose();
    far.dispose();
    green.dispose();
    red.dispose();
    target.dispose();
    renderer.dispose();
  }
}

import { worldWideLineGeometry } from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/wide-line-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compare complete binary coverage masks with the r187 world-unit impostor. */
export async function probeWorldLines(backend: "webgl" | "webgpu") {
  const r187 = recorded.inOrder(backend);
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const material = new UnlitMaterial({ color: [1, 1, 1, 1] });
  const results = [];
  try {
    for (const [w, h, depth, slope] of [
      [96, 64, 3, 0],
      [80, 80, 6, 0],
      [96, 64, 4, 1],
    ]) {
      renderer.resize(w, h);
      const target = new RenderTarget({ width: w, height: h });
      const camera = new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: w / h,
        near: 0.1,
        far: 30,
      });
      camera.updateProjectionMatrix();
      for (const dashed of [false, true]) {
        const points = [
          { x: -1.5, y: 0, z: -depth + slope },
          { x: 1.5, y: 0, z: -depth - slope },
        ];
        const dash = { dashSize: 0.6, gapSize: 0.35, offset: 0.1 };
        const g = worldWideLineGeometry(points, {
          width: 0.45,
          near: 0.1,
          viewFromLocal: new Matrix4(),
          dash: dashed ? dash : undefined,
        });
        const scene = new Scene();
        scene.add(camera, new Mesh(g, material));
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        const native = new Uint8Array(await renderer.readPixels(target));
        // One byte for each pixel: 1 where r187 draws the line.
        const reference = r187("coverage");
        let mismatch = 0,
          ink = 0;
        for (let i = 0; i < native.length; i += 4) {
          const covered = reference[i / 4] === 1;
          if (covered) ink++;
          if (native[i] > 128 !== covered) mismatch++;
        }
        results.push({ mismatch, ink });
        g.dispose();
      }
      target.dispose();
    }
    return results;
  } finally {
    renderer.dispose();
    material.dispose();
  }
}
