import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";

let sepia: ShaderGraph | undefined;
let colorify: ShaderGraph | undefined;
let technicolor: ShaderGraph | undefined;

/** Applies the r187 sepia matrix at the requested strength and preserves source alpha. */
export function createSepiaEffect(amount = 1): GraphEffect {
  if (!Number.isFinite(amount))
    throw new RangeError("Sepia amount must be finite.");
  if (!sepia) {
    const b = new ShaderGraphBuilder("screen");
    const source = b.sampler("source"),
      rgb = source.swizzle("xyz");
    const toned = b.vec3(
      rgb.dot([0.393, 0.769, 0.189]),
      rgb.dot([0.349, 0.686, 0.168]),
      rgb.dot([0.272, 0.534, 0.131]),
    );
    const result = rgb.mix(toned, b.uniform("amount", "float")).min([1, 1, 1]);
    b.output.color = b.vec4(
      result.swizzle("x"),
      result.swizzle("y"),
      result.swizzle("z"),
      source.swizzle("w"),
    );
    sepia = b.graph();
  }
  return { kind: "graph", graph: sepia, uniforms: { amount } };
}

/** Tints linear-sRGB luminance and retains the original alpha channel. */
export function createColorifyEffect(
  color: readonly [number, number, number] = [1, 1, 1],
): GraphEffect {
  if (!color.every(Number.isFinite))
    throw new RangeError("Colorify tint must contain finite channels.");
  if (!colorify) {
    const b = new ShaderGraphBuilder("screen"),
      source = b.sampler("source");
    const result = b
      .uniform("tint", "vec3")
      .multiply(source.swizzle("xyz").dot([0.2126, 0.7152, 0.0722]));
    b.output.color = b.vec4(
      result.swizzle("x"),
      result.swizzle("y"),
      result.swizzle("z"),
      source.swizzle("w"),
    );
    colorify = b.graph();
  }
  return { kind: "graph", graph: colorify, uniforms: { tint: [...color] } };
}

/** Produces the opaque red/cyan two-strip Technicolor approximation used by r187. */
export function createTechnicolorEffect(): GraphEffect {
  if (!technicolor) {
    const b = new ShaderGraphBuilder("screen"),
      source = b.sampler("source");
    const cyan = source.swizzle("y").add(source.swizzle("z")).multiply(0.5);
    b.output.color = b.vec4(source.swizzle("x"), cyan, cyan, 1);
    technicolor = b.graph();
  }
  return { kind: "graph", graph: technicolor };
}
