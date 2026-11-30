import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";

let vignette: ShaderGraph | undefined,
  mirror: ShaderGraph | undefined,
  kaleido: ShaderGraph | undefined;

function vignetteGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    source = b.sampler("source");
  const offset = b.uv().subtract(0.5).multiply(b.uniform("offset", "float"));
  const shade = b.expression(1).subtract(b.uniform("darkness", "float"));
  const rgb = source
    .swizzle("xyz")
    .mix(b.vec3(shade, shade, shade), offset.dot(offset));
  b.output.color = b.vec4(rgb, source.swizzle("w"));
  return b.graph();
}

/** Blends RGB toward 1 − darkness by squared distance from the center in UV space, preserving source alpha. */
export function createVignetteEffect(offset = 1, darkness = 1): GraphEffect {
  if (!Number.isFinite(offset) || !Number.isFinite(darkness))
    throw new RangeError("Vignette parameters must be finite.");
  return {
    kind: "graph",
    graph: (vignette ??= vignetteGraph()),
    uniforms: { offset, darkness },
  };
}

/** Source half of the image to reflect across its center line. */
export type MirrorSide = "left" | "right" | "top" | "bottom";
const directions = {
  left: [-1, 0],
  right: [1, 0],
  top: [0, 1],
  bottom: [0, -1],
} as const;

function mirrorGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const centered = b.uv().subtract(0.5),
    direction = b.uniform("direction", "vec2");
  const mapped = centered
    .multiply(b.vec2(1, 1).subtract(direction.abs()))
    .add(centered.abs().multiply(direction))
    .add(0.5);
  b.output.color = b.sampler("source", mapped);
  return b.graph();
}

/** Reflects the selected source half across the horizontal or vertical midline, sampling all four channels. */
export function createMirrorEffect(side: MirrorSide = "right"): GraphEffect {
  if (!Object.hasOwn(directions, side))
    throw new RangeError("Unknown mirror side.");
  return {
    kind: "graph",
    graph: (mirror ??= mirrorGraph()),
    uniforms: { direction: directions[side] },
  };
}

function kaleidoGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    p = b.uv().subtract(0.5);
  const sector = b.uniform("sector", "float");
  const angle = p
    .angle()
    .add(b.uniform("angle", "float"))
    .mod(sector)
    .subtract(sector.multiply(0.5))
    .abs();
  const uv = b.vec2(angle.cos(), angle.sin()).multiply(p.length()).add(0.5);
  b.output.color = b.sampler("source", uv);
  return b.graph();
}

/** Repeats a reflected angular wedge about the center, with an angle in radians. */
export function createKaleidoscopeEffect(sides = 6, angle = 0): GraphEffect {
  if (!Number.isFinite(sides) || sides <= 0 || !Number.isFinite(angle))
    throw new RangeError(
      "Kaleidoscope requires positive finite sides and a finite angle.",
    );
  // Match the angular period used by r187's KaleidoShader.
  return {
    kind: "graph",
    graph: (kaleido ??= kaleidoGraph()),
    uniforms: { sector: (2 * 3.1416) / sides, angle },
  };
}
