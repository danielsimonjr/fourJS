import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import { createBlendEffect } from "./composite-effects.js";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

/** Inputs to a crossfade between two rendered scenes. */
export interface SceneTransitionOptions {
  readonly from: RenderTarget;
  readonly to: RenderTarget;
  /** Zero displays from. One displays to. */
  readonly progress: number;
  /** Red values set the order in which the destination scene appears. */
  readonly mask?: Texture | RenderTargetTexture;
  /** Width of the transition edge in mask values. Defaults to 0.1. Zero gives a hard edge. */
  readonly threshold?: number;
  readonly target?: RenderTarget | null;
}

function transitionGraph(mode: "hard" | "soft"): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    from = b.sampler("source"),
    to = b.sampler("destination"),
    progress = b.uniform("progress", "float");
  const mask = b.sampler("mask").swizzle("x");
  if (mode === "hard") b.output.color = from.mix(to, mask.step(progress));
  else {
    const width = b.uniform("threshold", "float");
    const edge = progress.multiply(width.multiply(2).add(1)).subtract(width);
    b.output.color = to.mix(from, mask.subtract(edge).divide(width).clamp());
  }
  return b.graph();
}

const graphs: Partial<Record<"hard" | "soft", ShaderGraph>> = {};

/** Composes caller-owned scene targets with a linear RGBA crossfade or a red-channel mask. */
export function createSceneTransitionPass(
  options: SceneTransitionOptions,
): EffectRenderPass {
  const { from, to, progress, mask, threshold = 0.1, target } = options;
  if (!(progress >= 0 && progress <= 1 && threshold >= 0 && threshold <= 1))
    throw new RangeError(
      "Transition progress and threshold must be within [0, 1].",
    );
  if (progress === 0 || progress === 1)
    return {
      kind: "effect",
      source: (progress === 0 ? from : to).colorTexture,
      target,
      effect: { kind: "copy" },
    };
  if (!mask)
    return {
      kind: "effect",
      source: from.colorTexture,
      target,
      effect: createBlendEffect(to.colorTexture, progress),
    };
  const mode = threshold === 0 ? "hard" : "soft";
  return {
    kind: "effect",
    source: from.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph: (graphs[mode] ??= transitionGraph(mode)),
      textures: { destination: to.colorTexture, mask },
      uniforms: { progress, ...(mode === "soft" && { threshold }) },
    },
  };
}
