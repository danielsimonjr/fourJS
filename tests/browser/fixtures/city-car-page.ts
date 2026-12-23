import { createCityCarSurface } from "fourJS";
import { Vector3 } from "@fourjs/math";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  DirectionalLight,
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/city-car-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compares painted, glazed and emitting surfaces with the original instanced r187 node material. */
async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerStandardPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const size = 120,
    out = new RenderTarget({ width: size, height: size });
  const rows = [];
  try {
    for (const kind of ["sedan", "suv", "taxi"] as const) {
      const paint = kind === "taxi" ? 0xf5c518 : 0xc12b36;
      const body = createCityCarSurface(kind),
        mesh = new Mesh(body.geometry, body.material(paint));
      const scene = new Scene().add(mesh);
      const lamp = new DirectionalLight({ intensity: 0 });
      scene.add(lamp);
      try {
        for (const [x, z, lit, direct] of [
          [5, 7, true, false],
          [5, 7, true, true],
          [0, -7, false, false],
          [0, 7, false, false],
        ] as const) {
          const ambientLevel = direct ? 0.15 : lit ? 1 : 0;
          scene.ambientLight.fill(ambientLevel);
          lamp.intensity = direct ? 0.7 : 0;
          const extent = lit ? 2.6 : 1.25;
          const cam = new OrthographicCamera({
            left: -extent,
            right: extent,
            top: extent,
            bottom: -extent,
            near: 0.01,
            far: 50,
          });
          cam.position.set(x, lit ? 3 : 0.83, z);
          cam.lookAt(new Vector3(0, 0.83, 0));
          resolveWorldTransforms(cam);
          resolveWorldTransforms(scene);
          native.render(
            scene,
            [{ ...createFullscreenViewport(cam), clearColor: [0, 0, 0, 0] }],
            undefined,
            out,
          );
          const a = new Uint8Array(await native.readPixels(out)),
            b: Uint8Array = r187("pixels");
          let pixels = 0,
            shape = 0,
            error = 0,
            bright = 0,
            expectedBright = 0,
            overlap = 0;
          const light = (v: ArrayLike<number>, i: number) =>
            z > 0 ? v[i + 2] > 120 : v[i] > 120 && v[i + 1] < 20;
          for (let i = 0; i < a.length; i += 4) {
            // Three's WebGPU readback uses a top-left origin; native readPixels is bottom-left.
            const j = gpu
              ? (size - 1 - Math.floor(i / (size * 4))) * size * 4 +
                (i % (size * 4))
              : i;
            if (Boolean(a[i + 3]) !== Boolean(b[j + 3])) shape++;
            if (a[i + 3] && b[j + 3]) {
              pixels++;
              for (let k = 0; k < 3; k++)
                error += Math.abs(a[i + k] - b[j + k]);
              if (light(a, i)) bright++;
              if (light(b, j)) expectedBright++;
              if (light(a, i) && light(b, j)) overlap++;
            }
          }
          rows.push({
            kind,
            lit,
            direct,
            z,
            pixels,
            shape,
            error: error / (3 * pixels),
            bright,
            expectedBright,
            overlap,
          });
        }
      } finally {
        mesh.dispose();
        body.dispose();
      }
    }
  } finally {
    out.dispose();
    native.dispose();
  }
  return rows;
}
declare global {
  interface Window {
    cityCarProbe: typeof probe;
  }
}
window.cityCarProbe = probe;
document.body.dataset["cityCar"] = "ready";
