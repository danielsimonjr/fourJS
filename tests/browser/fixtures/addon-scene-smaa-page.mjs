import { RenderTarget, SmaaPass } from "@fourjs/render";
import { registerEffectPipeline } from "@fourjs/render-webgl";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import { SIZE } from "./addon-scene-inputs-expected.mjs";
import { lookup, edges, horizontal } from "./addon-scene-smaa-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-scene-smaa-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/**
 * Compares the fourJS SMAA passes with recorded values of the three r187
 * `SMAAShader.js` materials on the shared scene inputs.
 */
async function probe({ gpu, images }) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  const area = await lookup(images.area, 160, 560);
  const search = await lookup(images.search, 66, 33);
  const session = await createAddonSceneInputs(gpu);
  const { native } = session;
  const make = (format = "rgba16float") =>
    new RenderTarget({ width: SIZE, height: SIZE, format, depth: false });
  const edge = make(),
    weights = make(),
    target = make("rgba8");
  const pass = new SmaaPass();
  const stride = SIZE * 4;
  const color = r187("harness colour");
  const results = [];
  try {
    const nativeColor = new Uint8Array(
      await native.renderer.readPixels(native.color),
    );
    for (const threshold of [0.1, 0.98]) {
      for (const p of pass.createPasses({
        source: native.color,
        edges: edge,
        weights,
        target,
        threshold,
      }))
        native.renderer.renderEffect(p);
      const actualEdges = new Float32Array(
        await native.renderer.readPixels(edge),
      );
      const actualWeights = new Float32Array(
        await native.renderer.readPixels(weights),
      );
      const actualColor = new Uint8Array(
        await native.renderer.readPixels(target),
      );
      const referenceEdges = r187(`SMAAEdgesShader ${threshold}`);
      const referenceWeights = r187(`SMAAWeightsShader ${threshold}`);
      const referenceColor = r187(`SMAABlendShader ${threshold}`);
      const expected = edges(color, threshold),
        nativeExpected = edges(nativeColor, threshold);
      let nonzero = 0,
        edgeError = 0,
        weightError = 0,
        blendError = 0;
      const samples = [];
      for (let i = 0; i < color.length; i++) {
        if (expected[i]) nonzero++;
        edgeError = Math.max(
          edgeError,
          Math.abs(expected[i] - referenceEdges[i]),
          Math.abs(nativeExpected[i] - 255 * actualEdges[i]),
          Math.abs(referenceEdges[i] - 255 * actualEdges[i]),
        );
        weightError = Math.max(
          weightError,
          Math.abs(referenceWeights[i] - 255 * actualWeights[i]),
        );
        blendError = Math.max(
          blendError,
          Math.abs(referenceColor[i] - actualColor[i]),
        );
        if (i % 4 === 1 && expected[i]) {
          const x = ((i - 1) / 4) % SIZE,
            y = Math.floor(i / stride);
          samples.push({
            x,
            y,
            oracle: horizontal(expected, area, search, x, y),
            native: Array.from(
              actualWeights.slice(i - 1, i + 1),
              (v) => 255 * v,
            ),
            reference: Array.from(referenceWeights.slice(i - 1, i + 1)),
          });
        }
      }
      results.push({
        threshold,
        nonzero,
        edgeError,
        weightError,
        blendError,
        samples,
      });
    }
    return results;
  } finally {
    for (const item of [edge, weights, target, pass]) item.dispose();
    await session.dispose();
  }
}
window.smaaScene = probe;
document.body.dataset.smaaScene = "ready";
