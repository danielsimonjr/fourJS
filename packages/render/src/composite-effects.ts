import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import {
  COPY_EFFECT,
  type CopyEffect,
  type GraphEffect,
} from "./effect-pass.js";
import type { RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

let copy: ShaderGraph | undefined, blend: ShaderGraph | undefined;
function compositeGraph(blending: boolean): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const source = b.sampler("source");
  const rgba = blending
    ? source.mix(b.sampler("destination"), b.uniform("progress", "float"))
    : source;
  b.output.color = rgba.multiply(b.uniform("opacity", "float"));
  return b.graph();
}

/** Multiplies all four source channels by opacity. A unit multiplier uses the native copy pass. */
export function createCopyEffect(opacity = 1): CopyEffect | GraphEffect {
  if (!Number.isFinite(opacity))
    throw new RangeError("Copy opacity must be finite.");
  if (opacity === 1) return COPY_EFFECT;
  return {
    kind: "graph",
    graph: (copy ??= compositeGraph(false)),
    uniforms: { opacity },
  };
}

/** Linearly interpolates two RGBA inputs, then scales all four result channels by opacity. */
export function createBlendEffect(
  destination: Texture | RenderTargetTexture,
  progress = 0.5,
  opacity = 1,
): GraphEffect {
  if (!Number.isFinite(progress) || !Number.isFinite(opacity))
    throw new RangeError("Blend progress and opacity must be finite.");
  return {
    kind: "graph",
    graph: (blend ??= compositeGraph(true)),
    textures: { destination },
    uniforms: { progress, opacity },
  };
}

let overlay: ShaderGraph | undefined;

/** Overlays a texture on the pass source, preserving premultiplied RGBA blending below unit opacity. */
export function createTextureOverlayEffect(
  texture: Texture | RenderTargetTexture,
  opacity = 1,
): GraphEffect {
  if (!Number.isFinite(opacity))
    throw new RangeError("Texture overlay opacity must be finite.");
  const textures = { overlay: texture };
  if (!overlay) {
    const b = new ShaderGraphBuilder("screen");
    const strength = b.uniform("opacity", "float");
    const foreground = b.sampler("overlay").multiply(strength);
    const retained = b
      .constant(1)
      .subtract(foreground.swizzle("w"))
      .multiply(b.uniform("blend", "float"));
    b.output.color = foreground.add(b.sampler("source").multiply(retained));
    overlay = b.graph();
  }
  return {
    kind: "graph",
    graph: overlay,
    textures,
    uniforms: { opacity, blend: Number(opacity < 1) },
  };
}

/** Interpretation of the color input to a depth visualization. */
export interface DepthVisualizationOptions {
  /** Red scalar or an RGBA texel encoded using Three's packDepthToRGBA. Defaults to red. */
  readonly encoding?: "red" | "rgba";
  /** Reversed depth displays the sampled value directly. Forward depth displays one minus the sample. */
  readonly reversedDepth?: boolean;
  /** Output alpha, independent of the source alpha. Defaults to one. */
  readonly opacity?: number;
}
const depths: Partial<Record<"red" | "rgba", ShaderGraph>> = {};
function depthGraph(packed: boolean): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    source = b.sampler("source");
  const downscale = 255 / 256;
  const depth = packed
    ? source.dot(
        b.constant([
          downscale,
          downscale / 256,
          downscale / 65536,
          1 / 16777216,
        ]),
      )
    : source.swizzle("x");
  const shade = b
    .constant(1)
    .subtract(depth)
    .mix(depth, b.uniform("reversed", "float"));
  b.output.color = b.vec4(shade, shade, shade, b.uniform("opacity", "float"));
  return b.graph();
}

/** Displays scalar or packed input depth as grayscale in the requested depth convention. */
export function createDepthVisualizationEffect({
  encoding = "red",
  reversedDepth = false,
  opacity = 1,
}: DepthVisualizationOptions = {}): GraphEffect {
  if ((encoding !== "red" && encoding !== "rgba") || !Number.isFinite(opacity))
    throw new RangeError(
      "Depth visualization requires a known encoding and finite opacity.",
    );
  return {
    kind: "graph",
    graph: (depths[encoding] ??= depthGraph(encoding === "rgba")),
    uniforms: { reversed: Number(reversedDepth), opacity },
  };
}
