import type {
  MaterialXExpression,
  MaterialXImage,
  MaterialXSurface,
} from "@fourjs/assets";
import {
  materialXConditional,
  materialXAtan2,
  materialXSafePower,
  materialXContrast,
  materialXSmoothstep,
  NodeMaterialBuilder,
  shaderHsvToRgb,
  shaderRgbToHsv,
  rotateMaterialXVector,
  materialXDirectionalRamp,
  materialXHeightToNormal,
  shaderSrgbToLinear,
  materialXFourCornerRamp,
  materialXPlace2d,
  type MaterialTexture,
  type ShaderExpression,
} from "@fourjs/materials";

import { setShaderDrawHooks } from "@fourjs/render";

/** Binds a resolved MaterialX image and its surface input to a native texture. */
export type MaterialXImageResolver = (
  image: MaterialXImage,
  slot: string,
) => MaterialTexture | null;

/** Recognizes physical green-channel roughness and blue-channel metalness expressions and their constant factors. */
export function sampledMaterialXFactors(surface: MaterialXSurface) {
  const roughnessName =
    surface.category === "gltf_pbr" ? "roughness" : "specular_roughness";
  const metalnessName =
    surface.category === "gltf_pbr"
      ? "metallic"
      : surface.category === "open_pbr_surface"
        ? "base_metalness"
        : "metalness";
  function channel(name: string, index: number) {
    let expr = surface.expressions?.get(name);
    let scale = 1;
    while (expr?.kind === "math" && expr.operator === "multiply") {
      const [left, right] = expr.inputs;
      const factor = left.kind === "constant" ? left : right;
      if (factor.kind !== "constant" || factor.components !== 1) return;
      scale *= factor.value[0];
      expr = factor === left ? right : left;
    }
    if (
      expr?.kind === "channel" &&
      expr.index === index &&
      expr.source.kind === "image" &&
      !expr.source.uv
    )
      return { image: expr.source.image, scale };
  }
  const roughness = channel(roughnessName, 1);
  const metalness = channel(metalnessName, 2);
  if (!roughness && !metalness) return;
  const factors = new Map<string, number>();
  if (roughness) factors.set(roughnessName, roughness.scale);
  if (metalness) factors.set(metalnessName, metalness.scale);
  return { roughness, metalness, factors };
}

