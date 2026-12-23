import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, shaderChecker } from "@fourjs/materials";
import { Renderable, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-checker-page.json" with { type: "json" };
const recorded = recordedPage(recording);

/** Returns bottom-up readbacks. Red uses the default UV, green a signed transform, blue an exact cell-edge probe. */
window.checkerProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const size = 8,
    target = new RenderTarget({ width: size, height: size });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 4,
    });
  camera.position.z = 2;
  const b = new NodeMaterialBuilder(),
    coord = b.uniform("coord", "vec2");
  b.output.color = b.vec4(
    shaderChecker(b),
    shaderChecker(b, b.uv().multiply([3, -2]).add([-1.25, 0.25])),
    shaderChecker(b, coord),
    1,
  );
  const mat = b.build({ uniforms: { coord: [0, 0] } }),
    geom = planeGeometry({ width: 2, height: 2 });
  scene.add(new Renderable(geom, mat), camera);
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    native.resize(size, size);
    resolveWorldTransforms(scene);
    for (const xy of [
      [0, 0],
      [0.5, 0],
      [-0.5, 0],
      [-0.5001, 0],
      [-0.4999, 0],
      [1, -1],
      [-1, 0.5],
    ]) {
      mat.setUniform("coord", xy);
      native.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      const current = new Uint8Array(await native.readPixels(target));
      // Bottom row first.
      const other = r187("frame");
      const parity = (u, v) =>
        ((Math.floor(u * 2) + Math.floor(v * 2)) & 1) * 255;
      let nativeErrors = 0,
        referenceErrors = 0;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = (x + 0.5) / size,
            v = (y + 0.5) / size;
          const expected = [
            parity(u, v),
            parity(3 * u - 1.25, -2 * v + 0.25),
            parity(...xy),
            255,
          ];
          for (let c = 0; c < 4; c++) {
            const offset = (y * size + x) * 4 + c;
            if (current[offset] !== expected[c]) nativeErrors++;
            if (current[offset] !== other[offset]) referenceErrors++;
          }
        }
      rows.push({ xy, nativeErrors, referenceErrors });
    }
  } finally {
    native.dispose();
    target.dispose();
    geom.dispose();
    mat.dispose();
  }
  return rows;
};
document.body.dataset.shaderChecker = "ready";
