import { RenderTarget, Texture, createBokehDepthPass } from "@fourjs/render";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { registerEffectPipeline } from "@fourjs/render-webgl";
import { createAddonSceneInputs } from "./addon-scene-inputs-page.mjs";
import { GATES, SIZE } from "./addon-scene-inputs-expected.mjs";
import { rows, pattern } from "./addon-scene-helpers-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/addon-scene-helpers-page.json" with { type: "json" };

const recorded = recordedPage(recording);

// Compose the auxiliary debug and filter outputs from public screen nodes.
function graph({ name, near, far, stride, intensity }) {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.attribute("uv");
  const tap = (x, y) =>
    b.sampler(
      "pattern",
      uv.add(b.constant([(x * stride) / SIZE, (y * stride) / SIZE])),
    );
  const center = tap(0, 0);
  const gray = (v) => b.vec4(v, v, v, 1);
  if (name.endsWith("DepthShader")) {
    const depth = center.swizzle("x");
    const denominator = b.constant(far).subtract(depth.multiply(far - near));
    b.output.color = gray(
      b.constant(1).subtract(depth.multiply(near).divide(denominator)),
    );
  } else if (name === "GTAOBlendShader") {
    const rgb = b
      .constant([1, 1, 1])
      .mix(center.swizzle("xyz"), b.constant(intensity));
    b.output.color = b.vec4(rgb, center.swizzle("w"));
  } else if (name === "SSAOBlurShader") {
    let total = b.constant(0);
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) total = total.add(tap(i, j).swizzle("x"));
    b.output.color = gray(total.divide(25));
  } else {
    const taps = [center, tap(0, -1), tap(0, 1), tap(-1, 0), tap(1, 0)];
    let alpha = b.constant(0),
      rgb = b.constant([0, 0, 0]);
    for (const t of taps) {
      alpha = alpha.add(t.swizzle("w"));
      rgb = rgb.add(t.swizzle("xyz").multiply(t.swizzle("w")));
    }
    b.output.color = b.vec4(rgb.divide(alpha), alpha.divide(5));
  }
  return b.graph();
}
async function probe(gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerEffectPipeline();
  const session = await createAddonSceneInputs(gpu);
  const { native } = session;
  const target = new RenderTarget({ width: SIZE, height: SIZE, depth: false });
  const texture = new Texture({
    width: SIZE,
    height: SIZE,
    role: "data",
    filter: "nearest",
    data: pattern(),
  });
  const results = [];
  try {
    for (const row of rows) {
      const { name, near, far } = row;
      if (name === "BokehDepthShader") {
        native.renderer.renderEffect(
          createBokehDepthPass(native.color, native.camera, near, far, target),
        );
      } else {
        native.renderer.renderEffect({
          kind: "effect",
          source: native.color.colorTexture,
          target,
          effect: {
            kind: "graph",
            graph: graph(row),
            textures: { pattern: texture },
          },
        });
      }
      const actual = new Uint8Array(await native.renderer.readPixels(target));
      const reference = r187(name);
      results.push(
        GATES.map(({ bx, by }, index) => {
          const i = 4 * (by * SIZE + bx);
          return [Array.from(actual.slice(i, i + 4)), reference[index]];
        }),
      );
    }
    return results;
  } finally {
    for (const item of [target, texture]) item.dispose();
    await session.dispose();
  }
}
window.helperProbe = probe;
document.body.dataset.helpers = "ready";
