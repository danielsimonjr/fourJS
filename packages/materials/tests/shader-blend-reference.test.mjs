import { expect, it } from "vitest";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { blendShaderColors, ShaderGraphBuilder } from "../src/index.js";
import {
  referenceBlendBurn,
  referenceBlendDodge,
  referenceBlendColor,
} from "../src/shader-display-reference.js";

for (const [mode, reference, base, top] of [
  ["burn", referenceBlendBurn, [1, 0.3, 0.8], [0, 0, 0.5]],
  ["dodge", referenceBlendDodge, [0, 0.3, 0.1], [1, 1, 0.5]],
  ["source-over", referenceBlendColor, [1, 0, 0, 0], [0, 1, 0, 0]],
  ["source-over", referenceBlendColor, [1, 0, 0, 0], [0, 1, 0, 1e-12]],
]) {
  it(`matches ${mode} at blend boundaries with top ${JSON.stringify(top)}`, () => {
    const b = new ShaderGraphBuilder("screen");
    const value = blendShaderColors(b, mode, base, top);
    b.output.color = base.length === 4 ? value : b.vec4(value, 1);
    expect(evaluateScreenGraph(b.graph(), {}).slice(0, base.length)).toEqual(
      reference(base, top),
    );
  });
}
