import {
  graphDisplacedPosition,
  type GraphDisplacementOptions,
} from "./graph-displacement.js";
import {
  graphSurfaceNormal,
  graphWorldSurfaceNormal,
  type SurfaceNormalMaps,
} from "./graph-surface-normal.js";
import type { Matrix3 } from "@fourjs/math";
import { registerToonShaderMaterial } from "./toon-shader-material.js";
import type { MaterialOptions } from "./material.js";
import type { MaterialTexture } from "./texture.js";
import type { NodeMaterial, NodeMaterialOptions } from "./node-material.js";
import {
  graphCameraBasis,
  NodeMaterialBuilder,
  type ShaderExpression,
} from "./node-material-builder.js";
import {
  SHADER_LIGHT_SLOTS,
  SHADER_POSITIONAL_LIGHT_SLOTS,
} from "./shader-graph.js";

type ClassicMap =
  | "map"
  | "specularMap"
  | "emissiveMap"
  | "lightMap"
  | "aoMap"
  | "normalMap"
  | "bumpMap"
  | "alphaMap";

type RGB = readonly [number, number, number];
/** Blinn–Phong surface with the r187 direct-light thickness approximation. Colors are linear. */
export interface SubsurfaceMaterialOptions extends MaterialOptions {
  color?: RGB;
  map?: MaterialTexture;
  specular?: RGB;
  shininess?: number;
  /** Red-channel linear thickness. Omit for uniform unit thickness. */
  thicknessMap?: MaterialTexture;
  thicknessColor?: RGB;
  thicknessDistortion?: number;
  thicknessAmbient?: number;
  thicknessAttenuation?: number;
  thicknessPower?: number;
  thicknessScale?: number;
}

/** Per-fragment inputs for occluding existing indirect light and adding diffuse irradiance. */
export interface IndirectLightingInputs {
  /** Scalar ambient visibility. One preserves all incident light. */
  visibility: ShaderExpression;
  /** Optional linear RGB incident irradiance, already accounting for its own occlusion. */
  irradiance?: ShaderExpression;
}

/** Lambert or normalized Blinn–Phong lighting with linear-light colors and independently transformed UV maps. */
export interface ClassicLightingOptions
  extends MaterialOptions, SurfaceNormalMaps, GraphDisplacementOptions {
  model: "lambert" | "phong" | "toon";
  /**
   * Accumulate diffuse hemisphere light before material occlusion. Supply the
   * four vec3 uniforms hemisphereConstant, hemisphereY, hemisphereZ and
   * hemisphereX in native diffuse units, in HemisphereLight coefficient order.
   * Omitted or false keeps the graph and uniform layout unchanged.
   */
  hemisphereLighting?: boolean;
  /**
   * Build this many leading positional light slots. Useful for expensive
   * authored BRDFs within the graph node limit. All directional slots remain
   * available. Defaults to SHADER_POSITIONAL_LIGHT_SLOTS.
   */
  maxPositionalLights?: number;
  /** Authors indirect lighting for this opaque surface. Transparent variants skip the callback. */
  indirectLighting?: (builder: NodeMaterialBuilder) => IndirectLightingInputs;
  /** Red-channel toon irradiance across the signed incoming light angle. */
  gradientMap?: MaterialTexture;
  /** Shade each triangle using its world-space geometric normal. */
  flatShading?: boolean;
  color?: RGB;
  map?: MaterialTexture;
  specular?: RGB;
  shininess?: number;
  specularMap?: MaterialTexture;
  emissive?: RGB;
  emissiveMap?: MaterialTexture;
  /** Native cubemap or equirectangular image. Scene lighting does not supply a classic material map. */
  environmentMap?: MaterialTexture;
  environmentMode?: "reflection" | "refraction";
  environmentCombine?: "multiply" | "mix" | "add";
  environmentRotation?: Matrix3;
  reflectivity?: number;
  refractionRatio?: number;
  alphaMap?: MaterialTexture;
  alphaCutoff?: number;
  alphaHash?: boolean;
  lightMap?: MaterialTexture;
  lightMapIntensity?: number;
  aoMap?: MaterialTexture;
  aoMapIntensity?: number;
  vertexColors?: boolean;
  /** Independent source stream and homogeneous UV matrix for each sampled map. */
  textureCoordinates?: Partial<
    Record<ClassicMap, { texCoord?: 0 | 1; matrix?: Matrix3 }>
  >;
}

