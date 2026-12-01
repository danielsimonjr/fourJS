import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "@fourjs/materials";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";
import { filmicMatrices } from "./filmic-tone-shader.js";

/** Display curves available to authored shader graphs. */
export type ShaderToneMappingOperator =
  "none" | "linear" | "reinhard" | "cineon" | "aces-filmic" | "agx" | "neutral";

/** Read renderer exposure in a surface graph. Attach updateShaderToneMappingExposure as a frame hook. */
export function shaderToneMappingExposure(
  b: ShaderGraphBuilder,
): ShaderExpression {
  return b.uniform("fourToneMappingExposure", "float");
}

/** Populate the tone-mapping uniform from the renderer serving this draw. */
export function updateShaderToneMappingExposure({
  renderer,
  item,
}: ShaderDrawContext): void {
  if (
    !item.material.reflection.uniforms.some(
      (slot) => slot.name === "fourToneMappingExposure",
    )
  )
    return;
  item.material.setUniform(
    "fourToneMappingExposure",
    renderer.toneMappingExposure ?? 1,
  );
}

/** Map linear-light RGB with a selectable display curve and a scalar shader exposure. */
export function shaderToneMapRgb(
  b: ShaderGraphBuilder,
  rgb: ShaderExpression,
  mode: ShaderToneMappingOperator,
  exposure: ShaderOperand = 1,
): ShaderExpression {
  if (mode === "none") return rgb;
  const v = rgb.multiply(exposure);
  const transform = (
    name: keyof typeof filmicMatrices,
    color: ShaderExpression,
  ) =>
    b.constant(filmicMatrices[name].flat(), { type: "mat3" }).multiply(color);
  switch (mode) {
    case "linear":
      return v.saturate();
    case "reinhard":
      return v.divide(v.add(1)).saturate();
    case "cineon": {
      const x = v.subtract(0.004).max(0),
        scaled = x.multiply(6.2);
      return x
        .multiply(scaled.add(0.5))
        .divide(x.multiply(scaled.add(1.7)).add(0.06))
        .pow(2.2);
    }
    case "aces-filmic": {
      const x = transform("acesInput", v.divide(0.6));
      const fitted = x
        .multiply(x.add(0.0245786))
        .subtract(0.000090537)
        .divide(x.multiply(x.multiply(0.983729).add(0.432951)).add(0.238081));
      return transform("acesOutput", fitted).saturate();
    }
    case "agx": {
      const inset = transform("inset", transform("to2020", v));
      const x = b
        .unary("log2", inset.max(1e-10))
        .add(12.47393)
        .divide(16.499999)
        .saturate();
      const x2 = x.multiply(x),
        x4 = x2.multiply(x2);
      const contrast = x4
        .multiply(x2)
        .multiply(15.5)
        .subtract(x4.multiply(x).multiply(40.14))
        .add(
          x4
            .multiply(31.96)
            .subtract(x2.multiply(x).multiply(6.868))
            .add(x2.multiply(0.4298).add(x.multiply(0.1191).subtract(0.00232))),
        );
      const wide = transform("outset", contrast).max(0).pow(2.2);
      return transform("toSRGB", wide).saturate();
    }
    case "neutral": {
      const x = v.swizzle("x").min(v.swizzle("y").min(v.swizzle("z")));
      const color = v.subtract(
        x
          .compare("<", 0.08)
          .choose(x.subtract(x.multiply(x).multiply(6.25)), 0.04),
      );
      const peak = color
        .swizzle("x")
        .max(color.swizzle("y").max(color.swizzle("z")));
      // The shoulder is inactive below 0.76. Bound its input to keep both sides of the select finite.
      const shoulder = peak.max(0.76);
      const compressed = b
        .constant(1)
        .subtract(b.constant(0.0576).divide(shoulder.subtract(0.52)));
      const gray = b.vec3(compressed, compressed, compressed);
      const weight = shoulder
        .subtract(compressed)
        .multiply(0.15)
        .add(1)
        .reciprocal()
        .oneMinus();
      return peak
        .compare("<", 0.76)
        .choose(
          color,
          color.multiply(compressed.divide(shoulder)).mix(gray, weight),
        );
    }
  }
}

/** Map an RGBA value, preserving its alpha. Omitted exposure reads the draw binding for this renderer. */
export function shaderToneMapping(
  b: ShaderGraphBuilder,
  rgba: ShaderExpression,
  mode: ShaderToneMappingOperator,
  exposure?: ShaderOperand,
): ShaderExpression {
  if (mode === "none") return rgba;
  return b.vec4(
    shaderToneMapRgb(
      b,
      rgba.swizzle("xyz"),
      mode,
      exposure ?? shaderToneMappingExposure(b),
    ),
    rgba.swizzle("w"),
  );
}
