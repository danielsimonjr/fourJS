import { expect, it } from "vitest";
import { ShaderGraphBuilder, analyzeShaderGraph } from "@fourjs/materials";
import { PerspectiveCamera } from "@fourjs/scene";
import { createDepthLimitedBlurPass } from "../src/depth-limited-blur.js";
import { validateEffectRenderPass } from "../src/effect-pass.js";
import { RenderTarget } from "../src/render-target.js";
import { Texture } from "../src/texture.js";
it("makes scalar screen coverage a reachable shader output", () => {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(1, 1, 1, 1);
  b.output.coverage = b.uniform("mask", "float");
  expect(
    analyzeShaderGraph(b.graph()).reflection.uniforms.map((u) => u.name),
  ).toContain("mask");
  const g = b.graph();
  expect(
    analyzeShaderGraph({ ...g, domain: "surface" }).reflection.uniforms,
  ).toEqual(analyzeShaderGraph(g).reflection.uniforms);
  for (const override of [
    { coverage: g.color },
    { coverage: 2.5 },
    { coverage: -1 },
  ])
    expect(() => analyzeShaderGraph({ ...g, ...override })).toThrow();
  b.output.coverage = null;
  expect(b.graph().coverage).toBeUndefined();
});
it("validates custom offsets and weights and reloads view-dependent uniforms", () => {
  const source = new RenderTarget({ width: 4, height: 2, depthTexture: true }),
    plain = new RenderTarget({ width: 1, height: 1 }),
    camera = new PerspectiveCamera();
  const o = { source, camera, weights: [1], offsets: [], depthCutoff: 1 };
  try {
    for (const config of [
      o,
      { ...o, weights: [1, 0.2], offsets: [[2, -1] as const] },
    ]) {
      const pass = createDepthLimitedBlurPass(config);
      validateEffectRenderPass(pass);
      if (pass.effect.kind !== "graph") throw new Error();
      const u = pass.effect.uniforms!;
      expect(u.reversed).toBe(0);
      source.reversedDepthBuffer = true;
      expect(u.reversed).toBe(1);
      source.reversedDepthBuffer = false;
      if (config.offsets.length) {
        expect(u.texel).toEqual([0.25, 0.5]);
        expect(u.projection).toHaveLength(4);
      }
      const again = createDepthLimitedBlurPass(config).effect;
      if (again.kind !== "graph") throw new Error();
      expect(again.graph).toBe(pass.effect.graph);
    }
    for (const x of [
      { source: plain },
      { target: source },
      { weights: [] },
      { weights: [0] },
      { weights: [NaN] },
      { weights: [1, -1], offsets: [[1, 0] as const] },
      { weights: [1, 1], offsets: [[0, Infinity] as const] },
      { depthCutoff: NaN },
      { depthCutoff: -1 },
    ])
      expect(() => createDepthLimitedBlurPass({ ...o, ...x })).toThrow(
        RangeError,
      );
  } finally {
    source.dispose();
    plain.dispose();
  }
});
it("samples an explicit red-channel depth texture instead of the attachment", () => {
  const source = new RenderTarget({ width: 4, height: 2, depthTexture: true }),
    copy = new RenderTarget({
      width: 4,
      height: 2,
      format: "rgba16float",
      depth: false,
    }),
    camera = new PerspectiveCamera();
  try {
    const pass = createDepthLimitedBlurPass({
      source,
      camera,
      weights: [1, 0.5, 0.25],
      offsets: [
        [1, 0],
        [2, 0],
      ],
      depthCutoff: 1,
      depthTexture: copy.colorTexture,
    });
    validateEffectRenderPass(pass);
    if (pass.effect.kind !== "graph") throw new Error();
    expect(pass.effect.sourceDepth).toBeUndefined();
    expect(pass.effect.textures?.sourceDepth).toBe(copy.colorTexture);
    for (const depthTexture of [
      new Texture({ width: 1, height: 1, dimension: "cube" }),
      new Texture({ width: 1, height: 1, dimension: "3d", depth: 1 }),
    ]) {
      const rejected = createDepthLimitedBlurPass({
        source,
        camera,
        weights: [1],
        offsets: [],
        depthCutoff: 1,
        depthTexture,
      });
      expect(() => validateEffectRenderPass(rejected)).toThrow(RangeError);
    }
  } finally {
    source.dispose();
    copy.dispose();
  }
});
