import * as T from "three/webgpu";
import { CarGenerator } from "three/addons/generators/city/CarGenerator.js";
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

/** Compares painted, glazed and emitting surfaces with the original instanced r187 node material. */
async function probe(gpu: boolean) {
  registerStandardPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const size = 120,
    out = new RenderTarget({ width: size, height: size }),
    rt = new T.RenderTarget(size, size);
  rt.texture.colorSpace = T.NoColorSpace;
  const rows = [];
  try {
    for (const kind of ["sedan", "suv", "taxi"] as const) {
      const paint = kind === "taxi" ? 0xf5c518 : 0xc12b36;
      const body = createCityCarSurface(kind),
        mesh = new Mesh(body.geometry, body.material(paint));
      const scene = new Scene().add(mesh),
        generator = new CarGenerator();
      const cars =
        kind === "sedan"
          ? [
              {
                matrix: new T.Matrix4().makeTranslation(100, 0, 0),
                color: 0xffffff,
              },
            ]
          : [];
      cars.push({ matrix: new T.Matrix4(), color: paint });
      const ambient = new T.AmbientLight(0xffffff, Math.PI),
        rs = new T.Scene().add(generator.build(cars), ambient);
      const lamp = new DirectionalLight({ intensity: 0 }),
        refLamp = new T.DirectionalLight(0xffffff, 0);
      refLamp.position.set(0, 0, 5);
      scene.add(lamp);
      rs.add(refLamp);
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
          refLamp.intensity = lamp.intensity * Math.PI;
          ambient.intensity = ambientLevel * Math.PI;
          const extent = lit ? 2.6 : 1.25;
          const cam = new OrthographicCamera({
            left: -extent,
            right: extent,
            top: extent,
            bottom: -extent,
            near: 0.01,
            far: 50,
          });
          const rc = new T.OrthographicCamera(
            -extent,
            extent,
            extent,
            -extent,
            0.01,
            50,
          );
          cam.position.set(x, lit ? 3 : 0.83, z);
          cam.lookAt(new Vector3(0, 0.83, 0));
          rc.position.set(x, lit ? 3 : 0.83, z);
          rc.lookAt(0, 0.83, 0);
          resolveWorldTransforms(cam);
          resolveWorldTransforms(scene);
          native.render(
            scene,
            [{ ...createFullscreenViewport(cam), clearColor: [0, 0, 0, 0] }],
            undefined,
            out,
          );
          ref.setClearColor(0, 0);
          ref.setRenderTarget(rt);
          ref.render(rs, rc);
          const a = new Uint8Array(await native.readPixels(out)),
            b = await ref.readRenderTargetPixelsAsync(rt, 0, 0, size, size);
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
        generator.dispose();
      }
    }
  } finally {
    out.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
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
