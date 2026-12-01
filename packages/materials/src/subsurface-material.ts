import {
  graphSurfaceNormal,
  type SurfaceNormalMaps,
} from "./graph-surface-normal.js";
import type { Matrix3 } from "@fourjs/math";
import type { MaterialOptions } from "./material.js";
import type { MaterialTexture } from "./texture.js";
import type { NodeMaterial } from "./node-material.js";
import {
  graphCameraBasis,
  NodeMaterialBuilder,
  type ShaderExpression,
} from "./node-material-builder.js";
import { SHADER_LIGHT_SLOTS } from "./shader-graph.js";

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
  extends MaterialOptions, SurfaceNormalMaps {
  model: "lambert" | "phong" | "toon";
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

/** Optional graph inputs for classic lighting, plus their authored resources. */
export interface ClassicLightingInputs {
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
  const three = g.constant(3),
    four = g.constant(4),
    minSquared = g.constant(0.01),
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
  let localPosition = g.attribute("position");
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
  const diffuse = (texel ? base.multiply(texel.swizzle("xyz")) : base).multiply(
    1 / Math.PI,
  );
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
  let result = diffuse
    .multiply(indirect)
    .add(
      direct(
        g.light("directionalDirection").negate(),
        g
          .light("directionalColor")
          .multiply(visibility(0, g.directionalShadow(position, normal))),
      ),
    );
  for (let i = 0; i < SHADER_LIGHT_SLOTS; i++) {
    const idx = g.constant(i),
      params = g.light("punctualParams", idx),
      kind = params.swizzle("w"),
      range = params.swizzle("x");
    const axis = g.light("punctualDirection", idx),
      delta = g.light("punctualPosition", idx).subtract(position);
    const distance = delta.length().max(epsilon),
      local = delta.divide(distance);
    const directional = two.step(kind),
      l = local.mix(axis.negate(), directional);
    const cutoff = one
      .subtract(distance.divide(range.max(epsilon)).pow(four))
      .saturate();
    const attenuation = one
      .mix(cutoff.multiply(cutoff), epsilon.step(range))
      .divide(distance.multiply(distance).max(minSquared));
    const cone = axis
      .dot(local.negate())
      .subtract(params.swizzle("y"))
      .multiply(params.swizzle("z"))
      .saturate();
    const softCone = cone
      .multiply(cone)
      .multiply(three.subtract(two.multiply(cone)));
    const falloff = attenuation
      .multiply(one.mix(softCone, one.step(kind)))
      .mix(one, directional);
    // Rectangle lights use a separate area-light model and have negative kind.
    const radiance = g
      .light("punctualColor", idx)
      .multiply(falloff.multiply(zero.step(kind)));
    result = result.add(
      direct(
        l,
        shadow
          ? radiance.multiply(
              visibility(i + 1, g.lightShadow(i + 1, position, normal)),
            )
          : radiance,
      ),
    );
  }
  if (classic) {
    // Scene lights are packed in native diffuse units (Three intensity / π).
    result = result.multiply(Math.PI);
    const emission = inputs?.emissive ?? g.uniform("emissive", "vec3");
    result = result.add(
      classic.emissiveMap && !inputs?.emissive
        ? emission.multiply(sample("emissiveMap").swizzle("xyz"))
        : emission,
    );
    if (classic.environmentMap) {
      const incident = view.negate(),
        ray =
          classic.environmentMode === "refraction"
            ? incident.refract(normal, g.uniform("refractionRatio", "float"))
            : incident.reflect(normal);
      const direction = classic.environmentRotation
        ? g
            .constant(Array.from(classic.environmentRotation.elements))
            .multiply(ray)
        : ray;
      const env =
        classic.environmentMap.dimension === "cube"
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
          .multiply(specularStrength ?? one);
      if (classic.environmentCombine === "add")
        result = result.add(rgb.multiply(strength));
      else
        result = result.mix(
          classic.environmentCombine === "mix" ? rgb : result.multiply(rgb),
          strength,
        );
    }
  }
  let alpha = inputs?.color?.swizzle("w") ?? texel?.swizzle("w") ?? one;
  if (inputs?.opacity) alpha = alpha.multiply(inputs.opacity);
  if (vertex) alpha = alpha.multiply(vertex.swizzle("w"));
  if (alphaMap) alpha = alpha.multiply(sample("alphaMap").swizzle("y"));
  g.output.color = g.vec4(result, alpha);
  return g.build({
    ...state,
    opacity: inputs?.opacity ? 1 : state.opacity,
    uniforms: classic
      ? {
          ...inputs?.uniforms,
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
  });
}
