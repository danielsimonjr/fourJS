import * as T from "three/webgpu";
import { SpotLightHelper } from "fourJS";
import { Vector3 } from "@fourjs/math";
import { RenderTarget } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  SpotLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";

/** Compares wire coverage and colors on each backend against a rendered r187 helper. */
async function check(gpu) {
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    size = 64;
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(size, size);
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  ref.setSize(size, size);
  const camera = new OrthographicCamera({
      left: -4,
      right: 4,
      top: 4,
      bottom: -4,
      near: 0.1,
      far: 20,
    }),
    rc = new T.OrthographicCamera(-4, 4, 4, -4, 0.1, 20);
  camera.position.set(0, 0, 6);
  camera.updateProjectionMatrix();
  rc.position.z = 6;
  const spot = new SpotLight({
      range: 4,
      outerConeAngle: 0.4,
      color: [1, 0, 0],
    }),
    source = new T.SpotLight(0xff0000, 1, 4, 0.4);
  const helper = new SpotLightHelper(spot),
    rh = new T.SpotLightHelper(source);
  const scene = new Scene().add(spot, helper),
    rs = new T.Scene().add(source, source.target, rh);
  const target = new RenderTarget({ width: size, height: size }),
    rt = new T.RenderTarget(size, size);
  rt.texture.colorSpace = T.NoColorSpace;
  const frames = [];
  try {
    for (const pass of [0, 1]) {
      spot.position.set(0.35, -0.15, 1);
      spot.rotation.setFromAxisAngle(new Vector3(0, 1, 0), pass ? -0.65 : 0.45);
      const d = spot.getWorldDirection(new Vector3());
      source.position.set(0.35, -0.15, 1);
      source.target.position.set(0.35 + d.x, -0.15 + d.y, 1 + d.z);
      if (pass) {
        helper.color = [0, 1, 0];
        rh.color = 0x00ff00;
      }
      helper.update();
      rh.update();
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      ref.setRenderTarget(rt);
      ref.setClearColor(0, 1);
      ref.render(rs, rc);
      const native = new Uint8Array(await renderer.readPixels(target)),
        reference = await ref.readRenderTargetPixelsAsync(rt, 0, 0, size, size);
      let actual = 0,
        expected = 0,
        shared = 0,
        wrongColor = 0;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const i = 4 * (y * size + x),
            j = 4 * ((gpu ? size - 1 - y : y) * size + x);
          const a = native[i + pass] > 127,
            b = reference[j + pass] > 127;
          actual += Number(a);
          expected += Number(b);
          shared += Number(a && b);
          wrongColor += Number(native[i + 1 - pass] > 127);
        }
      frames.push({
        actual,
        expected,
        overlap: (2 * shared) / (actual + expected),
        wrongColor,
      });
    }
    return frames;
  } finally {
    helper.dispose();
    rh.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    ref.dispose();
  }
}
window.spotHelperProbe = check;
document.body.dataset.spotHelper = "ready";
