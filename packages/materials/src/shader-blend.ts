import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/** RGB blend modes and straight-alpha RGBA source-over composition. */
export type ShaderBlendMode =
  "burn" | "dodge" | "screen" | "overlay" | "source-over";

// Match the display reference at zero without clamping nonzero channels.
function rgbDivisor(value: ShaderExpression): ShaderExpression {
  const zeros = value.abs().step([0, 0, 0]);
  return value.add(zeros.multiply(1e-10));
}

/** Blends two graph colors component-wise. Source-over takes vec4 colors; the other modes take vec3. */
export function blendShaderColors(
  builder: ShaderGraphBuilder,
  mode: ShaderBlendMode,
  baseColor: ShaderOperand,
  blendColor: ShaderOperand,
): ShaderExpression {
  const base = builder.expression(baseColor),
    blend = builder.expression(blendColor);
  const width = mode === "source-over" ? "vec4" : "vec3";
  if (builder.typeOf(base) !== width || builder.typeOf(blend) !== width)
    throw new RangeError(
      `Shader blend mode ${mode} requires two ${width} colors.`,
    );
  const one = builder.constant(1);
  switch (mode) {
    case "burn":
      return one.subtract(one.subtract(base).divide(rgbDivisor(blend)).min(1));
    case "dodge":
      return base.divide(rgbDivisor(one.subtract(blend))).min(1);
    case "screen":
      return one.subtract(one.subtract(base).multiply(one.subtract(blend)));
    case "overlay": {
      const dark = base.multiply(2).multiply(blend);
      const light = one.subtract(
        one.subtract(base).multiply(2).multiply(one.subtract(blend)),
      );
      return dark.mix(light, builder.constant(0.5).step(base));
    }
    case "source-over": {
      const alpha = blend.swizzle("w");
      const remaining = base.swizzle("w").multiply(one.subtract(alpha));
      const outAlpha = alpha.add(remaining);
      const rgb = blend
        .swizzle("xyz")
        .multiply(alpha)
        .add(base.swizzle("xyz").multiply(remaining));
      const divisor = outAlpha.compare("==", 0).choose(one, outAlpha);
      return builder.vec4(rgb.divide(divisor), outAlpha);
    }
  }
}
