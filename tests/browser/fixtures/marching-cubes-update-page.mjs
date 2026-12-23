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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/marching-cubes-update-page.json" with { type: "json" };

window.marchingCubesUpdateProbe = async function (gpu) {
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const n = 16,
    cap = 1800,
    w = 40,
    h = 32;
  const field = new MarchingCubesField(n);
  const geometry = new BufferGeometry({
    positions: new Float32Array(9 * cap),
    normals: new Float32Array(9 * cap),
  });
  const m = new UnlitMaterial({ color: [1, 1, 1, 1] });
  const scene = new Scene();
  scene.add(new Mesh(geometry, m));
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  c.position.z = 3;
  const rt = new RenderTarget({ width: w, height: h });
  const view = { ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] };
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
          }
      field.extractInto(geometry, 0);
      renderer.render(scene, [view], undefined, rt);
      const pixels = new Uint8Array(await renderer.readPixels(rt));
      const oracle = r187("oracle");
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
        expected: r187("count"),
      });
    }
    return out;
  } finally {
    rt.dispose();
    geometry.dispose();
    m.dispose();
    renderer.dispose();
  }
};
document.body.dataset.marchingEdit = "ready";
