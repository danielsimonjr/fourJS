import {
  LiveWoodMaterial,
  WoodMaterial,
  RenderTarget,
  Renderable,
} from "@fourjs/render";
import { Matrix4 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/wood-material.json" with { type: "json" };

const recorded = recordedPage(recording);

window.measureWood = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const size = 16;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const target = new RenderTarget({ width: size, height: size });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 40,
  });
  camera.position.z = 2;
  const scene = new Scene();
  scene.ambientLight.fill(1);
  scene.add(camera);
  const geom = planeGeometry({ width: 2, height: 2 });
  const samples = [];
  for (const live of [false, true])
    for (const species of ["teak", "white_oak", "pine"]) {
      const material = live
        ? new LiveWoodMaterial({ species })
        : new WoodMaterial({
            width: size,
            height: size,
            species,
            project(u, v) {
              const x = 2 * u - 1,
                y = 2 * v - 1;
              return [x, y, 0, Math.hypot(x, y, 2)];
            },
          });
      const mesh = new Renderable(geom, material);
      scene.add(mesh);
      for (const phase of live && species === "teak" ? [0, 1, 2] : [0]) {
        if (live && geom.uvs) {
          geom.uvs = undefined;
          geom.markDirty();
        }
        camera.position.set(0, 0, phase === 2 ? 24 : 2);
        if (phase === 1) {
          const matrix = new Matrix4().makeRotationY(0.71);
          matrix.elements[12] = 0.23;
          matrix.elements[14] = -0.34;
          material.setGrain({
            species,
            matrix,
            parameters: { ringThickness: 0.047 },
          });
        }
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const output = new Uint8Array(await renderer.readPixels(target));
        // r187 drew these pixels with WebGPU for both fourJS backends.
        const reference = r187("pixels");
        let sum = 0,
          max = 0,
          min = 255,
          peak = 0;
        for (let y = 0; y < size; y++)
          for (let x = 0; x < size; x++)
            for (let ch = 0; ch < 3; ch++) {
              const index = (y * size + x) * 4 + ch;
              const native = output[index],
                expected = reference[((size - 1 - y) * size + x) * 4 + ch];
              const d = Math.abs(native - expected);
              sum += d;
              max = Math.max(max, d);
              if (ch === 0) {
                min = Math.min(min, expected);
                peak = Math.max(peak, expected);
              }
            }
        samples.push({
          species: (live ? "live " : "baked ") + species + " " + phase,
          mean: sum / (size * size * 3),
          max,
          range: peak - min,
        });
      }
      scene.remove(mesh);
      material.dispose();
    }
  geom.dispose();
  target.dispose();
  renderer.dispose();
  return samples;
};