/** Graph expressions shared by a surface lighting model. Directions and positions are world-space. */
export interface LightingSurface {
  /** Linear RGB albedo after the material map and vertex colors. */
  color: ShaderExpression;
  /** Shading normal after normal and bump mapping. */
  normal: ShaderExpression;
  /** Unit vector toward the camera. */
  viewDirection: ShaderExpression;
  /** Shaded fragment's world position. */
  position: ShaderExpression;
}

/** Geometry and emission of a rectangular area light in world space. */
export interface RectAreaLightingFrame {
  /** Center of the emitting rectangle. */
  position: ShaderExpression;
  /** Oriented vector from the center to the positive local X edge. */
  halfWidth: ShaderExpression;
  /** Oriented vector from the center to the positive local Y edge. */
  halfHeight: ShaderExpression;
  /** Emitted linear RGB radiance, before geometric falloff or integration. */
  radiance: ShaderExpression;
}

/** Replaces a classic material's light response. Each hook returns linear RGB outgoing radiance. */
export interface SurfaceLightingModel {
  /** Evaluate one directional, point or spot light. Incident RGB includes attenuation and visibility. */
  direct(
    surface: LightingSurface,
    direction: ShaderExpression,
    incident: ShaderExpression,
  ): ShaderExpression;
  /** Evaluate a rectangle separately from punctual lights. An omitted hook contributes zero. */
  directRectArea?(
    surface: LightingSurface,
    light: RectAreaLightingFrame,
  ): ShaderExpression;
  /** Evaluate accumulated ambient and light-map irradiance, including material occlusion. */
  indirect(
    surface: LightingSurface,
    irradiance: ShaderExpression,
  ): ShaderExpression;
  /** Transform the combined direct and indirect light before material emission and environment blending. */
  finish?(
    surface: LightingSurface,
    outgoing: ShaderExpression,
  ): ShaderExpression;
}

/** Optional graph inputs for classic lighting, plus their authored resources. */
export interface ClassicLightingInputs {
  /** Author the direct and indirect response and optionally transform their sum. */
  lightingModel?: SurfaceLightingModel;
  /** Multiply the selected light's shadow by a scalar visibility or linear RGB transmission. */
  shadow?: { slot: ShaderExpression; visibility: ShaderExpression };
  position?: ShaderExpression;
  normal?: ShaderExpression;
  color?: ShaderExpression;
  opacity?: ShaderExpression;
  emissive?: ShaderExpression;
  specular?: ShaderExpression;
  shininess?: ShaderExpression;
  uniforms?: Readonly<Record<string, number | readonly number[]>>;
  textures?: Readonly<Record<string, MaterialTexture>>;
}
/** Material shininess used by the normalized Blinn–Phong lobe, including the exponent floor. */
export function shaderPhongShininess(
  value: ShaderExpression,
): ShaderExpression {
  return value.max(0.0001);
}

