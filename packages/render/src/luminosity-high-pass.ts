import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";
let smooth: ShaderGraph | undefined, hard: ShaderGraph | undefined;
function highPass(smoothWidth: boolean): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    source = b.sampler("source"),
    threshold = b.uniform("threshold", "float");
  const luminosity = source.swizzle("xyz").dot([0.2126, 0.7152, 0.0722]);
  const weight = smoothWidth
    ? luminosity.smoothstep(
        threshold,
        threshold.add(b.uniform("width", "float")),
      )
    : threshold.step(luminosity);
  b.output.color = b.uniform("fallback", "vec4").mix(source, weight);
  return b.graph();
}
/** Blends fallback RGBA into source RGBA across a linear Rec. 709 luminance threshold. A zero width gives a hard cutoff. */
export function createLuminosityHighPassEffect(
  threshold = 1,
  width = 1,
  fallback: readonly [number, number, number, number] = [0, 0, 0, 0],
): GraphEffect {
  if (
    !Number.isFinite(threshold) ||
    !Number.isFinite(width) ||
    width < 0 ||
    !fallback.every(Number.isFinite)
  )
    throw new RangeError(
      "High-pass threshold and fallback must be finite and width must be finite and nonnegative.",
    );
  if (width === 0)
    return {
      kind: "graph",
      graph: (hard ??= highPass(false)),
      uniforms: { threshold, fallback: [...fallback] },
    };
  return {
    kind: "graph",
    graph: (smooth ??= highPass(true)),
    uniforms: { threshold, width, fallback: [...fallback] },
  };
}
