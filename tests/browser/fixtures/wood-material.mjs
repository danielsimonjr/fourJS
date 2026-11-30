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
import * as T from "three/webgpu";
import { WoodNodeMaterial } from "three/addons/materials/WoodNodeMaterial.js";

window.measureWood = async (gpu) => {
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
  const three = new T.WebGPURenderer({ antialias: false });
  await three.init();
  const rt = new T.RenderTarget(size, size, { type: T.UnsignedByteType });
  three.setRenderTarget(rt);
  three.outputColorSpace = T.LinearSRGBColorSpace;
  const world = new T.Scene(),
    eye = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
  eye.position.z = 2;
  world.add(new T.AmbientLight(0xffffff, Math.PI));
  const refGeom = new T.PlaneGeometry(2, 2);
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
      const refMaterial = WoodNodeMaterial.fromPreset(species, "raw");
      const object = new T.Mesh(refGeom, refMaterial);
      world.add(object);
      for (const phase of live && species === "teak" ? [0, 1, 2] : [0]) {
        if (live && geom.uvs) {
          geom.uvs = undefined;
          geom.markDirty();
        }
        eye.position.z = phase === 2 ? 24 : 2;
        camera.position.set(0, 0, eye.position.z);
        if (phase === 1) {
          const matrix = new Matrix4().makeRotationY(0.71);
          matrix.elements[12] = 0.23;
          matrix.elements[14] = -0.34;
          material.setGrain({
            species,
            matrix,
            parameters: { ringThickness: 0.047 },
          });
          refMaterial.transformationMatrix.fromArray(matrix.elements);
          refMaterial.ringThickness = 0.047;
        }
        resolveWorldTransforms(scene);
        renderer.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const output = new Uint8Array(await renderer.readPixels(target));
        three.render(world, eye);
        const reference = await three.readRenderTargetPixelsAsync(
          rt,
          0,
          0,
          size,
          size,
        );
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
      world.remove(object);
      material.dispose();
      refMaterial.dispose();
    }
  refGeom.dispose();
  rt.dispose();
  three.dispose();
  geom.dispose();
  target.dispose();
  renderer.dispose();
  return samples;
};
