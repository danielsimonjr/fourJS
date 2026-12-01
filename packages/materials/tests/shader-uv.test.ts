import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  interleavedGradientNoise,
  vogelDiskSample,
  rotateShaderUv,
  spherizeShaderUv,
  spriteSheetShaderUv,
  equirectShaderUv,
  equirectShaderDirection,
} from "../src/index.js";

it("builds default UV and frame inputs and serializes atlas and panorama coordinates", () => {
  const b = new ShaderGraphBuilder("surface");
  const atlas = spriteSheetShaderUv(b, [4, 3]);
  const dir = equirectShaderDirection(b);
  b.output.color = b.vec4(atlas, equirectShaderUv(b, dir));
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  expect(
    b.graph().nodes.some((n) => n.kind === "attribute" && n.name === "uv"),
  ).toBe(true);
});

it("uses default and custom centers for rotation and radial distortion", () => {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.uniform("coord", "vec2"),
    strength = b.uniform("strength", "float");
  expect(b.typeOf(rotateShaderUv(b, uv, strength))).toBe("vec2");
  expect(b.typeOf(spherizeShaderUv(uv, strength, [0, 1]))).toBe("vec2");
});

it("builds dynamic noise and disk offsets for screen-space samples", () => {
  const b = new ShaderGraphBuilder("screen");
  const noise = interleavedGradientNoise(b.uniform("pixel", "vec2"));
  const offset = vogelDiskSample(
    b,
    b.uniform("sampleIndex", "float"),
    12,
    noise,
  );
  expect(b.typeOf(noise)).toBe("float");
  expect(b.typeOf(offset)).toBe("vec2");
});
