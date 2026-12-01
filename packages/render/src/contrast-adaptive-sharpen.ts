import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";

let graph: ShaderGraph | undefined;

function sharpenGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    size = b.textureSize("source");
  const pixel = b.uv().multiply(size).floor();
  const last = size.subtract(1);
  // Sample base-level texel centers, including when input and output dimensions differ.
  const tap = (x: number, y: number) =>
    b
      .sampler(
        "source",
        pixel.add([x, y]).clamp([0, 0], last).add(0.5).divide(size),
      )
      .level(0);
  const sample = tap(0, 0),
    center = sample.swizzle("xyz");
  const top = tap(0, -1).swizzle("xyz"),
    left = tap(-1, 0).swizzle("xyz"),
    right = tap(1, 0).swizzle("xyz"),
    bottom = tap(0, 1).swizzle("xyz");
  const minRing = top.min(left).min(right.min(bottom));
  const maxRing = top.max(left).max(right.max(bottom));
  // RCAS limits the negative sharpening lobe by the RGB headroom at both ends.
  const one = b.expression(1);
  const lower = minRing.min(center).divide(maxRing.multiply(4).max(1e-12));
  const upper = one
    .subtract(maxRing.max(center))
    .divide(one.subtract(minRing).multiply(4).max(1e-12));
  const limit = lower.min(upper);
  const lobe = limit
    .swizzle("x")
    .min(limit.swizzle("y"))
    .min(limit.swizzle("z"))
    .clamp(0, 3 / 16)
    .negate()
    .multiply(b.uniform("gain", "float"));
  const luma = (rgb: typeof center) => rgb.dot([0.5, 1, 0.5]);
  const [topLuma, leftLuma, centerLuma, rightLuma, bottomLuma] = [
    top,
    left,
    center,
    right,
    bottom,
  ].map(luma);
  const contrast = topLuma
    .max(leftLuma)
    .max(centerLuma)
    .max(rightLuma.max(bottomLuma))
    .subtract(
      topLuma.min(leftLuma).min(centerLuma).min(rightLuma.min(bottomLuma)),
    );
  const noise = topLuma
    .add(leftLuma)
    .add(rightLuma)
    .add(bottomLuma)
    .multiply(0.25)
    .subtract(centerLuma)
    .abs()
    .divide(contrast.max(1 / 65536))
    .saturate();
  const weight = lobe.multiply(
    one.subtract(noise.multiply(b.uniform("noiseAttenuation", "float"))),
  );
  const rgb = top
    .add(left)
    .add(right)
    .add(bottom)
    .multiply(weight)
    .add(center)
    .divide(weight.multiply(4).add(1));
  b.output.color = b.vec4(rgb, sample.swizzle("w"));
  return b.graph();
}

/** Sharpens RGB using the contrast-adaptive five-texel RCAS filter and retains center alpha.
 * Sharpness is attenuation in stops from 0 (strongest) to 2. Denoising reduces sharpening in noisy neighborhoods.
 */
export function createContrastAdaptiveSharpenEffect(
  sharpness = 0.2,
  denoise = false,
): GraphEffect {
  if (!Number.isFinite(sharpness) || sharpness < 0 || sharpness > 2)
    throw new RangeError(
      "Sharpening attenuation must be between zero and two stops.",
    );
  return {
    kind: "graph",
    graph: (graph ??= sharpenGraph()),
    uniforms: { gain: 2 ** -sharpness, noiseAttenuation: denoise ? 0.5 : 0 },
  };
}
