import {
  NodeMaterialBuilder,
  type MaterialTexture,
  type NodeMaterial,
  type ShaderExpression,
} from "@fourjs/materials";

/** Shared color in linear RGB. */
type RGB = readonly [number, number, number];

/** Four scrolling normal samples with directional sunlight and a reflected scene. */
export interface SunlitWaterOptions {
  /** Select reflective, sunlit water. */
  readonly mode: "sunlit";
  /** Repeating linear normal texture in tangent space. */
  readonly normalMap: MaterialTexture;
  /** Linear RGB scattering tint. */
  readonly color?: RGB;
  /** Direction from the surface toward the sun in world space. */
  readonly sunDirection?: RGB;
  /** Linear RGB sun radiance. */
  readonly sunColor?: RGB;
  /** Strength of reflection displacement. Defaults to 20. */
  readonly distortionScale?: number;
  /** World-space frequency multiplier. */
  readonly scale?: number;
  /** Alpha written by the water surface. */
  readonly alpha?: number;
}

/** Two-phase normal advection with reflected and refracted scene colors. */
export interface FlowWaterOptions {
  /** Select reflective and refractive flowing water. */
  readonly mode: "flow";
  /** Repeating normal textures for the two overlapping phases. */
  readonly normalMaps: readonly [MaterialTexture, MaterialTexture];
  /** Optional RG direction field in mesh UV coordinates. */
  readonly flowMap?: MaterialTexture;
  /** Constant direction when no flow map is supplied. */
  readonly flowDirection?: readonly [number, number];
  /** Normal-map phase advance per second. Defaults to 0.03. */
  readonly flowSpeed?: number;
  /** Normal-map tiling multiplier. */
  readonly scale?: number;
  /** Normal-incidence Fresnel reflectivity. Defaults to 0.02. */
  readonly reflectivity?: number;
  /** Linear RGB tint applied to the reflected/refracted result. */
  readonly color?: RGB;
}

/** Shading configuration for a captured planar water surface. */
export type WaterShadingOptions = SunlitWaterOptions | FlowWaterOptions;

/** Builds the water shader shared by both GPU backends. */
export function buildWaterMaterial(
  options: WaterShadingOptions,
  reflection: MaterialTexture,
  refraction?: MaterialTexture,
): NodeMaterial {
  const g = new NodeMaterialBuilder(),
    world = g
      .uniform("waterWorld", "mat4")
      .multiply(g.vec4(g.attribute("position"), 1)),
    clip = g.uniform("waterProjection", "mat4").multiply(world);
  const projected = clip
    .swizzle("xyz")
    .divide(clip.swizzle("w"))
    .multiply(0.5)
    .add(0.5);
  const toEye = g.uniform("waterEye", "vec3").subtract(world.swizzle("xyz")),
    eye = toEye.normalize(),
    time = g.uniform("waterTime", "float");
  const uv = g.uv(),
    tint =
      options.color ??
      (options.mode === "sunlit" ? [0.21223, 0.21223, 0.21223] : [1, 1, 1]);
  const targetUv = (coords: ShaderExpression) =>
    g.vec2(
      coords.swizzle("x"),
      coords
        .swizzle("y")
        .subtract(0.5)
        .multiply(g.uniform("waterTargetY", "float"))
        .add(0.5),
    );
  const mirror = (coords: ShaderExpression) =>
    g
      .texture(
        reflection,
        targetUv(
          g.vec2(
            g.constant(1).subtract(coords.swizzle("x")),
            coords.swizzle("y"),
          ),
        ),
      )
      .swizzle("xyz");
  const fresnel = (theta: ShaderExpression, r: number) =>
    g
      .constant(1)
      .subtract(theta)
      .pow(5)
      .multiply(1 - r)
      .add(r);
  if (options.mode === "flow") {
    if (!refraction)
      throw new Error("Flowing water needs a refraction target.");
    const flow = (
      options.flowMap
        ? g.texture(options.flowMap, uv).swizzle("xy").multiply(2).subtract(1)
        : g.constant(options.flowDirection ?? [1, 0])
    ).multiply([-1, 1]);
    const phase = time.multiply(options.flowSpeed ?? 0.03).mod(0.15),
      phase2 = phase.add(0.075).mod(0.15),
      scaled = uv.multiply(options.scale ?? 1);
    const a = g.texture(
        options.normalMaps[0],
        scaled.add(flow.multiply(phase)),
      ),
      b = g.texture(options.normalMaps[1], scaled.add(flow.multiply(phase2)));
    const map = a.mix(b, phase.subtract(0.075).abs().divide(0.075));
    const n = g
      .vec3(
        map.swizzle("x").multiply(2).subtract(1),
        map.swizzle("z"),
        map.swizzle("y").multiply(2).subtract(1),
      )
      .normalize();
    const sampleUv = projected
      .swizzle("xy")
      .add(n.swizzle("xz").multiply(projected.swizzle("z")).multiply(0.05));
    const refracted = g.texture(refraction, targetUv(sampleUv)).swizzle("xyz");
    g.output.color = g.vec4(
      refracted
        .mix(
          mirror(sampleUv),
          fresnel(eye.dot(n).max(0), options.reflectivity ?? 0.02),
        )
        .multiply(tint),
      1,
    );
    return g.build();
  }
  const wave = world.swizzle("xz").multiply(options.scale ?? 1);
  const noise = (
    size: readonly [number, number],
    rate: readonly [number, number],
  ) =>
    g.sampler(
      "waterNormals",
      wave.divide(size).add(g.vec2(time.divide(rate[0]), time.divide(rate[1]))),
    );
  const map = noise([103, 103], [17, 29])
    .add(noise([107, 107], [19, -31]))
    .add(noise([8907, 9803], [101, 97]))
    .add(noise([1091, 1027], [-109, 113]))
    .multiply(0.5)
    .subtract(1);
  const n = map.swizzle("xzy").multiply([1.5, 1, 1.5]).normalize();
  const sun = g.constant(options.sunDirection ?? [0.70707, 0.70707, 0]),
    sunColor = g.constant(options.sunColor ?? [1, 1, 1]);
  const spec = eye
    .dot(sun.negate().reflect(n).normalize())
    .max(0)
    .pow(100)
    .multiply(2)
    .multiply(sunColor);
  const theta = eye.dot(n).max(0),
    diffuse = sun
      .dot(n)
      .max(0)
      .multiply(0.15)
      .multiply(sunColor)
      .multiply(sunColor)
      .add(theta.multiply(tint));
  const offset = n
    .swizzle("xz")
    .multiply(g.constant(1).divide(toEye.length()).add(0.001))
    .multiply(options.distortionScale ?? 20);
  // Water's mirror-coordinate x axis is reversed relative to the source camera.
  const reflected = mirror(
    projected.swizzle("xy").add(offset.multiply([-1, 1])),
  ).add(spec);
  g.output.color = g.vec4(
    diffuse
      .multiply(
        g.directionalShadow(
          world.swizzle("xyz"),
          g.uniform("waterPlaneNormal", "vec3"),
        ),
      )
      .mix(reflected, fresnel(theta, 0.02)),
    options.alpha ?? 1,
  );
  return g.build({
    textures: { waterNormals: options.normalMap },
    transparent: (options.alpha ?? 1) < 1,
  });
}
