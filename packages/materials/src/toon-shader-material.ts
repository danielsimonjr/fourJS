import type { MaterialOptions } from "./material.js";
import {
  NodeMaterialBuilder,
  type ShaderExpression,
} from "./node-material-builder.js";
import { NodeMaterial } from "./node-material.js";

type RGB = readonly [number, number, number];
// Shader graph identity survives mutable texture or uniform edits.
const toonShaderMaterials = /* @__PURE__ */ new WeakSet<NodeMaterial>();

/** Register a built-in toon response for the outline pass. @internal */
export function registerToonShaderMaterial(material: NodeMaterial): void {
  toonShaderMaterials.add(material);
}

/** Whether a graph uses a built-in scene-lit or authored-light toon response. */
export function isToonShaderMaterial(material: unknown): boolean {
  return material instanceof NodeMaterial && toonShaderMaterials.has(material);
}

/** Four authored-light toon shaders: refractive rim, two light bands, hatching or dots. */
export interface ToonShaderMaterialOptions extends MaterialOptions {
  readonly style: "rim" | "bands" | "hatching" | "dotted";
  /** View-space direction toward the authored light, used without normalization. */
  readonly lightDirection?: RGB;
  readonly lightColor?: RGB;
  readonly ambientColor?: RGB;
  readonly baseColor?: RGB;
  /** Linear line colors ordered from the lightest hatch layer to the darkest. */
  readonly lineColors?: readonly RGB[];
}

/** Creates an opaque toon shader with vertex-interpolated lighting inputs and pixel-aligned ink patterns. */
export function createToonShaderMaterial(
  options: ToonShaderMaterialOptions,
): NodeMaterial {
  const {
    style,
    lightDirection = [0, 0, 0],
    lightColor = [0.854992608, 0.854992608, 0.854992608],
    ambientColor = [0.001517635, 0.001517635, 0.001517635],
    baseColor,
    lineColors = [],
    ...state
  } = options;
  const g = new NodeMaterialBuilder(),
    one = g.constant(1),
    model = g.modelMatrix(),
    rows = g.viewProjection().transpose();
  const axis = (m: ShaderExpression, i: number) =>
    m
      .multiply(g.constant([0, 1, 2, 3].map((k) => Number(k === i))))
      .swizzle("xyz");
  const a = axis(model, 0),
    b = axis(model, 1),
    c = axis(model, 2),
    n = g.attribute("normal");
  const bc = b.cross(c);
  const worldN = bc
    .multiply(n.swizzle("x"))
    .add(c.cross(a).multiply(n.swizzle("y")))
    .add(a.cross(b).multiply(n.swizzle("z")))
    .normalize()
    .multiply(g.unary("sign", a.dot(bc)));
  // Remove the off-axis perspective shift from the first two clip rows. In
  // orthographic views the homogeneous row has no spatial component.
  const w = axis(rows, 3),
    removeShift = (r: ShaderExpression) =>
      r.subtract(w.multiply(r.dot(w).divide(w.dot(w).max(1e-12)))).normalize();
  const right = removeShift(axis(rows, 0)),
    up = removeShift(axis(rows, 1));
  const normal = g
    .interpolate(
      g
        .vec3(right.dot(worldN), up.dot(worldN), right.cross(up).dot(worldN))
        .normalize(),
    )
    .normalize();
  const base = g.uniform("baseColor", "vec3"),
    light = g.uniform("lightColor", "vec3"),
    ambient = g.uniform("ambientColor", "vec3");
  const weighted = (amount: ShaderExpression) =>
    ambient.add(light.multiply(amount)).length();
  const strength = weighted(
    normal.dot(g.uniform("lightDirection", "vec3")).max(0),
  );
  const below = (value: ShaderExpression, threshold: number) =>
    one.subtract(g.constant(threshold).step(value));
  const uniforms: Record<string, number | readonly number[]> = {
    baseColor:
      baseColor ??
      (style === "bands" ? [0.854992608, 0.854992608, 0.854992608] : [1, 1, 1]),
    lightColor,
    ambientColor,
    lightDirection,
  };
  const ink = (index: number) => {
    const name = "lineColor" + String(index + 1);
    uniforms[name] =
      lineColors[index] ??
      (style === "bands" && index === 0
        ? [0.2158605, 0.2158605, 0.2158605]
        : [0, 0, 0]);
    return g.uniform(name, "vec3");
  };
  let rgb = base;
  if (style === "rim") {
    const position = model
      .multiply(g.vec4(g.attribute("position"), 1))
      .swizzle("xyz");
    const refractNormal = model
      .multiply(g.vec4(n, 0))
      .swizzle("xyz")
      .normalize();
    const refraction = g.interpolate(
      position
        .subtract(g.light("cameraPosition"))
        .normalize()
        .refract(refractNormal, 1.02),
    );
    const intensity = strength
      .pow(20)
      .smoothstep(-0.5, 1)
      .add(strength.multiply(0.2))
      .add(one.subtract(normal.dot(refraction).abs()).pow(6))
      .multiply(0.2)
      .add(0.3);
    rgb = base
      .multiply(intensity.multiply(2))
      .mix(
        one.subtract(
          one.subtract(base).multiply(one.subtract(intensity)).multiply(2),
        ),
        g.constant(0.5).step(intensity),
      );
  } else if (style === "bands") {
    const white = g.constant([1, 1, 1]);
    rgb = base
      .multiply(white.mix(ink(0), below(strength, 1)))
      .multiply(
        white.mix(ink(1), below(weighted(normal.swizzle("z").max(0.4)), 0.5)),
      );
  } else {
    const pixel = g.fragmentPixel(),
      x = pixel.swizzle("x"),
      y = pixel.swizzle("y");
    if (style === "hatching") {
      const sum = x.add(y),
        difference = x.subtract(y);
      for (const [i, phase] of [
        sum,
        difference,
        sum.subtract(5),
        difference.subtract(5),
      ].entries()) {
        const onLine = one.subtract(g.unary("sign", phase.mod(10)));
        rgb = rgb.mix(
          ink(i),
          below(strength, [1, 0.75, 0.5, 0.3465][i]).multiply(onLine),
        );
      }
    } else if (style === "dotted") {
      const dot = (shift: number) =>
        one.subtract(x.add(shift).mod(4.001).add(y.add(shift).mod(4)).step(6));
      rgb = rgb.mix(
        ink(0),
        below(strength, 1)
          .multiply(dot(0))
          .max(below(strength, 0.5).multiply(dot(2))),
      );
    } else throw new RangeError("Unknown toon shader style.");
  }
  g.output.color = g.vec4(rgb, 1);
  const material = g.build({ ...state, uniforms });
  registerToonShaderMaterial(material);
  return material;
}
