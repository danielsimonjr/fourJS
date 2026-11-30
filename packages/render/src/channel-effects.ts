import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";

let shift: ShaderGraph | undefined;
let bleach: ShaderGraph | undefined;

/** Offsets red and blue in opposite screen-space directions. Green and alpha stay at the source pixel. */
export function createRgbShiftEffect(amount = 0.005, angle = 0): GraphEffect {
  if (!Number.isFinite(amount) || !Number.isFinite(angle))
    throw new RangeError("RGB shift needs a finite distance and angle.");
  if (!shift) {
    const b = new ShaderGraphBuilder("screen"),
      uv = b.uv(),
      offset = b.uniform("offset", "vec2");
    const plus = b.sampler("source", uv.add(offset)),
      base = b.sampler("source"),
      minus = b.sampler("source", uv.subtract(offset));
    b.output.color = b.vec4(
      plus.swizzle("x"),
      base.swizzle("y"),
      minus.swizzle("z"),
      base.swizzle("w"),
    );
    shift = b.graph();
  }
  return {
    kind: "graph",
    graph: shift,
    uniforms: { offset: [amount * Math.cos(angle), amount * Math.sin(angle)] },
  };
}

/** Mixes the r187 bleach-bypass treatment with source RGB using opacity times the source alpha. */
export function createBleachBypassEffect(opacity = 1): GraphEffect {
  if (!Number.isFinite(opacity))
    throw new RangeError("Bleach bypass opacity must be finite.");
  if (!bleach) {
    const b = new ShaderGraphBuilder("screen"),
      base = b.sampler("source"),
      rgb = base.swizzle("xyz"),
      alpha = base.swizzle("w");
    const lum = rgb.dot([0.2126, 0.7152, 0.0722]);
    const shadow = rgb.multiply(lum).multiply(2);
    const one = b.constant(1);
    const highlight = one.subtract(
      one.subtract(rgb).multiply(one.subtract(lum)).multiply(2),
    );
    const overlay = shadow.mix(
      highlight,
      lum.subtract(0.45).multiply(10).clamp(),
    );
    const result = rgb.mix(
      overlay,
      alpha.multiply(b.uniform("opacity", "float")),
    );
    b.output.color = b.vec4(
      result.swizzle("x"),
      result.swizzle("y"),
      result.swizzle("z"),
      alpha,
    );
    bleach = b.graph();
  }
  return { kind: "graph", graph: bleach, uniforms: { opacity } };
}
