import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";

type Triple = readonly [number, number, number];
let gainGraph: ShaderGraph | undefined,
  hueGraph: ShaderGraph | undefined,
  correctionGraph: ShaderGraph | undefined;

function check(values: readonly number[]): void {
  if (!values.every(Number.isFinite))
    throw new RangeError("Color adjustments must be finite.");
}
function gainEffect(
  brightness: number,
  numerator: number,
  denominator: number,
  pivot: number,
): GraphEffect {
  if (!gainGraph) {
    const b = new ShaderGraphBuilder("screen"),
      source = b.sampler("source");
    const midpoint = b.uniform("pivot", "float");
    const rgb = source
      .swizzle("xyz")
      .add(b.uniform("brightness", "float"))
      .subtract(midpoint)
      .multiply(b.uniform("numerator", "float"))
      .divide(b.uniform("denominator", "float"))
      .add(midpoint);
    b.output.color = b.vec4(
      rgb.swizzle("x"),
      rgb.swizzle("y"),
      rgb.swizzle("z"),
      source.swizzle("w"),
    );
    gainGraph = b.graph();
  }
  return {
    kind: "graph",
    graph: gainGraph,
    uniforms: { brightness, numerator, denominator, pivot },
  };
}

/** Scales linear RGB by exposure and preserves alpha. */
export function createExposureEffect(exposure = 1): GraphEffect {
  check([exposure]);
  return gainEffect(0, exposure, 1, 0);
}

/** Adds brightness, then scales contrast about middle gray using r187's two contrast ranges. */
export function createBrightnessContrastEffect(
  brightness = 0,
  contrast = 0,
): GraphEffect {
  check([brightness, contrast]);
  return gainEffect(
    brightness,
    contrast > 0 ? 1 : 1 + contrast,
    contrast > 0 ? 1 - contrast : 1,
    0.5,
  );
}

/** Applies an RGB hue rotation followed by saturation about the channel mean. A hue unit is half a turn. */
export function createHueSaturationEffect(
  hue = 0,
  saturation = 0,
): GraphEffect {
  check([hue, saturation]);
  if (Math.abs(hue) > 1 || Math.abs(saturation) > 1)
    throw new RangeError("Hue and saturation must be in [-1, 1].");
  if (!hueGraph) {
    const b = new ShaderGraphBuilder("screen"),
      source = b.sampler("source"),
      rgb = source.swizzle("xyz");
    const weights = b.uniform("weights", "vec3");
    const rotated = b.vec3(
      rgb.dot(weights),
      rgb.dot(weights.swizzle("zxy")),
      rgb.dot(weights.swizzle("yzx")),
    );
    const gray = rotated.dot([1 / 3, 1 / 3, 1 / 3]);
    const result = rotated.add(
      gray.subtract(rotated).multiply(b.uniform("grayMix", "float")),
    );
    b.output.color = b.vec4(
      result.swizzle("x"),
      result.swizzle("y"),
      result.swizzle("z"),
      source.swizzle("w"),
    );
    hueGraph = b.graph();
  }
  const c = Math.cos(hue * Math.PI),
    s = Math.sqrt(3) * Math.sin(hue * Math.PI);
  return {
    kind: "graph",
    graph: hueGraph,
    uniforms: {
      weights: [(2 * c + 1) / 3, (-s - c + 1) / 3, (s - c + 1) / 3],
      grayMix: saturation > 0 ? 1 - 1 / (1.001 - saturation) : -saturation,
    },
  };
}

/** Adds, exponentiates and multiplies RGB per channel, matching r187 ColorCorrectionShader. */
export function createColorCorrectionEffect(
  power: Triple = [2, 2, 2],
  multiply: Triple = [1, 1, 1],
  add: Triple = [0, 0, 0],
): GraphEffect {
  check(power);
  check(multiply);
  check(add);
  if (!correctionGraph) {
    const b = new ShaderGraphBuilder("screen"),
      source = b.sampler("source");
    const rgb = source
      .swizzle("xyz")
      .add(b.uniform("offset", "vec3"))
      .pow(b.uniform("exponent", "vec3"))
      .multiply(b.uniform("gain", "vec3"));
    b.output.color = b.vec4(
      rgb.swizzle("x"),
      rgb.swizzle("y"),
      rgb.swizzle("z"),
      source.swizzle("w"),
    );
    correctionGraph = b.graph();
  }
  return {
    kind: "graph",
    graph: correctionGraph,
    uniforms: { offset: [...add], exponent: [...power], gain: [...multiply] },
  };
}
