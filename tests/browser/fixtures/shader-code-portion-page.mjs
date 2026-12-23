import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-code-portion-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * Draws each graph. The recorded r187 material called the same helper and entry
 * source, and `emitted` says that its shader contained that helper.
 */
window.shaderCodePortionProbe = async (gpu, cases) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const input = new RenderTarget({ width: 4, height: 1 }),
    target = new RenderTarget({ width: 4, height: 1 });
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    native.render(
      new Scene(),
      [createFullscreenViewport(new OrthographicCamera())],
      undefined,
      input,
    );
    const frames = [];
    for (const [index, { graph, limits }] of cases.entries()) {
      const r187 = recorded.inOrder(
        `${limits ? "loops" : "helper"} ${index} ${gpu ? "webgpu" : "webgl"}`,
      );
      for (const value of limits ?? [0]) {
        native.renderEffect({
          kind: "effect",
          source: input.colorTexture,
          target,
          effect: {
            kind: "graph",
            graph,
            uniforms: limits ? { limit: value } : undefined,
          },
        });
        const actual = Array.from(
          new Uint8Array(await native.readPixels(target)),
        );
        const expected = r187("expected");
        const emitted = r187("emitted");
        frames.push({ actual, expected, emitted });
      }
    }
    return frames;
  } finally {
    for (const resource of [input, target, native]) resource.dispose();
  }
};
document.body.dataset.shaderCodePortion = "ready";
