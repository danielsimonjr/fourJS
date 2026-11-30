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
import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { Line2 } from "three/addons/lines/Line2.js";

/** Compare complete binary coverage masks with the r187 world-unit impostor. */
export async function probeWorldLines(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new THREE.WebGLRenderer({ antialias: false });
  const material = new UnlitMaterial({ color: [1, 1, 1, 1] });
  const results = [];
  try {
    for (const [w, h, depth, slope] of [
      [96, 64, 3, 0],
      [80, 80, 6, 0],
      [96, 64, 4, 1],
    ]) {
      renderer.resize(w, h);
      const target = new RenderTarget({ width: w, height: h }),
        rt = new THREE.WebGLRenderTarget(w, h);
      const camera = new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: w / h,
        near: 0.1,
        far: 30,
      });
      const rc = new THREE.PerspectiveCamera(60, w / h, 0.1, 30);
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
        const rg = new LineGeometry().setPositions(
          points.flatMap((p) => [p.x, p.y, p.z]),
        );
        const rm = new LineMaterial({
          color: 0xffffff,
          linewidth: 0.45,
          worldUnits: true,
          dashed,
          dashSize: 0.6,
          gapSize: 0.35,
          dashOffset: 0.1,
        });
        const line = new Line2(rg, rm);
        line.computeLineDistances();
        const rs = new THREE.Scene();
        rs.add(line);
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
        const reference = new Uint8Array(w * h * 4);
        ref.readRenderTargetPixels(rt, 0, 0, w, h, reference);
        let mismatch = 0,
          ink = 0;
        for (let i = 0; i < native.length; i += 4) {
          if (reference[i] > 128) ink++;
          if (native[i] > 128 !== reference[i] > 128) mismatch++;
        }
        results.push({ mismatch, ink });
        rg.dispose();
        rm.dispose();
        g.dispose();
      }
      target.dispose();
      rt.dispose();
    }
    return results;
  } finally {
    renderer.dispose();
    ref.dispose();
    material.dispose();
  }
}
