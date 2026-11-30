import { expect, it } from "vitest";
import {
  COPY_EFFECT,
  RenderTarget,
  createBlendEffect,
  createCopyEffect,
  createTextureOverlayEffect,
  createDepthVisualizationEffect,
  validateEffectRenderPass,
} from "../src/index.js";

it("validates copy, blend and depth configurations and reuses graphs across uniform changes", () => {
  const source = new RenderTarget({ width: 2, height: 2 }),
    target = new RenderTarget({ width: 2, height: 2 });
  try {
    expect(createCopyEffect()).toBe(COPY_EFFECT);
    const scaled = createCopyEffect(0.5),
      blend = createBlendEffect(target.colorTexture),
      depth = createDepthVisualizationEffect();
    expect(scaled.kind).toBe("graph");
    expect(blend.uniforms).toEqual({ progress: 0.5, opacity: 1 });
    expect(depth.uniforms).toEqual({ reversed: 0, opacity: 1 });
    for (const effect of [
      scaled,
      createTextureOverlayEffect(target.colorTexture),
      createTextureOverlayEffect(target.colorTexture, 0.25),
      createCopyEffect(0),
      blend,
      depth,
      createDepthVisualizationEffect({
        encoding: "rgba",
        reversedDepth: true,
        opacity: 0.2,
      }),
    ])
      expect(() =>
        validateEffectRenderPass({
          kind: "effect",
          source: source.colorTexture,
          effect,
        }),
      ).not.toThrow();
    expect(createBlendEffect(target.colorTexture, 2, -1).graph).toBe(
      blend.graph,
    );
    expect(createDepthVisualizationEffect({ reversedDepth: true }).graph).toBe(
      depth.graph,
    );
    expect(() =>
      createTextureOverlayEffect(target.colorTexture, Infinity),
    ).toThrow(RangeError);
    expect(() => createCopyEffect(NaN)).toThrow(RangeError);
    expect(() => createBlendEffect(target.colorTexture, Infinity)).toThrow(
      RangeError,
    );
    expect(() => createBlendEffect(target.colorTexture, 1, NaN)).toThrow(
      RangeError,
    );
    expect(() => createDepthVisualizationEffect({ opacity: Infinity })).toThrow(
      RangeError,
    );
    expect(() =>
      createDepthVisualizationEffect({ encoding: "unknown" as "red" }),
    ).toThrow(RangeError);
  } finally {
    source.dispose();
    target.dispose();
  }
});
