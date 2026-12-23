import { ColorGradingInspector } from "fourJS/diagnostics";
import { RenderTarget } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerEffectPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-import-grade.json" with { type: "json" };

const recorded = recordedPage(recording);

const editor = new ColorGradingInspector(document.body, [], 2);
window.runCubeImport = async (gpu) => {
  const stage = editor.stages[0],
    weight = stage.params.weight;
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const table = editor.exportLut().rgb;
  let cornerError = 0;
  for (let i = 0; i < 8; i++) {
    const expected = r187("corner");
    for (let c = 0; c < 3; c++)
      cornerError = Math.max(
        cornerError,
        Math.abs(expected[c] - table[3 * i + c]),
      );
  }
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const tex = new RenderTarget({ width: 1, height: 1, depth: false }),
    out = new RenderTarget({ width: 1, height: 1, depth: false });
  const scene = new Scene(),
    view = createFullscreenViewport(new OrthographicCamera());
  let pixelError = 0;
  try {
    for (const v of [
      [13, 37, 199, 200],
      [157, 42, 203, 173],
      [247, 170, 25, 29],
      [111, 177, 233, 105],
      [0, 51, 255, 46],
      [128, 128, 128, 255],
    ]) {
      const normalized = v.map((c) => c / 255);
      native.render(
        scene,
        [{ ...view, clearColor: normalized }],
        undefined,
        tex,
      );
      native.renderEffect({
        kind: "effect",
        source: tex.colorTexture,
        target: out,
        effect: editor.effect,
      });
      const pixel = new Uint8Array(await native.readPixels(out));
      const expected = r187("pixel");
      for (let c = 0; c < 4; c++)
        pixelError = Math.max(pixelError, Math.abs(pixel[c] - expected[c]));
    }
    return { weight, cornerError, pixelError };
  } finally {
    tex.dispose();
    out.dispose();
    native.dispose();
    editor.dispose();
  }
};
document.body.dataset.cubeImport = "ready";
