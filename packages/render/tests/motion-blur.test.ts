import { expect, it } from "vitest";
import {
  createMotionBlurPass,
  RenderTarget,
  validateEffectRenderPass,
} from "../src/index.js";

it("exposes the sampled velocity attachment and reuses kernels by sample count", () => {
  const source = new RenderTarget({ width: 8, height: 8 });
  const velocities = new RenderTarget({
    width: 8,
    height: 8,
    format: "rgba16float",
  });
  const options = { source, velocity: velocities.colorTexture };
  for (const samples of [2, 16, 64]) {
    const pass = createMotionBlurPass({ ...options, samples });
    validateEffectRenderPass(pass);
    const another = createMotionBlurPass({
      ...options,
      samples,
      strength: 0.5,
    });
    if (pass.effect.kind !== "graph" || another.effect.kind !== "graph")
      throw Error("Expected a graph");
    expect(pass.effect.graph).toBe(another.effect.graph);
    expect(pass.effect.textures?.velocity).toBe(velocities.colorTexture);
    expect(another.effect.uniforms?.strength).toBe(0.5);
  }
  validateEffectRenderPass(createMotionBlurPass(options));
  for (const settings of [{ samples: 1 }, { strength: 0 }])
    expect(createMotionBlurPass({ ...options, ...settings }).effect.kind).toBe(
      "copy",
    );
  for (const settings of [
    { samples: 1.5 },
    { samples: 65 },
    { samples: 0 },
    { strength: -1 },
    { strength: NaN },
  ])
    expect(() => createMotionBlurPass({ ...options, ...settings })).toThrow(
      RangeError,
    );
  source.dispose();
  velocities.dispose();
});