/** Builds a native unlit MaterialX graph for procedural values and optional resolved images. */
export function createMaterialXUnlitGraph(
  surface: MaterialXSurface,
  resolveImage?: MaterialXImageResolver,
) {
  if (surface.category !== "surface_unlit")
    throw new RangeError(
      "MaterialX unlit graphs require a surface_unlit shader.",
    );
  const builder = new NodeMaterialBuilder();
  const memo = new Map<MaterialXExpression, ShaderExpression>();
  let readsFrame = false;
  const samples = new Map<MaterialXImage, ShaderExpression>();
  const constant = (value: readonly number[]) =>
    builder.constant(value.length === 1 ? value[0] : value);
  function compose(width: number, parts: ShaderExpression[]) {
    if (width === 2) return builder.vec2(...parts);
    if (width === 3) return builder.vec3(...parts);
    return builder.vec4(...parts);
  }
  function declaredWidth(value: ShaderExpression, components: number) {
    return components > 1 && builder.typeOf(value) === "float"
      ? compose(components, Array<ShaderExpression>(components).fill(value))
      : value;
  }
  function evaluate(expr: MaterialXExpression, slot: string): ShaderExpression {
    const previous = memo.get(expr);
    if (previous) return previous;
    let result: ShaderExpression;
    switch (expr.kind) {
      case "constant":
        result = constant(expr.value);
        break;
      case "time":
        result = builder.time();
        break;
      case "frame":
        readsFrame = true;
        result = builder.uniform("materialXFrame", "float");
        break;
      case "uv":
        result = builder.attribute(expr.index === 1 ? "uv1" : "uv");
        break;
      case "coordinate": {
        const [a, b, c, d, e, f] = expr.inputs.map((input) =>
          evaluate(input, slot),
        );
        switch (expr.operator) {
          case "heighttonormal":
            result = materialXHeightToNormal(builder, a, b, c);
            break;
          case "ramplr":
          case "splitlr":
            result = materialXDirectionalRamp(builder, "x", a, b, c, d);
            break;
          case "ramptb":
          case "splittb":
            result = materialXDirectionalRamp(builder, "y", a, b, c, d);
            break;
          case "ramp4":
            result = materialXFourCornerRamp(builder, a, b, c, d, e);
            break;
          case "place2d":
            result = materialXPlace2d(builder, a, {
              pivot: b,
              scale: c,
              rotate: d,
              offset: e,
              operationOrder: f,
            });
            break;
        }
        break;
      }
      case "image": {
        let texel = samples.get(expr.image);
        if (!texel) {
          const texture = resolveImage?.(expr.image, slot);
          if (!texture)
            throw new RangeError(
              "Missing MaterialX image " + expr.image.url + ".",
            );
          if (texture.dimension !== undefined && texture.dimension !== "2d")
            throw new RangeError("MaterialX images require a 2D texture.");
          texel = builder.texture(
            texture,
            expr.uv
              ? evaluate(expr.uv, slot)
              : builder.attribute(expr.image.texCoord === 1 ? "uv1" : "uv"),
          );
          if (expr.decodeSrgb) {
            const rgb = texel.swizzle("xyz");
            texel = builder.vec4(
              texture.colorSpace === "srgb" ? rgb : shaderSrgbToLinear(rgb),
              1,
            );
          }
          samples.set(expr.image, texel);
        }
        result =
          expr.components === 4
            ? texel
            : texel.swizzle("xyzw".slice(0, expr.components));
        break;
      }
      case "channel":
        result = evaluate(expr.source, slot).swizzle("xyzw"[expr.index]);
        break;
      case "compose":
        result = compose(
          expr.components,
          expr.inputs.map((v) => evaluate(v, slot)),
        );
        break;
      case "math": {
        const args = expr.inputs.map((v) => evaluate(v, slot));
        const [a, b] = args;
        switch (expr.operator) {
          case "atan2":
            result = materialXAtan2(builder, a, b);
            break;
          case "safepower":
            result = materialXSafePower(builder, a, b);
            break;
          case "smoothstep":
            result = materialXSmoothstep(builder, a, b, args[2]);
            break;
          case "contrast":
            result = materialXContrast(builder, a, b, args[2]);
            break;
          case "ifgreater":
          case "ifgreatereq":
          case "ifequal":
            result = materialXConditional(
              builder,
              expr.operator,
              a,
              b,
              declaredWidth(args[2], expr.components),
              declaredWidth(args[3], expr.components),
            );
            break;
          case "rotate2d":
          case "rotate3d":
            result = rotateMaterialXVector(builder, a, b, args[2]);
            break;
          case "rgbtohsv":
            result = shaderRgbToHsv(builder, a);
            break;
          case "hsvtorgb":
            result = shaderHsvToRgb(builder, a);
            break;
          case "normalize": {
            const magnitude = a.length();
            const zero = builder.constant(
              Array<number>(expr.components).fill(0),
            );
            result = magnitude
              .compare("<", 1e-4)
              .choose(zero, a.divide(magnitude.max(1e-4)));
            break;
          }
          case "magnitude":
            result = a.length();
            break;
          case "dotproduct":
            result = a.dot(b);
            break;
          case "crossproduct":
            result = a.cross(b);
            break;
          case "distance":
            result = a.distance(b);
            break;
          default: {
            const [first, second, weight] = args.map((value, index) =>
              expr.components > 1 && expr.inputs[index].components === 1
                ? compose(
                    expr.components,
                    Array<ShaderExpression>(expr.components).fill(value),
                  )
                : value,
            );
            if (expr.operator === "mix") result = first.mix(second, weight);
            else if (expr.operator === "invert")
              result = second.subtract(first);
            else if (expr.operator === "modulo") result = first.mod(second);
            else if (expr.operator === "power") result = first.pow(second);
            else result = first[expr.operator](second);
          }
        }
      }
    }
    result = declaredWidth(result, expr.components);
    memo.set(expr, result);
    return result;
  }
  function input(name: string, fallback: number[]) {
    const expr = surface.expressions?.get(name);
    const value = surface.inputs.get(name) ?? fallback;
    if ((expr?.components ?? value.length) !== fallback.length)
      throw new RangeError("Invalid MaterialX " + name + " components.");
    return expr
      ? evaluate(expr, name === "emission_color" ? "map" : name)
      : constant(value);
  }
  const opacity = input("opacity", [1]),
    emission = input("emission", [1]),
    transmission = input("transmission", [0]);
  const light = input("emission_color", [1, 1, 1])
    .multiply(emission)
    .multiply(opacity);
  const tint = input("transmission_color", [1, 1, 1]).dot([
    1 / 3,
    1 / 3,
    1 / 3,
  ]);
  const alpha = builder
    .constant(1)
    .subtract(transmission.multiply(tint))
    .multiply(opacity);
  builder.output.color = builder.vec4(light, alpha);
  const material = builder.build({
    transparent:
      !!surface.expressions?.has("opacity") ||
      !!surface.expressions?.has("transmission") ||
      (surface.inputs.get("opacity")?.[0] ?? 1) !== 1 ||
      (surface.inputs.get("transmission")?.[0] ?? 0) !== 0,
    blendMode: "premultiplied",
  });
  if (readsFrame)
    setShaderDrawHooks(material, {
      frame: ({ frameNumber }) =>
        material.setUniform("materialXFrame", frameNumber),
    });
  return material;
}