/** Mixes the reflected or refracted environment into lit RGB, preserving the source alpha separately. */
export function shaderBasicEnvironment(
  g: NodeMaterialBuilder,
  result: ShaderExpression,
  options: Pick<
    ClassicLightingOptions,
    "side" | "environmentMode" | "environmentRotation" | "environmentCombine"
  > & { environmentMap: MaterialTexture },
  specularStrength?: ShaderExpression,
  surface?: { normal: ShaderExpression; view: ShaderExpression },
): ShaderExpression {
  if (!surface) {
    const local = g.attribute("position");
    const position = g.output.positionOffset
      ? g.interpolate(local.add(g.output.positionOffset))
      : local;
    const world = g.modelMatrix().multiply(g.vec4(position, 1)).swizzle("xyz");
    const normal = graphWorldSurfaceNormal(
      g,
      position,
      { side: options.side },
      {},
      {},
    );
    const { right, up, w2 } = graphCameraBasis(g);
    const view = right
      .cross(up)
      .mix(
        g.light("cameraPosition").subtract(world),
        g.constant(1e-12).step(w2),
      )
      .normalize();
    surface = { normal, view };
  }
  const { normal, view } = surface;
  const incident = view.negate(),
    ray =
      options.environmentMode === "refraction"
        ? incident.refract(normal, g.uniform("refractionRatio", "float"))
        : incident.reflect(normal);
  const direction = options.environmentRotation
    ? g.constant(Array.from(options.environmentRotation.elements)).multiply(ray)
    : ray;
  const env =
    options.environmentMap.dimension === "cube"
      ? g.sampler("environmentMap", direction, "cube")
      : g.sampler(
          "environmentMap",
          g.vec2(
            direction
              .swizzle("z")
              .atan2(direction.swizzle("x"))
              .multiply(0.5 / Math.PI)
              .add(0.5),
            g
              .unary("asin", direction.swizzle("y").clamp(-1, 1))
              .multiply(1 / Math.PI)
              .add(0.5),
          ),
        );

  const rgb = env.swizzle("xyz"),
    strength = g
      .uniform("reflectivity", "float")
      .multiply(specularStrength ?? 1);
  return options.environmentCombine === "add"
    ? result.add(rgb.multiply(strength))
    : result.mix(
        options.environmentCombine === "mix" ? rgb : result.multiply(rgb),
        strength,
      );
}

/** Builds a Lambert or Blinn–Phong graph for ambient, directional, point and spot lights. */
export function createClassicLightingMaterial(
  options: ClassicLightingOptions,
  buildInputs?: (builder: NodeMaterialBuilder) => ClassicLightingInputs,
): NodeMaterial {
  if (
    options.model === "lambert" &&
    options.specularMap &&
    !options.environmentMap
  )
    throw new RangeError(
      "A specular map requires Phong lighting or an environment map.",
    );
  const count = options.maxPositionalLights ?? SHADER_POSITIONAL_LIGHT_SLOTS;
  if (
    !Number.isInteger(count) ||
    count < 0 ||
    count > SHADER_POSITIONAL_LIGHT_SLOTS
  )
    throw new RangeError("Invalid positional light slot count.");
  return buildLighting(options, options, buildInputs);
}

/** Creates a surface material for directional, point and spot illumination. */
export function createSubsurfaceMaterial(
  options: SubsurfaceMaterialOptions = {},
): NodeMaterial {
  return buildLighting(options);
}

