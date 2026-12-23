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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/spot-helper-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compares wire coverage and colors on each backend against a rendered r187 helper. */
async function check(gpu) {
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer(),
    size = 64;
  await renderer.initialize({ canvas: document.createElement("canvas") });
  renderer.resize(size, size);
  const camera = new OrthographicCamera({
    left: -4,
    right: 4,
    top: 4,
    bottom: -4,
    near: 0.1,
    far: 20,
  });
  camera.position.set(0, 0, 6);
  camera.updateProjectionMatrix();
  const spot = new SpotLight({
    range: 4,
    outerConeAngle: 0.4,
    color: [1, 0, 0],
  });
  const helper = new SpotLightHelper(spot);
  const scene = new Scene().add(spot, helper);
  const target = new RenderTarget({ width: size, height: size });
  const frames = [];
  try {
    for (const pass of [0, 1]) {
      spot.position.set(0.35, -0.15, 1);
      spot.rotation.setFromAxisAngle(new Vector3(0, 1, 0), pass ? -0.65 : 0.45);
      if (pass) {
        helper.color = [0, 1, 0];
      }
      helper.update();
      resolveWorldTransforms(scene);
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const native = new Uint8Array(await renderer.readPixels(target)),
        // Whether r187 draws the helper's color, in the native row order.
        reference = recorded(`${gpu ? "webgpu" : "webgl"} wires, pass ${pass}`);
      let actual = 0,
        expected = 0,
        shared = 0,
        wrongColor = 0;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const i = 4 * (y * size + x);
          const a = native[i + pass] > 127,
            b = reference[y * size + x] > 0;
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
    target.dispose();
    renderer.dispose();
  }
}
window.spotHelperProbe = check;
document.body.dataset.spotHelper = "ready";
