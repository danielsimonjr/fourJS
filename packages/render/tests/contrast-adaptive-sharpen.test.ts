import { analyzeShaderGraph } from "@fourjs/materials";
import { expect, it } from "vitest";
import { createContrastAdaptiveSharpenEffect } from "../src/index.js";

it("caches one adaptive five-tap graph for all attenuation and denoise settings", () => {
  const effect = createContrastAdaptiveSharpenEffect(),
    soft = createContrastAdaptiveSharpenEffect(2, true);
  expect(effect.graph).toBe(soft.graph);
  expect(effect.uniforms).toEqual({ gain: 2 ** -0.2, noiseAttenuation: 0 });
  expect(soft.uniforms).toEqual({ gain: 0.25, noiseAttenuation: 0.5 });
  expect(
    effect.graph.nodes.filter((n) => n.kind === "textureSize"),
  ).toHaveLength(1);
  const { colorReachable } = analyzeShaderGraph(effect.graph);
  expect(
    effect.graph.nodes.filter(
      (n, i) => n.kind === "texture" && colorReachable[i],
    ),
  ).toHaveLength(5);
  for (const bad of [-0.1, 2.1, NaN, Infinity])
    expect(() => createContrastAdaptiveSharpenEffect(bad)).toThrow(RangeError);
});