function buildLighting(
  options: SubsurfaceMaterialOptions,
  classic?: ClassicLightingOptions,
  buildInputs?: (builder: NodeMaterialBuilder) => ClassicLightingInputs,
): NodeMaterial {
  const {
    color = [1, 1, 1],
    specular = [0.00560539, 0.00560539, 0.00560539],
    shininess = 30,
    map,
    thicknessMap,
    thicknessColor = [1, 1, 1],
    thicknessDistortion = 0.1,
    thicknessAmbient = 0,
    thicknessAttenuation = 0.1,
    thicknessPower = 2,
    thicknessScale = 10,
    ...state
  } = options;
  const g = new NodeMaterialBuilder();
  const inputs = buildInputs?.(g);
  const opaque =
    classic &&
    !classic.transparent &&
    !classic.alphaToCoverage &&
    (!classic.blendMode ||
      classic.blendMode === "source-over" ||
      classic.blendMode === "normal");
  if (
    classic &&
    (classic.alphaCutoff || classic.alphaHash || (inputs && opaque))
  )
    g.alphaDiscard = {
      cutoff: classic.alphaCutoff,
      hash: classic.alphaHash,
      smooth: classic.alphaToCoverage,
      ...(inputs && { discardEqual: true }),
      opaque,
    };
  const alphaMap =
    inputs?.opacity ||
    (inputs && opaque && !classic?.alphaCutoff && !classic?.alphaHash)
      ? undefined
      : classic?.alphaMap;
  const zero = g.constant(0),
    one = g.constant(1),
    two = g.constant(2),
    epsilon = g.constant(1e-8);
  const four = g.constant(4),
    minDenominator = g.constant(0.01),
    schlickA = g.constant(-5.55473),
    schlickB = g.constant(6.98316);
  const unit = (v: ShaderExpression) => v.divide(v.length().max(epsilon));
  const model = g.modelMatrix(),
    vp = g.viewProjection().transpose();
  const xyz = (
    m: ShaderExpression,
    x: number,
    y: number,
    z: number,
    w: number,
  ) => m.multiply(g.constant([x, y, z, w])).swizzle("xyz");
  const a = xyz(model, 1, 0, 0, 0),
    b = xyz(model, 0, 1, 0, 0),
    c = xyz(model, 0, 0, 1, 0),
    bc = b.cross(c);
  function worldNormal(n: ShaderExpression) {
    return unit(
      bc
        .multiply(n.swizzle("x"))
        .add(c.cross(a).multiply(n.swizzle("y")))
        .add(a.cross(b).multiply(n.swizzle("z"))),
    ).multiply(g.unary("sign", a.dot(bc)));
  }
  const face =
    classic?.side === "back"
      ? g.constant(-1)
      : classic?.side === "double"
        ? g.faceDirection()
        : one;
  const displacementTextures: Record<string, MaterialTexture> = {};
  const displacementUniforms: Record<string, readonly number[]> = {};
  if (inputs?.position && classic?.displacementMap)
    throw new RangeError(
      "An authored position cannot also use a displacement map.",
    );
  let localPosition = classic?.displacementMap
    ? graphDisplacedPosition(
        g,
        classic,
        displacementTextures,
        displacementUniforms,
      )
    : g.attribute("position");
  if (inputs?.position) {
    g.output.positionOffset = inputs.position.subtract(localPosition);
    localPosition = g.interpolate(inputs.position);
  }
  const position = model.multiply(g.vec4(localPosition, one)).swizzle("xyz");
  let normal = classic?.flatShading
    ? unit(position.dFdx().cross(position.dFdy()))
    : worldNormal(g.attribute("normal")).multiply(face);
  const view = unit(
    xyz(vp, 1, 0, 0, 0)
      .cross(xyz(vp, 0, 1, 0, 0))
      .mix(
        g.light("cameraPosition").subtract(position),
        epsilon.step(xyz(vp, 0, 0, 0, 1).length()),
      ),
  );
  const albedo = inputs?.color?.swizzle("xyz") ?? g.uniform("color", "vec3");
  function coordinates(slot: ClassicMap) {
    const transform = classic?.textureCoordinates?.[slot];
    const uv = transform?.texCoord === 1 ? g.attribute("uv1") : g.uv();
    if (!transform?.matrix) return uv;
    const projected = g
      .constant(Array.from(transform.matrix.elements))
      .multiply(g.vec3(uv, one));
    return projected.swizzle("xy");
  }
  const sample = (slot: ClassicMap) => g.sampler(slot, coordinates(slot));
  if (inputs?.normal) {
    const { right, up } = graphCameraBasis(g);
    const n = inputs.normal;
    normal = right
      .multiply(n.swizzle("x"))
      .add(up.multiply(n.swizzle("y")))
      .add(right.cross(up).multiply(n.swizzle("z")));
  } else if (classic?.normalMap || classic?.bumpMap)
    normal = graphSurfaceNormal(
      g,
      classic,
      position,
      normal,
      face,
      coordinates,
      worldNormal,
    );
  const texel = map && !inputs?.color ? sample("map") : undefined;
  const vertex = classic?.vertexColors ? g.attribute("color") : undefined;
  const base = vertex ? albedo.multiply(vertex.swizzle("xyz")) : albedo;
  const surfaceColor = texel ? base.multiply(texel.swizzle("xyz")) : base;
  const diffuse = surfaceColor.multiply(1 / Math.PI);
  const lightingModel = inputs?.lightingModel;
  const zeroResponse = lightingModel ? g.constant([0, 0, 0]) : zero;
  const shadingSurface: LightingSurface = {
    color: surfaceColor,
    normal,
    viewDirection: view,
    position,
  };
  function rgb(value: ShaderExpression) {
    if (g.typeOf(value) !== "vec3")
      throw new RangeError(
        "A surface lighting model must return linear RGB (vec3).",
      );
    return value;
  }
  const tint = g.uniform("thicknessColor", "vec3");
  const thickness = (
    thicknessMap ? tint.multiply(g.sampler("thicknessMap").swizzle("x")) : tint
  ).multiply(g.uniform("thicknessAttenuation", "float"));
  const distorted = normal.multiply(g.uniform("thicknessDistortion", "float"));
  const power = g.uniform("thicknessPower", "float"),
    scale = g.uniform("thicknessScale", "float"),
    ambient = g.uniform("thicknessAmbient", "float");
  const gloss = shaderPhongShininess(
      inputs?.shininess ?? g.uniform("shininess", "float"),
    ),
    f0 = inputs?.specular ?? g.uniform("specular", "vec3"),
    f90 = g.constant([1, 1, 1]).subtract(f0);
  const normalization = gloss
    .multiply(0.5)
    .add(one)
    .multiply(0.25 / Math.PI);
  const specularStrength = classic?.specularMap
    ? sample("specularMap").swizzle("x")
    : undefined;
  function direct(l: ShaderExpression, radiance: ShaderExpression) {
    if (lightingModel) {
      const outgoing = rgb(
        lightingModel.direct(shadingSurface, l, radiance.multiply(Math.PI)),
      );
      return radiance
        .lengthSq()
        .compare(">", zero)
        .choose(outgoing, zeroResponse);
    }
    if (classic?.model === "toon") {
      const u = normal.dot(l).multiply(0.5).add(0.5);
      const width = u.fwidth().multiply(0.5).max(1e-6);
      const edge = g.constant(0.7);
      const response = classic.gradientMap
        ? g.sampler("gradientMap", g.vec2(u, 0)).swizzle("x")
        : edge.mix(one, u.smoothstep(edge.subtract(width), edge.add(width)));
      return diffuse.multiply(response).multiply(radiance);
    }
    const irradiance = normal.dot(l).saturate();
    if (classic?.model === "lambert")
      return diffuse.multiply(irradiance).multiply(radiance);
    const half = unit(l.add(view)),
      vh = view.dot(half).saturate();
    const fresnel = f0.add(
      f90.multiply(
        two.pow(vh.multiply(schlickA).subtract(schlickB).multiply(vh)),
      ),
    );
    let highlight = fresnel
      .multiply(normalization)
      .multiply(normal.dot(half).saturate().pow(gloss));
    if (specularStrength) highlight = highlight.multiply(specularStrength);
    const surface = diffuse.add(highlight).multiply(irradiance);
    if (classic) return surface.multiply(radiance);
    const backlight = view
      .dot(unit(l.add(distorted)).negate())
      .saturate()
      .pow(power)
      .multiply(scale)
      .add(ambient);
    return surface.add(thickness.multiply(backlight)).multiply(radiance);
  }
  let indirect = g.light("ambient");
  if (classic?.hemisphereLighting) {
    // Each hemisphere is a constant plus a linear function of the final
    // world normal. One coefficient set represents any number of lights.
    indirect = indirect
      .add(g.uniform("hemisphereConstant", "vec3"))
      .add(g.uniform("hemisphereY", "vec3").multiply(normal.swizzle("y")))
      .add(g.uniform("hemisphereZ", "vec3").multiply(normal.swizzle("z")))
      .add(g.uniform("hemisphereX", "vec3").multiply(normal.swizzle("x")));
  }
  if (classic?.lightMap)
    indirect = indirect.add(
      sample("lightMap")
        .swizzle("xyz")
        .multiply(g.uniform("lightMapIntensity", "float"))
        .multiply(1 / Math.PI),
    );
  if (classic?.indirectLighting && !classic.transparent) {
    const { visibility, irradiance } = classic.indirectLighting(g);
    if (g.typeOf(visibility) !== "float")
      throw new RangeError("Indirect lighting visibility must be a float.");
    if (irradiance === undefined) {
      indirect = indirect.multiply(visibility);
    } else {
      if (g.typeOf(irradiance) !== "vec3")
        throw new RangeError("Indirect lighting irradiance must be a vec3.");
      // GI already includes its own visibility; material AO below still affects both terms.
      indirect = indirect
        .multiply(visibility.max(0.001))
        .add(irradiance.multiply(1 / Math.PI));
    }
  }
  if (classic?.aoMap)
    indirect = indirect.multiply(
      one.add(
        sample("aoMap")
          .swizzle("x")
          .subtract(one)
          .multiply(g.uniform("aoMapIntensity", "float")),
      ),
    );
  const shadow = inputs?.shadow;
  if (shadow) {
    if (
      g.typeOf(shadow.slot) !== "float" ||
      !["float", "vec3"].includes(g.typeOf(shadow.visibility))
    )
      throw new RangeError(
        "An authored light shadow requires a scalar light slot and scalar or RGB visibility.",
      );
  }
  function visibility(slot: number, original: ShaderExpression) {
    if (!shadow) return original;
    const filter = shadow.visibility
      .subtract(1)
      .multiply(shadow.slot.compare("==", slot))
      .add(1);
    return original.multiply(filter);
  }
  const ambientResponse = lightingModel
    ? zeroResponse
    : diffuse.multiply(indirect);
  let result = ambientResponse.add(
    direct(
      g.light("directionalDirection").negate(),
      g
        .light("directionalColor")
        .multiply(visibility(0, g.directionalShadow(position, normal))),
    ),
  );
  function packedShadow(i: number, radiance: ShaderExpression) {
    return shadow || lightingModel
      ? radiance.multiply(
          visibility(i + 1, g.lightShadow(i + 1, position, normal)),
        )
      : radiance;
  }
  const positional =
    classic?.maxPositionalLights ?? SHADER_POSITIONAL_LIGHT_SLOTS;
  for (let i = 0; i < SHADER_LIGHT_SLOTS; i++) {
    if (i >= positional && i < SHADER_POSITIONAL_LIGHT_SLOTS) continue;
    const idx = g.constant(i);
    if (i >= SHADER_POSITIONAL_LIGHT_SLOTS) {
      // The collector reserves these tail slots for extra directionals; they have no positional falloff.
      result = result.add(
        direct(
          g.light("punctualDirection", idx).negate(),
          packedShadow(i, g.light("punctualColor", idx)),
        ),
      );
      continue;
    }
    const params = g.light("punctualParams", idx),
      kind = params.swizzle("w"),
      range = params.swizzle("x");
    const axis = g.light("punctualDirection", idx),
      center = g.light("punctualPosition", idx),
      delta = center.subtract(position);
    const distance = delta.length(),
      local = delta.divide(distance.add(distance.compare("==", zero)));
    const directional = kind.compare("==", two),
      l = local.mix(axis.negate(), directional);
    const unlimited = range.compare("==", zero);
    const cutoff = one
      .subtract(distance.divide(range.add(unlimited)).pow(four))
      .saturate();
    const decay = g.light("punctualDecay", idx);
    // At zero exponent the denominator is one, even if the light touches the surface.
    const powerBase = distance.max(decay.compare("==", zero));
    const attenuation = cutoff
      .multiply(cutoff)
      .mix(one, unlimited)
      .divide(powerBase.pow(decay).max(minDenominator));
    const falloff = attenuation.mix(one, directional);
    // Rectangle lights use a separate area-light model and have negative kind.
    const emitted = g.light("punctualColor", idx);
    const radiance = emitted
      .multiply(g.lightProfile(idx, position))
      .multiply(falloff.multiply(zero.step(kind)));
    result = result.add(direct(l, packedShadow(i, radiance)));
    if (lightingModel?.directRectArea) {
      const area = rgb(
        lightingModel.directRectArea(shadingSurface, {
          position: center,
          halfWidth: axis,
          halfHeight: params.swizzle("xyz"),
          radiance: emitted,
        }),
      );
      result = result.add(
        kind
          .compare("<", zero)
          .multiply(emitted.lengthSq().compare(">", zero))
          .choose(area, zeroResponse),
      );
    }
  }
  if (classic) {
    // Scene lights are packed in native diffuse units (Three intensity / π).
    if (!lightingModel) result = result.multiply(Math.PI);
    else {
      result = result.add(
        rgb(lightingModel.indirect(shadingSurface, indirect.multiply(Math.PI))),
      );
      if (lightingModel.finish)
        result = rgb(lightingModel.finish(shadingSurface, result));
    }
    const emission = inputs?.emissive ?? g.uniform("emissive", "vec3");
    result = result.add(
      classic.emissiveMap && !inputs?.emissive
        ? emission.multiply(sample("emissiveMap").swizzle("xyz"))
        : emission,
    );
    if (classic.environmentMap)
      result = shaderBasicEnvironment(
        g,
        result,
        { ...classic, environmentMap: classic.environmentMap },
        specularStrength,
        { normal, view },
      );
  }
  let alpha = inputs?.color?.swizzle("w") ?? texel?.swizzle("w") ?? one;
  if (inputs?.opacity) alpha = alpha.multiply(inputs.opacity);
  if (vertex) alpha = alpha.multiply(vertex.swizzle("w"));
  if (alphaMap) alpha = alpha.multiply(sample("alphaMap").swizzle("y"));
  g.output.color = g.vec4(result, alpha);
  const materialOptions: NodeMaterialOptions = {
    ...state,
    opacity: inputs?.opacity ? 1 : state.opacity,
    uniforms: classic
      ? {
          ...inputs?.uniforms,
          ...displacementUniforms,
          ...(!inputs?.color && { color }),
          ...(!inputs?.emissive && { emissive: classic.emissive ?? [0, 0, 0] }),
          ...(classic.lightMap && {
            lightMapIntensity: classic.lightMapIntensity ?? 1,
          }),
          ...(classic.aoMap && { aoMapIntensity: classic.aoMapIntensity ?? 1 }),
          ...(!inputs?.normal &&
            classic.normalMap &&
            classic.normalSpace !== "object" && {
              normalScale: classic.normalScale ?? [1, 1],
            }),
          ...(!inputs?.normal &&
            classic.bumpMap &&
            !classic.normalMap && { bumpScale: classic.bumpScale ?? 1 }),
          ...(classic.environmentMap && {
            reflectivity: classic.reflectivity ?? 1,
            ...(classic.environmentMode === "refraction" && {
              refractionRatio: classic.refractionRatio ?? 0.98,
            }),
          }),
          ...(classic.model === "phong" && !inputs?.specular && { specular }),
          ...(classic.model === "phong" && !inputs?.shininess && { shininess }),
        }
      : {
          color,
          specular,
          shininess,
          thicknessColor,
          thicknessDistortion,
          thicknessAmbient,
          thicknessAttenuation,
          thicknessPower,
          thicknessScale,
        },
    textures: {
      ...inputs?.textures,
      ...displacementTextures,
      ...(classic?.model === "toon" &&
        classic.gradientMap && { gradientMap: classic.gradientMap }),
      ...(map && !inputs?.color && { map }),
      ...(classic?.environmentMap && {
        environmentMap: classic.environmentMap,
      }),
      ...(alphaMap && { alphaMap }),
      ...(!inputs?.normal &&
        classic?.normalMap && { normalMap: classic.normalMap }),
      ...(!inputs?.normal &&
        classic?.bumpMap &&
        !classic.normalMap && { bumpMap: classic.bumpMap }),
      ...(classic?.lightMap && { lightMap: classic.lightMap }),
      ...(classic?.aoMap && { aoMap: classic.aoMap }),
      ...(thicknessMap && { thicknessMap }),
      ...(classic?.specularMap && { specularMap: classic.specularMap }),
      ...(classic?.emissiveMap &&
        !inputs?.emissive && { emissiveMap: classic.emissiveMap }),
    },
  };
  if (!lightingModel) {
    const material = g.build(materialOptions);
    if (classic?.model === "toon") registerToonShaderMaterial(material);
    return material;
  }

  // A custom response can ignore colors, maps or Phong inputs. Keep checking explicitly
  // authored resources, then seed only the classic inputs the resulting graph reaches.
  const material = g.build({
    ...materialOptions,
    uniforms: inputs?.uniforms,
    textures: inputs?.textures,
  });
  for (const { name } of material.reflection.uniforms) {
    const value = materialOptions.uniforms?.[name];
    if (value !== undefined) material.setUniform(name, value);
  }
  for (const { name } of material.reflection.textures) {
    const value = materialOptions.textures?.[name];
    if (value !== undefined) material.setTexture(name, value);
  }
  return material;
}
