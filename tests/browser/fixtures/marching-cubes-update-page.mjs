import { BufferGeometry, MarchingCubesField } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { MarchingCubes } from "three/addons/objects/MarchingCubes.js";

window.marchingCubesUpdateProbe = async function (gpu) {
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await reference.init();
  const n = 16,
    cap = 1800,
    w = 40,
    h = 32;
  const field = new MarchingCubesField(n);
  const geometry = new BufferGeometry({
    positions: new Float32Array(9 * cap),
    normals: new Float32Array(9 * cap),
  });
  const m = new UnlitMaterial({ color: [1, 1, 1, 1] }),
    rm = new T.MeshBasicMaterial({ color: 0xffffff });
  const cube = new MarchingCubes(n, rm, false, false, cap);
  cube.isolation = 0;
  const scene = new Scene(),
    rs = new T.Scene();
  scene.add(new Mesh(geometry, m));
  rs.add(cube);
  const c = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  c.position.z = rc.position.z = 3;
  const rt = new RenderTarget({ width: w, height: h }),
    tr = new T.RenderTarget(w, h);
  const view = { ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] };
  reference.setSize(w, h);
  reference.setClearColor(0, 1);
  reference.setRenderTarget(tr);
  resolveWorldTransforms(scene);
  const out = [];
  try {
    for (const [cx, r] of [
      [-0.45, 0.25],
      [0.08, 0.54],
      [0.48, 0.17],
      [0, 0],
      [-0.3, 0.31],
    ]) {
      cube.reset();
      for (let z = 0; z < n; z++)
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const density =
              r === 0
                ? -1
                : r * r -
                  (((2 * x) / n - 1 - cx) ** 2 +
                    ((2 * y) / n - 1) ** 2 +
                    ((2 * z) / n - 1) ** 2);
            field.setCell(x, y, z, density);
            cube.setCell(x, y, z, density);
          }
      field.extractInto(geometry, 0);
      cube.update();
      renderer.render(scene, [view], undefined, rt);
      reference.render(rs, rc);
      const pixels = new Uint8Array(await renderer.readPixels(rt));
      const oracle = await reference.readRenderTargetPixelsAsync(
        tr,
        0,
        0,
        w,
        h,
      );
      let covered = 0,
        differences = 0;
      for (let i = 0; i < pixels.length; i++) {
        if (i % 4 === 0 && pixels[i] !== 0) covered++;
        if (pixels[i] !== oracle[i]) differences++;
      }
      out.push({
        covered,
        differences,
        count: geometry.drawRange.count,
        expected: cube.count,
      });
    }
    return out;
  } finally {
    rt.dispose();
    geometry.dispose();
    m.dispose();
    renderer.dispose();
    cube.geometry.dispose();
    rm.dispose();
    tr.dispose();
    await reference.dispose();
  }
};
document.body.dataset.marchingEdit = "ready";
