/**
 * `StandardMaterial` (§59) — the metallic-roughness workflow, at the tier this
 * engine can honestly shade today.
 *
 * §59 is one sentence and one constructor:
 *
 * ```ts
 * const material = new Four.StandardMaterial({
 *     baseColor: "#a0a0a0",
 *     roughness: 0.6,
 *     metalness: 0.1,
 *     normalMap,
 *     occlusionMap,
 *     emissive: "#000000"
 * });
 * ```
 *
 * — *"StandardMaterial shall implement a metallic-roughness workflow compatible
 * with glTF conventions"* — plus a list of later physical extensions
 * (clearcoat, transmission, IOR, sheen, anisotropy, subsurface, iridescence)
 * that §57 puts on `PhysicalMaterial` above this class.
 *
 * ## What ships, and what is staged with the reason (R-13, 2026-08-08)
 *
 * | §59 names            | here                                            |
 * | -------------------- | ----------------------------------------------- |
 * | `baseColor`          | {@link StandardMaterial.baseColor} (+ optional {@link StandardMaterial.map}) |
 * | `metalness`          | {@link StandardMaterial.metalness} (+ optional packed {@link StandardMaterial.metalRoughnessMap}) |
 * | `roughness`          | {@link StandardMaterial.roughness} (+ the same packed map) |
 * | `emissive`           | {@link StandardMaterial.emissive} (+ optional {@link StandardMaterial.emissiveMap}) |
 * | `normalMap`          | WebGL tangent-space map using a derivative tangent frame |
 * | `occlusionMap`       | WebGL red-channel ambient occlusion |
 *
 * Normal and occlusion textures use linear data, and the geometry's first UV
 * set. Degenerate UVs preserve the geometric normal. Occlusion affects only
 * indirect diffuse lighting; direct lights and emission remain unoccluded.
 * The normal, occlusion and emissive textures sample on both WebGL 2 and
 * WebGPU (the latter through a widened surface bind group).
 *
 * §59's seven physical extensions are `PhysicalMaterial`'s (§57's family puts it
 * above this class) and are not sketched here.
 *
 * ## The BRDF tier, stated (§59, §68)
 *
 * The shading model is real metallic-roughness — Cook-Torrance with a GGX
 * (Trowbridge-Reitz) normal distribution, a height-correlated Smith visibility
 * term, and a Schlick Fresnel over `F0 = mix(dielectricReflectance, baseColor, metalness)` —
 * evaluated against the **one** directional light and the scene ambient term
 * §68's MVP tier collects (`@fourjs/render`'s `lights.ts`). One light is not a
 * limitation of this material: multi-light needs §68's uniform arrays or its
 * clustered path, staged where `@fourjs/scene`'s `light.ts` records it. A
 * Lambert-versus-GGX difference under one light is still the difference between
 * a plastic and a metal, which is what §59 is for.
 *
 * There is **no image-based lighting**, so a fully metallic surface has nothing
 * to reflect: metals carry no diffuse lobe, and with no environment the ambient
 * term contributes nothing to them. `metalness: 1` under ambient light alone
 * therefore renders black. That is the physically honest answer rather than a
 * bug, and §68's "environment lighting; image-based lighting" is what changes
 * it.
 *
 * ## Colour space (§60a) — the same linear working space `LitMaterial` uses
 *
 * **Superseded 2026-08-08 by R-15.** This block used to read "no colour space
 * attached … tagging a space here would pin half of R-15's design by accident",
 * and that deferral is now resolved rather than still open: §60a's working-space
 * policy is written down (`@fourjs/math`'s `color.ts` module header), and it says
 * these numbers **are linear-light**. Nothing about the values changed — the
 * BRDF multiplied them as linear before the policy existed and multiplies them
 * as linear now — but the space is no longer *untagged*: it is named, and the
 * one thing it was waiting for, an encode on the way out, exists as
 * `@fourjs/render`'s `OutputTransformEffect`.
 *
 * What is unchanged, and stays: no per-material colour-space field. §60a puts
 * its metadata on *resources* — textures (§77) and render targets (§63) — and a
 * material colour is a working-space value by definition, so a tag here would
 * have exactly one legal value. Values outside 0…1 still pass through rather
 * than clamp (the WP-3.3 decision `UnlitMaterial` records), which is how an HDR
 * emissive is authored; non-finite values are still rejected (§85).
 *
 * The match with `LitMaterial` is deliberate, not an oversight: the standard and
 * lit pipelines write straight (non-premultiplied) alpha into the same
 * framebuffer, so the two families **compose in one scene** — a
 * `StandardMaterial` sphere beside a `LitMaterial` floor is shaded in one space
 * and blended by one rule. R-15 moved both at once, as this block promised:
 * neither family encodes its own output, because §60a makes the transform the
 * *final render-graph pass*, not a per-material step.
 *
 * Render into a linear HDR target to preserve highlights for §60a's final
 * output-transform pass. The pass applies exposure, tone mapping and sRGB encoding.
 *
 * ## Putting one on a node (§49)
 *
 * `new Renderable(geometry, new StandardMaterial())` infers
 * `Renderable<StandardMaterial>` and needs nothing said. A variable *annotated*
 * as a bare `Renderable` is a different thing: that type parameter defaults to
 * `@fourjs/render`'s `SurfaceMaterial`, deliberately still `UnlitMaterial |
 * LitMaterial`, and §59's member is not in it. Widening that union would take
 * `color` and `setColor` off every ordinary renderable's material — the exact
 * argument `renderable.ts` records for keeping `SpriteMaterial` out of it, and
 * it applies unchanged to a base colour. Name the parameter
 * (`Renderable<StandardMaterial>`, or `Renderable<Material>` for a node whose
 * material is swapped between families) and nothing else changes: the render
 * list picks the pipeline off the material's own `kind`, never off the node's
 * type (R-13, 2026-08-08).
 *
 * ## CSS colour strings (§59's own example, R-15, 2026-08-08)
 *
 * `baseColor: "#a0a0a0"` still does not compile against this class — but the
 * parser it needs now exists, and the reason the option is not widened is a
 * spec citation rather than an absence:
 *
 * ```ts
 * const baseColor: ColorRGBA = [0, 0, 0, 1];
 * srgbToLinearRGBA(parseColor("#a0a0a0"), baseColor);   // @fourjs/math
 * new StandardMaterial({ baseColor });                  // §59's example, today
 * ```
 *
 * §60a says a CSS string denotes an **sRGB** value and the pipeline is
 * linear-light, so a string can never be assigned to a working-space slot
 * without the decode above. §101's shipped-name mapping then settles where the
 * decode lives: "Colors are linear RGBA arrays in 0..1 (§60a), **not CSS
 * strings**". Widening these options to `ColorRGBA | string` contradicts that
 * row, so R-15 left it to the owner and shipped the two functions that make the
 * conversion one line (recorded 2026-08-08).
 */

import type { ColorRGB, ColorRGBA } from "@fourjs/math";

import { FactorMap } from "./factor-map.js";
import { Material, type MaterialOptions } from "./material.js";
import {
  STANDARD_TEXTURE_SLOTS,
  writeTextureUvTransform,
  type StandardTextureSlot,
  type StandardTextureTransforms,
  type TextureUvTransform,
} from "./texture-uv-transform.js";
import type { MaterialTexture } from "./texture.js";

/**
 * Straight RGB, each component nominally in 0…1 — `@fourjs/math`'s
 * {@link ColorRGB}, re-exported beside `UnlitMaterial`'s `ColorRGBA` (hoisted
 * 2026-08-08 by R-15's colour packet).
 *
 * The type {@link StandardMaterial.emissive} carries, and the type §68's light
 * colours carry: the colours with no opacity of their own.
 */
export type { ColorRGB } from "@fourjs/math";

/**
 * Construction arguments of {@link StandardMaterial} — §59's own parameters,
 * plus §57's shared render state from {@link MaterialOptions}.
 */
export interface StandardMaterialOptions extends MaterialOptions {
  /** Optional UV transforms owned by individual texture slots on this material. */
  textureTransforms?: StandardTextureTransforms;

  /**
   * Initial {@link StandardMaterial.baseColor}, copied into the material's own
   * array. Defaults to opaque white `[1, 1, 1, 1]`, so an untinted surface
   * shows the lighting and the base colour map alone.
   */
  baseColor?: readonly [number, number, number, number];

  /**
   * Initial {@link StandardMaterial.map} — the base colour (albedo) texture
   * sampled with the geometry's `uvs` (§53, §77). Defaults to `null`.
   */
  map?: MaterialTexture | null;

  /**
   * Initial {@link StandardMaterial.metalRoughnessMap} — glTF's packed
   * metallic-roughness texture (G = roughness, B = metalness). Defaults to
   * `null`.
   */
  metalRoughnessMap?: MaterialTexture | null;
  /** Independent green-channel roughness and blue-channel metalness data textures. */
  roughnessMap?: MaterialTexture | null;
  metalnessMap?: MaterialTexture | null;

  /**
   * Initial {@link StandardMaterial.emissiveMap} — glTF's emissive texture
   * (sRGB, multiplied by {@link StandardMaterial.emissive}). Defaults to
   * `null`.
   */
  emissiveMap?: MaterialTexture | null;

  /** Discard fragments below this alpha and write opaque alpha for survivors. Null disables masking. */
  alphaCutoff?: number | null;
  /** Stochastically discard fragments using an object-space hash of their coverage. */
  alphaHash?: boolean;

  /** Multiply base RGBA by the geometry colour stream when present. Defaults to false. */
  vertexColors?: boolean;
  /** Render base texture × vertex color × base color without lighting or emission. */
  unlit?: boolean;

  /** Linear tangent-space normal texture (WebGL); defaults to null. */
  normalMap?: MaterialTexture | null;

  /** Linear red-channel ambient occlusion texture (WebGL); defaults to null. */
  occlusionMap?: MaterialTexture | null;
  /** Baked RGB incident diffuse irradiance, in linear working-space units. */
  lightMap?: MaterialTexture | null;
  /** Multiplier on baked irradiance, defaulting to one. */
  lightMapIntensity?: number;
  /** Authored UV stream for the light map, defaulting to primary UVs. */
  lightMapChannel?: 0 | 1;

  /** Tangent-space normal XY scale; defaults to 1. */
  normalScale?: number;
  /** Independent tangent-space Y scale before the texture handedness correction. */
  normalScaleY?: number;
  /** Invert the normal texture’s green component for a downward-V tangent basis. */
  clearcoatNormalMapFlipY?: boolean;
  /** Invert the normal texture’s green component for a downward-V tangent basis. */
  normalMapFlipY?: boolean;
  /** Interpret the red channel of the normal texture as a scalar height field. */
  heightMapped?: boolean;
  /** Derive geometric face normals at each fragment. Defaults to smooth vertex shading. */
  flatShading?: boolean;
  /** Signed XY scale of the coat normal, defaulting to one. */
  clearcoatNormalScale?: number;
  /** Independent tangent-space Y scale before the texture handedness correction. */
  clearcoatNormalScaleY?: number;

  /** Ambient occlusion strength; nominally 0–1, defaults to 1. */
  occlusionStrength?: number;

  /**
   * Initial {@link StandardMaterial.metalness}; defaults to `0` (a dielectric).
   */
  metalness?: number;

  /**
   * Initial {@link StandardMaterial.roughness}; defaults to `1` (fully rough).
   */
  roughness?: number;

  /** Index of refraction of the dielectric surface. Defaults to 1.5; zero denotes the glTF infinite-IOR compatibility mode. */
  ior?: number;
  /** Dielectric reflection weight, from zero to one. */
  specularIntensity?: number;
  /** Linear RGB tint of dielectric reflection at normal incidence. */
  specularColor?: readonly [number, number, number];
  /** Multiplies dielectric reflection weight with the sampled alpha channel. */
  specularIntensityMap?: MaterialTexture | null;
  /** Multiplies the dielectric tint with sampled linear RGB. */
  specularColorMap?: MaterialTexture | null;
  /** Linear RGB tint of the fabric sheen layer. Black disables sheen. */
  /** Fraction of the base specular response replaced by thin-film interference. */
  iridescence?: number;
  /** Directional specular stretch in [0,1]. */
  anisotropy?: number;
  /** Counterclockwise angle in the surface tangent plane, in radians. */
  anisotropyRotation?: number;
  /** Linear RG tangent direction and blue strength. */
  anisotropyMap?: MaterialTexture | null;
  /** Reverse the green direction component for textures authored with a downward V axis. */
  anisotropyMapFlipY?: boolean;
  /** Refractive index of the film, starting at one. Defaults to 1.3. */
  iridescenceIOR?: number;
  /** Minimum and maximum film thickness in nanometres. Defaults to [100, 400]. */
  iridescenceThicknessRange?: readonly [number, number];
  /** Linear red-channel factor and green-channel film-thickness textures. */
  iridescenceMap?: MaterialTexture | null;
  iridescenceThicknessMap?: MaterialTexture | null;
  sheenColor?: readonly [number, number, number];
  sheenRoughness?: number;
  sheenColorMap?: MaterialTexture | null;
  sheenRoughnessMap?: MaterialTexture | null;
  /** Fraction of dielectric light transmitted through the surface. */
  transmission?: number;
  /** Fraction of the nonmetallic diffuse lobe that scatters light through the surface. */
  diffuseTransmission?: number;
  /** Linear color of diffuse transmission, independent of reflected albedo. */
  diffuseTransmissionColor?: readonly [number, number, number];
  /** Linear alpha-channel strength and sRGB-authored transmission color. */
  diffuseTransmissionMap?: MaterialTexture | null;
  diffuseTransmissionColorMap?: MaterialTexture | null;
  /** Optical path length through the surface in local scene units. */
  thickness?: number;
  /** Nonnegative chromatic dispersion of transmitted light. Defaults to zero. */
  dispersion?: number;
  /** EON diffuse reflection roughness, from Lambertian zero to fully rough one. */
  diffuseRoughness?: number;
  /** Weight of the specular lobe returning light toward its source. */
  retroreflectivity?: number;
  /** Linear red-channel diffuse roughness multiplier. */
  diffuseRoughnessMap?: MaterialTexture | null;
  /** Green-channel multiplier for thickness, in linear space. */
  thicknessMap?: MaterialTexture | null;
  /** Linear RGB remaining after one attenuation distance. */
  attenuationColor?: readonly [number, number, number];
  /** World-space reference distance for absorption. Defaults to infinity. */
  attenuationDistance?: number;
  /** Linear red-channel multiplier for transmission. */
  transmissionMap?: MaterialTexture | null;
  /** Linear red-channel multiplier for coat strength. */
  clearcoatMap?: MaterialTexture | null;
  /** Linear green-channel multiplier for coat roughness. */
  clearcoatRoughnessMap?: MaterialTexture | null;
  /** Independent linear tangent-space normal for the coat. */
  clearcoatNormalMap?: MaterialTexture | null;
  /** Strength of the dielectric clearcoat layer, from zero to one. */
  clearcoat?: number;
  /** Perceptual roughness of the clearcoat reflection, from zero to one. */
  clearcoatRoughness?: number;

  /**
   * Initial {@link StandardMaterial.emissive}, copied into the material's own
   * array. Defaults to black `[0, 0, 0]` — §59's own example writes
   * `emissive: "#000000"` — so an unlit-from-within surface emits nothing.
   */
  emissive?: readonly [number, number, number];
}

/**
 * The prefix this family member's ids carry. The counter behind it is the
 * family-wide one in `material.ts` — one counter, one prefix per member, so two
 * members can never mint a colliding cache key (§33).
 */
const ID_PREFIX = "standard-material";

/** Rejects non-finite colour components (§85). */
function requireFiniteColor(name: string, value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `Color component ${name} must be finite; got ${String(value)} ` +
        "(§85: NaN and infinite values).",
    );
  }
  return value;
}

/**
 * Rejects a non-finite metallic-roughness scalar (§85).
 *
 * **Finite, not in-range.** Both scalars are documented as 0…1 and are *not*
 * clamped, following the decision `UnlitMaterial` records for colour
 * components: clamping silently rewrites authored data, and a value outside the
 * range is a legible mistake (a surface that shades wrong) rather than a
 * corrupted material. A `NaN` is neither — it propagates into `uniform1f` and
 * paints the surface black with nothing to point at — so that one is rejected
 * where the assignment is still on the stack, exactly as `Material.opacity`
 * rejects it (F14).
 */
function requireFiniteScalar(name: string, value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `StandardMaterial ${name} must be finite; got ${String(value)} ` +
        "(§85: NaN and infinite values).",
    );
  }
  return value;
}

/** Validates the glTF non-negative cutoff, which may exceed one. */
function checkedAlphaCutoff(value: number | null): number | null {
  if (value !== null && (!Number.isFinite(value) || value < 0)) {
    throw new RangeError(
      "StandardMaterial.alphaCutoff must be null or a finite non-negative number.",
    );
  }
  return value;
}

/** Checks the dielectric index before changing material state. */
function validIor(value: number): number {
  if (!Number.isFinite(value) || (value !== 0 && value < 1))
    throw new RangeError(
      "StandardMaterial ior must be zero or finite and at least one.",
    );
  return value;
}

/** Validates the unbounded nonnegative linear dielectric tint. */
function tintComponent(value: number): number {
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError(
      "Dielectric tint components must be finite and nonnegative.",
    );
  return value;
}

/** Validates bounded physical material factors. */
function validAttenuationDistance(value: number): number {
  if (!(value > 0))
    throw new RangeError("Attenuation distance must be positive.");
  return value;
}
function nonnegative(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError(name + " must be finite and nonnegative.");
  return value;
}

function filmIor(value: number): number {
  if (!Number.isFinite(value) || value < 1)
    throw new RangeError("Film IOR must be finite and at least one.");
  return value;
}
function filmThickness(
  range: readonly [number, number],
): readonly [number, number] {
  const [min, max] = range;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min)
    throw new RangeError(
      "Film thickness needs a finite nonnegative minimum and maximum in increasing order.",
    );
  return Object.freeze([min, max] as const);
}

function anisotropyAngle(value: number): number {
  if (!Number.isFinite(value))
    throw new RangeError("Anisotropy rotation must be finite.");
  return value;
}
function physicalFactor(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 1)
    throw new RangeError("Physical material factors must be in [0,1].");
  return value;
}

/**
 * A physically based surface: metallic-roughness, shaded by the scene's lights
 * (§57, §59, §68).
 *
 * ```ts
 * const gold = new StandardMaterial({
 *   baseColor: [1, 0.77, 0.34, 1],
 *   metalness: 1,
 *   roughness: 0.25,
 * });
 * const mesh = new Renderable(sphereGeometry(), gold);
 * ```
 *
 * A `Renderable` carrying one produces a `"standard"` render item and draws
 * through the standard pipeline. Like `LitMaterial` it needs the scene to
 * supply the light: with no directional light it shades from the ambient term
 * alone, and a geometry without a `normals` attribute has no surface to shade
 * against and falls back to that same ambient term (see
 * `@fourjs/render-webgl`'s standard fragment stage).
 *
 * `StandardMaterial` sits **above** `LitMaterial` in §57's family, not
 * beside it: the lit tier is one Lambert lobe times a colour, this one is a
 * diffuse and a specular lobe with a Fresnel between them. The two shade in the
 * same space and blend by the same rule (see the module header), so mixing them
 * in one scene is supported and cheap — the cost of a second surface family is
 * one pipeline switch where the render list changes `kind`.
 *
 * Materials are **shared, not owned by nodes** (§83): any number of
 * `Renderable`s may point at one, and disposing it is the job of whoever
 * created it.
 */
export class StandardMaterial extends Material {
  /** Selects live local-space wood evaluation for the native wood surface. */
  declare readonly liveWood?: true;
  /**
   * Pipeline discriminant (§57, §64, §66 sort key 3) — see `UnlitMaterial.kind`
   * for why this is a literal string rather than an `instanceof`.
   */
  readonly kind = "standard" as const;

  /** Toon surfaces supply a light-response ramp, with null selecting the built-in bands. */
  declare readonly toon?: { gradientMap: MaterialTexture | null };

  /**
   * The surface's base colour — glTF's `baseColorFactor` — as straight RGBA in
   * 0…1; opaque white by default.
   *
   * For a dielectric (`metalness: 0`) this is the diffuse albedo; for a metal
   * (`metalness: 1`) it is the specular reflectance `F0`, and the diffuse lobe
   * vanishes. That single field doing two jobs *is* the metallic-roughness
   * workflow, and it is why §59 names one colour rather than a diffuse and a
   * specular one.
   *
   * The array instance is `readonly` — write *into* it — for the reason
   * `UnlitMaterial.color` documents: a backend may keep a reference to it. Use
   * {@link StandardMaterial.setBaseColor}, or write components directly and
   * call {@link Material.markDirty}.
   */
  readonly baseColor: ColorRGBA;

  /**
   * Light this surface emits regardless of the scene's lights (§59), straight
   * RGB; black `[0, 0, 0]` by default, which is §59's own example value.
   *
   * Added to the shaded result **after** both lobes and unaffected by
   * `metalness`, `roughness`, or the ambient term, so an emissive surface reads
   * the same whatever is lighting it. It does not illuminate anything else —
   * that is §68's environment lighting, and light emitted by geometry needs the
   * global-illumination path §69/§68 stage.
   *
   * Components pass through unclamped (see the module header), which is how an
   * HDR emissive is authored today: `[4, 2, 1]` is a value four times over
   * white, waiting for the tone mapping §60a stages. The array instance is
   * `readonly` for the same reason {@link StandardMaterial.baseColor}'s is.
   *
   * The type is {@link ColorRGB} — `@fourjs/math`'s alias, hoisted there
   * 2026-08-08 by R-15's colour packet exactly as this note asked (the tuple was
   * written out inline until then, because a second own-definition of the name
   * is what the duplicate-symbol gate exists to refuse and `@fourjs/scene`'s copy
   * was unreachable across the frozen §3.1 matrix). `@fourjs/scene`'s `ColorRGB`
   * is now the same declaration, re-exported.
   */
  readonly emissive: ColorRGB;

  #textureTransformRows: Float32Array | null = null;

  #map: MaterialTexture | null;

  #metalRoughnessMap: MaterialTexture | null;
  #roughnessMap: MaterialTexture | null = null;
  #metalnessMap: MaterialTexture | null = null;
  #factorMap: FactorMap | null = null;
  #factorRevision = 0;

  #emissiveMap: MaterialTexture | null;

  #normalMap: MaterialTexture | null;

  #occlusionMap: MaterialTexture | null;
  #lightMap: MaterialTexture | null;
  #lightMapIntensity: number;
  #lightMapChannel: 0 | 1;
  #vertexColors: boolean;
  #unlit: boolean;
  #alphaCutoff: number | null;
  /** Object-space hashed transparency for lit and unlit standard surfaces. */
  alphaHash: boolean;
  #normalScale: number;
  #normalScaleY: number;
  #clearcoatNormalMapFlipY: boolean;
  #normalMapFlipY: boolean;
  #heightMapped: boolean;
  #flatShading: boolean;
  #clearcoatNormalScale: number;
  #clearcoatNormalScaleY: number;
  #occlusionStrength: number;

  #metalness: number;

  #roughness: number;
  readonly sheenColor: ColorRGB;
  #anisotropy: number;
  #anisotropyRotation: number;
  #anisotropyMap: MaterialTexture | null;
  readonly anisotropyMapFlipY: boolean;
  #iridescence: number;
  #iridescenceIOR: number;
  #iridescenceThicknessRange: readonly [number, number];
  #iridescenceMap: MaterialTexture | null;
  #iridescenceThicknessMap: MaterialTexture | null;
  #sheenRoughness: number;
  #sheenColorMap: MaterialTexture | null;
  #sheenRoughnessMap: MaterialTexture | null;
  #transmission: number;
  #diffuseTransmission: number;
  readonly diffuseTransmissionColor: ColorRGB;
  #diffuseTransmissionMap: MaterialTexture | null;
  #diffuseTransmissionColorMap: MaterialTexture | null;
  #thickness: number;
  #dispersion: number;
  #retroreflectivity: number;
  #diffuseRoughness: number;
  #diffuseRoughnessMap: MaterialTexture | null;
  #thicknessMap: MaterialTexture | null;
  readonly attenuationColor: ColorRGB;
  #attenuationDistance: number;
  #transmissionMap: MaterialTexture | null;
  #clearcoat: number;
  #clearcoatRoughness: number;
  #ior: number;
  #specularIntensity: number;
  /** Linear dielectric reflection tint. Mutations take effect on the next draw. */
  readonly specularColor: ColorRGB;
  #specularIntensityMap: MaterialTexture | null;
  #specularColorMap: MaterialTexture | null;
  #clearcoatMap: MaterialTexture | null;
  #clearcoatRoughnessMap: MaterialTexture | null;
  #clearcoatNormalMap: MaterialTexture | null;

  constructor(options: StandardMaterialOptions = {}) {
    super(ID_PREFIX, options);
    const baseColor = options.baseColor;
    this.baseColor =
      baseColor === undefined
        ? [1, 1, 1, 1]
        : [
            requireFiniteColor("red", baseColor[0]),
            requireFiniteColor("green", baseColor[1]),
            requireFiniteColor("blue", baseColor[2]),
            requireFiniteColor("alpha", baseColor[3]),
          ];
    const emissive = options.emissive;
    this.emissive =
      emissive === undefined
        ? [0, 0, 0]
        : [
            requireFiniteColor("emissive red", emissive[0]),
            requireFiniteColor("emissive green", emissive[1]),
            requireFiniteColor("emissive blue", emissive[2]),
          ];
    if (options.textureTransforms !== undefined) {
      for (const slot of [...STANDARD_TEXTURE_SLOTS, "roughnessMap"] as const) {
        const transform = options.textureTransforms[slot];
        if (transform !== undefined) this.setTextureTransform(slot, transform);
      }
    }
    this.#map = options.map ?? null;
    this.#metalRoughnessMap = options.metalRoughnessMap ?? null;
    if (options.roughnessMap || options.metalnessMap) {
      if (this.#metalRoughnessMap)
        throw new RangeError("Choose packed or separate physical factor maps.");
      this.setMetalRoughnessMaps(
        options.roughnessMap ?? null,
        options.metalnessMap ?? null,
      );
    }
    this.#emissiveMap = options.emissiveMap ?? null;
    this.#vertexColors = options.vertexColors ?? false;
    this.#unlit = options.unlit ?? false;
    this.#alphaCutoff =
      options.alphaCutoff === undefined
        ? null
        : checkedAlphaCutoff(options.alphaCutoff);
    this.alphaHash = options.alphaHash ?? false;
    this.#normalMap = options.normalMap ?? null;
    this.#occlusionMap = options.occlusionMap ?? null;
    this.#lightMap = options.lightMap ?? null;
    this.#lightMapIntensity =
      options.lightMapIntensity === undefined
        ? 1
        : requireFiniteScalar("lightMapIntensity", options.lightMapIntensity);
    this.#lightMapChannel =
      options.lightMapChannel === undefined
        ? 0
        : lightMapChannel(options.lightMapChannel);
    this.#heightMapped = options.heightMapped ?? false;
    this.#flatShading = options.flatShading ?? false;
    this.#normalMapFlipY = options.normalMapFlipY ?? false;
    this.#clearcoatNormalMapFlipY = options.clearcoatNormalMapFlipY ?? false;
    this.#normalScale =
      options.normalScale === undefined
        ? 1
        : requireFiniteScalar("normalScale", options.normalScale);
    this.#normalScaleY =
      options.normalScaleY === undefined
        ? this.#normalScale
        : requireFiniteScalar("normalScaleY", options.normalScaleY);
    this.#clearcoatNormalScale =
      options.clearcoatNormalScale === undefined
        ? 1
        : requireFiniteScalar(
            "clearcoatNormalScale",
            options.clearcoatNormalScale,
          );
    this.#clearcoatNormalScaleY =
      options.clearcoatNormalScaleY === undefined
        ? this.#clearcoatNormalScale
        : requireFiniteScalar(
            "clearcoatNormalScaleY",
            options.clearcoatNormalScaleY,
          );
    this.#occlusionStrength =
      options.occlusionStrength === undefined
        ? 1
        : requireFiniteScalar("occlusionStrength", options.occlusionStrength);
    this.#metalness =
      options.metalness === undefined
        ? 0
        : requireFiniteScalar("metalness", options.metalness);
    this.#roughness =
      options.roughness === undefined
        ? 1
        : requireFiniteScalar("roughness", options.roughness);
    this.#anisotropy =
      options.anisotropy === undefined
        ? 0
        : physicalFactor(options.anisotropy);
    this.#anisotropyRotation =
      options.anisotropyRotation === undefined
        ? 0
        : anisotropyAngle(options.anisotropyRotation);
    this.#anisotropyMap = options.anisotropyMap ?? null;
    this.anisotropyMapFlipY = options.anisotropyMapFlipY ?? false;
    this.#iridescence =
      options.iridescence === undefined
        ? 0
        : physicalFactor(options.iridescence);
    this.#iridescenceIOR =
      options.iridescenceIOR === undefined
        ? 1.3
        : filmIor(options.iridescenceIOR);
    this.#iridescenceThicknessRange =
      options.iridescenceThicknessRange === undefined
        ? [100, 400]
        : filmThickness(options.iridescenceThicknessRange);
    this.#iridescenceMap = options.iridescenceMap ?? null;
    this.#iridescenceThicknessMap = options.iridescenceThicknessMap ?? null;
    const sheen = options.sheenColor;
    this.sheenColor =
      sheen === undefined
        ? [0, 0, 0]
        : [
            physicalFactor(sheen[0]),
            physicalFactor(sheen[1]),
            physicalFactor(sheen[2]),
          ];
    this.#sheenRoughness =
      options.sheenRoughness === undefined
        ? 0
        : physicalFactor(options.sheenRoughness);
    this.#sheenColorMap = options.sheenColorMap ?? null;
    this.#sheenRoughnessMap = options.sheenRoughnessMap ?? null;
    this.#transmission =
      options.transmission === undefined
        ? 0
        : physicalFactor(options.transmission);
    this.#diffuseTransmission =
      options.diffuseTransmission === undefined
        ? 0
        : physicalFactor(options.diffuseTransmission);
    const diffuseTint = options.diffuseTransmissionColor;
    this.diffuseTransmissionColor =
      diffuseTint === undefined
        ? [1, 1, 1]
        : [
            physicalFactor(diffuseTint[0]),
            physicalFactor(diffuseTint[1]),
            physicalFactor(diffuseTint[2]),
          ];
    this.#diffuseTransmissionMap = options.diffuseTransmissionMap ?? null;
    this.#diffuseTransmissionColorMap =
      options.diffuseTransmissionColorMap ?? null;
    this.#thickness =
      options.thickness === undefined
        ? 0
        : nonnegative(options.thickness, "Thickness");
    this.#retroreflectivity =
      options.retroreflectivity === undefined
        ? 0
        : physicalFactor(options.retroreflectivity);
    this.#diffuseRoughness =
      options.diffuseRoughness === undefined
        ? 0
        : physicalFactor(options.diffuseRoughness);
    this.#diffuseRoughnessMap = options.diffuseRoughnessMap ?? null;
    this.#dispersion =
      options.dispersion === undefined
        ? 0
        : nonnegative(options.dispersion, "Dispersion");
    this.#thicknessMap = options.thicknessMap ?? null;
    const volumeTint = options.attenuationColor;
    this.attenuationColor =
      volumeTint === undefined
        ? [1, 1, 1]
        : [
            physicalFactor(volumeTint[0]),
            physicalFactor(volumeTint[1]),
            physicalFactor(volumeTint[2]),
          ];
    this.#attenuationDistance =
      options.attenuationDistance === undefined
        ? Infinity
        : validAttenuationDistance(options.attenuationDistance);
    this.#transmissionMap = options.transmissionMap ?? null;
    this.#clearcoat =
      options.clearcoat === undefined ? 0 : physicalFactor(options.clearcoat);
    this.#clearcoatRoughness =
      options.clearcoatRoughness === undefined
        ? 0
        : physicalFactor(options.clearcoatRoughness);
    this.#ior = options.ior === undefined ? 1.5 : validIor(options.ior);
    this.#specularIntensity =
      options.specularIntensity === undefined
        ? 1
        : physicalFactor(options.specularIntensity);
    const tint = options.specularColor;
    this.specularColor =
      tint === undefined
        ? [1, 1, 1]
        : [
            tintComponent(tint[0]),
            tintComponent(tint[1]),
            tintComponent(tint[2]),
          ];
    this.#specularIntensityMap = options.specularIntensityMap ?? null;
    this.#specularColorMap = options.specularColorMap ?? null;
    this.#clearcoatMap = options.clearcoatMap ?? null;
    this.#clearcoatRoughnessMap = options.clearcoatRoughnessMap ?? null;
    this.#clearcoatNormalMap = options.clearcoatNormalMap ?? null;
  }

  /** Packed affine rows for the renderer, or null for identity. Treat this storage as read-only. */
  get textureTransformRows(): Float32Array | null {
    return this.#textureTransformRows;
  }

  /** Changes sampling on one material slot without modifying the shared texture. Pass null to reset it. */
  setTextureTransform(
    slot: StandardTextureSlot | "roughnessMap",
    transform: TextureUvTransform | null,
  ): void {
    const rows =
      this.#textureTransformRows ??
      new Float32Array(STANDARD_TEXTURE_SLOTS.length * 8);
    writeTextureUvTransform(
      rows,
      slot === "roughnessMap" ? "metalRoughnessMap" : slot,
      transform,
    );
    this.#textureTransformRows = rows.some((value) => value !== 0)
      ? rows
      : null;
    this.markDirty();
  }

  /**
   * The base colour (albedo) texture this material samples with the geometry's
   * `uvs`, or `null` for an untextured surface (§53, §59, §77).
   *
   * The sampled texel **multiplies {@link StandardMaterial.baseColor} before
   * the BRDF**, so it is an albedo and the lights shade it — identical in
   * meaning and in cost to `LitMaterial.map`:
   *
   * ```text
   * base = baseColor × texture(map, uv)
   * ```
   *
   * The packed metallic-roughness map ({@link StandardMaterial.metalRoughnessMap})
   * is a second unit, not a second meaning for this one.
   *
   * Assigning bumps {@link Material.version}. Ownership, disposal, and the
   * uv-less-geometry behaviour are exactly `UnlitMaterial.map`'s — see it.
   */
  get map(): MaterialTexture | null {
    return this.#map;
  }

  set map(value: MaterialTexture | null) {
    this.#map = value;
    this.markDirty();
  }

  /**
   * Packed metallic-roughness texture sampled with the geometry's `uvs`, or
   * `null` (§59, glTF 2.0 `metallicRoughnessTexture`).
   *
   * glTF stores **roughness in G and metalness in B**; R and A are unused at
   * this tier. The sampled channels **multiply the scalar factors**.
   * Sampled on WebGL 2 (unit 2) and on WebGPU (group 3 when albedo occupies
   * group 2, otherwise group 2).
   */
  get metalRoughnessMap(): MaterialTexture | null {
    return this.#metalRoughnessMap;
  }

  set metalRoughnessMap(value: MaterialTexture | null) {
    if (this.#roughnessMap || this.#metalnessMap)
      this.setMetalRoughnessMaps(null, null);
    else this.markDirty();
    this.#metalRoughnessMap = value;
  }

  /** Original source for an independently authored roughness or metalness texture. */
  get roughnessMap(): MaterialTexture | null {
    return this.#roughnessMap;
  }
  set roughnessMap(value: MaterialTexture | null) {
    this.setMetalRoughnessMaps(value, this.#metalnessMap);
  }
  get metalnessMap(): MaterialTexture | null {
    return this.#metalnessMap;
  }
  set metalnessMap(value: MaterialTexture | null) {
    this.setMetalRoughnessMaps(this.#roughnessMap, value);
  }

  /** Updates the two source bindings together. A missing map leaves its scalar factor intact. */
  setMetalRoughnessMaps(
    roughness: MaterialTexture | null,
    metalness: MaterialTexture | null,
  ): void {
    if (
      (roughness || metalness) &&
      roughness === this.#roughnessMap &&
      metalness === this.#metalnessMap
    )
      return;
    const packed =
      roughness && metalness && roughness !== metalness
        ? new FactorMap(
            roughness,
            metalness,
            this.id + "-factors-" + this.#factorRevision++,
          )
        : null;
    this.#factorMap?.dispose();
    this.#factorMap = packed;
    this.#roughnessMap = roughness;
    this.#metalnessMap = metalness;
    this.#metalRoughnessMap = packed ?? roughness ?? metalness;
    const mask = Number(!!roughness) + 2 * Number(!!metalness);
    if (mask || this.#textureTransformRows) {
      const rows =
        this.#textureTransformRows ??
        new Float32Array(STANDARD_TEXTURE_SLOTS.length * 8);
      // The final W lane belongs to the second row of the metalness transform.
      rows[STANDARD_TEXTURE_SLOTS.indexOf("metalnessMap") * 8 + 7] = mask;
      this.#textureTransformRows = rows.some(Boolean) ? rows : null;
    }
    this.markDirty();
  }

  override dispose(): void {
    this.#factorMap?.dispose();
    super.dispose();
  }

  /**
   * Emissive colour texture sampled with the geometry's `uvs`, or `null`
   * (§59, glTF 2.0 `emissiveTexture`).
   *
   * The sampled RGB **multiplies {@link StandardMaterial.emissive}** (glTF:
   * factor × texture). Authored sRGB; WebGL uploads it as `SRGB8_ALPHA8` so
   * the sampler linearizes it. **Sampled on WebGL 2** (unit 3). **Unsampled
   * on WebGPU** this slice: groups 2 and 3 already hold albedo and
   * metallic-roughness when both maps exist, and the four-group budget is
   * full (`wgpu-standard.ts`).
   *
   * Assigning bumps {@link Material.version}. Ownership and disposal are
   * {@link StandardMaterial.map}'s.
   */
  get emissiveMap(): MaterialTexture | null {
    return this.#emissiveMap;
  }

  set emissiveMap(value: MaterialTexture | null) {
    this.#emissiveMap = value;
    this.markDirty();
  }

  /** Linear tangent-space normals sampled on WebGL using UV derivatives. */
  get normalMap(): MaterialTexture | null {
    return this.#normalMap;
  }

  set normalMap(value: MaterialTexture | null) {
    this.#normalMap = value;
    this.markDirty();
  }

  /** Baked linear irradiance texture for the diffuse BRDF. */
  get lightMap(): MaterialTexture | null {
    return this.#lightMap;
  }
  set lightMap(value: MaterialTexture | null) {
    this.#lightMap = value;
    this.markDirty();
  }
  /** Linear multiplier on sampled baked irradiance. */
  get lightMapIntensity(): number {
    return this.#lightMapIntensity;
  }
  set lightMapIntensity(value: number) {
    this.#lightMapIntensity = requireFiniteScalar("lightMapIntensity", value);
    this.markDirty();
  }
  /** Primary (0) or secondary (1) texture coordinates for the baked light map. */
  get lightMapChannel(): 0 | 1 {
    return this.#lightMapChannel;
  }
  set lightMapChannel(value: 0 | 1) {
    this.#lightMapChannel = lightMapChannel(value);
    this.markDirty();
  }

  /** Red-channel ambient occlusion; does not attenuate direct light or emission. */
  get occlusionMap(): MaterialTexture | null {
    return this.#occlusionMap;
  }

  set occlusionMap(value: MaterialTexture | null) {
    this.#occlusionMap = value;
    this.markDirty();
  }

  /** Whether the surface uses only its base RGBA and coverage. */
  get unlit(): boolean {
    return this.#unlit;
  }
  set unlit(value: boolean) {
    this.#unlit = value;
    this.markDirty();
  }

  /** Whether an authored vertex colour stream modulates base RGBA. */
  get vertexColors(): boolean {
    return this.#vertexColors;
  }

  set vertexColors(value: boolean) {
    this.#vertexColors = value;
    this.markDirty();
  }

  /** Minimum surviving base alpha, including the base texture and opacity. Null disables masking. */
  get alphaCutoff(): number | null {
    return this.#alphaCutoff;
  }

  set alphaCutoff(value: number | null) {
    this.#alphaCutoff = checkedAlphaCutoff(value);
    this.markDirty();
  }

  /** Sets the linear RGB tint of the sheen layer. */
  setSheenColor(r: number, g: number, b: number): this {
    const color: ColorRGB = [
      physicalFactor(r),
      physicalFactor(g),
      physicalFactor(b),
    ];
    this.sheenColor.splice(0, 3, ...color);
    this.markDirty();
    return this;
  }
  /** Directional specular stretch in [0,1]. */
  get anisotropy() {
    return this.#anisotropy;
  }
  set anisotropy(value: number) {
    this.#anisotropy = physicalFactor(value);
    this.markDirty();
  }
  /** Counterclockwise tangent-space rotation in radians. */
  get anisotropyRotation() {
    return this.#anisotropyRotation;
  }
  set anisotropyRotation(value: number) {
    this.#anisotropyRotation = anisotropyAngle(value);
    this.markDirty();
  }
  /** Linear RG tangent direction and blue strength texture. */
  get anisotropyMap() {
    return this.#anisotropyMap;
  }
  set anisotropyMap(value: MaterialTexture | null) {
    this.#anisotropyMap = value;
    this.markDirty();
  }
  /** Thin-film interference strength in [0, 1]. Zero disables the film. */
  get iridescence(): number {
    return this.#iridescence;
  }
  set iridescence(value: number) {
    this.#iridescence = physicalFactor(value);
    this.markDirty();
  }
  /** Refractive index of the thin film, at least one. */
  get iridescenceIOR(): number {
    return this.#iridescenceIOR;
  }
  set iridescenceIOR(value: number) {
    this.#iridescenceIOR = filmIor(value);
    this.markDirty();
  }
  /** Minimum and maximum film thickness in nanometres. */
  get iridescenceThicknessRange(): readonly [number, number] {
    return this.#iridescenceThicknessRange;
  }
  set iridescenceThicknessRange(value: readonly [number, number]) {
    this.#iridescenceThicknessRange = filmThickness(value);
    this.markDirty();
  }
  /** Linear red-channel strength texture. */
  get iridescenceMap(): MaterialTexture | null {
    return this.#iridescenceMap;
  }
  set iridescenceMap(value: MaterialTexture | null) {
    this.#iridescenceMap = value;
    this.markDirty();
  }
  /** Linear green-channel thickness texture. */
  get iridescenceThicknessMap(): MaterialTexture | null {
    return this.#iridescenceThicknessMap;
  }
  set iridescenceThicknessMap(value: MaterialTexture | null) {
    this.#iridescenceThicknessMap = value;
    this.markDirty();
  }
  get sheenRoughness(): number {
    return this.#sheenRoughness;
  }
  set sheenRoughness(value: number) {
    this.#sheenRoughness = physicalFactor(value);
    this.markDirty();
  }
  get sheenColorMap(): MaterialTexture | null {
    return this.#sheenColorMap;
  }
  set sheenColorMap(value: MaterialTexture | null) {
    this.#sheenColorMap = value;
    this.markDirty();
  }
  get sheenRoughnessMap(): MaterialTexture | null {
    return this.#sheenRoughnessMap;
  }
  set sheenRoughnessMap(value: MaterialTexture | null) {
    this.#sheenRoughnessMap = value;
    this.markDirty();
  }
  /** Fraction of the dielectric substrate lit by the scene behind it. */
  get transmission(): number {
    return this.#transmission;
  }
  set transmission(value: number) {
    this.#transmission = physicalFactor(value);
    this.markDirty();
  }
  /** Back-facing fraction of diffuse light, from zero to one. */
  get diffuseTransmission(): number {
    return this.#diffuseTransmission;
  }
  set diffuseTransmission(value: number) {
    this.#diffuseTransmission = physicalFactor(value);
    this.markDirty();
  }
  /** Sets the transmitted diffuse color independently from the reflected base color. */
  setDiffuseTransmissionColor(r: number, g: number, b: number): this {
    this.diffuseTransmissionColor.splice(
      0,
      3,
      physicalFactor(r),
      physicalFactor(g),
      physicalFactor(b),
    );
    this.markDirty();
    return this;
  }
  get diffuseTransmissionMap(): MaterialTexture | null {
    return this.#diffuseTransmissionMap;
  }
  set diffuseTransmissionMap(value: MaterialTexture | null) {
    this.#diffuseTransmissionMap = value;
    this.markDirty();
  }
  get diffuseTransmissionColorMap(): MaterialTexture | null {
    return this.#diffuseTransmissionColorMap;
  }
  set diffuseTransmissionColorMap(value: MaterialTexture | null) {
    this.#diffuseTransmissionColorMap = value;
    this.markDirty();
  }
  /** Optical path length in local units, with zero for thin sheets. */
  get thickness(): number {
    return this.#thickness;
  }
  set thickness(value: number) {
    this.#thickness = nonnegative(value, "Thickness");
    this.markDirty();
  }
  /** Fraction of base specular reflection directed back toward the source. */
  get retroreflectivity(): number {
    return this.#retroreflectivity;
  }
  set retroreflectivity(value: number) {
    this.#retroreflectivity = physicalFactor(value);
    this.markDirty();
  }
  /** EON diffuse reflection roughness. */
  get diffuseRoughness(): number {
    return this.#diffuseRoughness;
  }
  set diffuseRoughness(value: number) {
    this.#diffuseRoughness = physicalFactor(value);
    this.markDirty();
  }
  /** Linear red-channel diffuse roughness multiplier. */
  get diffuseRoughnessMap(): MaterialTexture | null {
    return this.#diffuseRoughnessMap;
  }
  set diffuseRoughnessMap(value: MaterialTexture | null) {
    this.#diffuseRoughnessMap = value;
    this.markDirty();
  }
  /** Strength of the wavelength-dependent refractive index. */
  get dispersion(): number {
    return this.#dispersion;
  }
  set dispersion(value: number) {
    this.#dispersion = nonnegative(value, "Dispersion");
    this.markDirty();
  }
  /** Linear green-channel optical thickness multiplier. */
  get thicknessMap(): MaterialTexture | null {
    return this.#thicknessMap;
  }
  set thicknessMap(value: MaterialTexture | null) {
    this.#thicknessMap = value;
    this.markDirty();
  }
  /** Reference distance in world units. Infinite distance disables absorption. */
  get attenuationDistance(): number {
    return this.#attenuationDistance;
  }
  set attenuationDistance(value: number) {
    this.#attenuationDistance = validAttenuationDistance(value);
    this.markDirty();
  }
  /** Sets transmittance after one reference distance, in linear RGB. */
  setAttenuationColor(r: number, g: number, b: number): this {
    const color = [physicalFactor(r), physicalFactor(g), physicalFactor(b)];
    this.attenuationColor.splice(0, 3, ...color);
    this.markDirty();
    return this;
  }
  /** Linear red-channel transmission weight. */
  get transmissionMap(): MaterialTexture | null {
    return this.#transmissionMap;
  }
  set transmissionMap(value: MaterialTexture | null) {
    this.#transmissionMap = value;
    this.markDirty();
  }

  /** Dielectric top-layer coverage, zero for the ordinary metallic-roughness model. */
  get clearcoat(): number {
    return this.#clearcoat;
  }
  set clearcoat(value: number) {
    this.#clearcoat = physicalFactor(value);
    this.markDirty();
  }
  /** Perceptual roughness of the top layer's GGX highlight. */
  get clearcoatRoughness(): number {
    return this.#clearcoatRoughness;
  }
  set clearcoatRoughness(value: number) {
    this.#clearcoatRoughness = physicalFactor(value);
    this.markDirty();
  }

  /** Weight applied to both normal-incidence and grazing dielectric reflection. */
  get specularIntensity(): number {
    return this.#specularIntensity;
  }
  set specularIntensity(value: number) {
    this.#specularIntensity = physicalFactor(value);
    this.markDirty();
  }
  /** Multiplies reflection weight by texture alpha. */
  get specularIntensityMap(): MaterialTexture | null {
    return this.#specularIntensityMap;
  }
  set specularIntensityMap(value: MaterialTexture | null) {
    this.#specularIntensityMap = value;
    this.markDirty();
  }
  /** Multiplies normal-incidence dielectric tint by sampled RGB. */
  get specularColorMap(): MaterialTexture | null {
    return this.#specularColorMap;
  }
  set specularColorMap(value: MaterialTexture | null) {
    this.#specularColorMap = value;
    this.markDirty();
  }
  /** Linear red-channel multiplier for coat strength. */
  get clearcoatMap(): MaterialTexture | null {
    return this.#clearcoatMap;
  }
  set clearcoatMap(value: MaterialTexture | null) {
    this.#clearcoatMap = value;
    this.markDirty();
  }
  /** Linear green-channel multiplier for coat roughness. */
  get clearcoatRoughnessMap(): MaterialTexture | null {
    return this.#clearcoatRoughnessMap;
  }
  set clearcoatRoughnessMap(value: MaterialTexture | null) {
    this.#clearcoatRoughnessMap = value;
    this.markDirty();
  }
  /** Independent linear tangent-space normal for the coat. */
  get clearcoatNormalMap(): MaterialTexture | null {
    return this.#clearcoatNormalMap;
  }
  set clearcoatNormalMap(value: MaterialTexture | null) {
    this.#clearcoatNormalMap = value;
    this.markDirty();
  }
  /** Replaces the linear RGB dielectric tint. */
  setSpecularColor(r: number, g: number, b: number): this {
    const red = tintComponent(r),
      green = tintComponent(g),
      blue = tintComponent(b);
    this.specularColor[0] = red;
    this.specularColor[1] = green;
    this.specularColor[2] = blue;
    this.markDirty();
    return this;
  }
  /** Optical index of refraction relative to air. A value of 1 disables dielectric reflection at normal incidence. */
  get ior(): number {
    return this.#ior;
  }

  set ior(value: number) {
    this.#ior = validIor(value);
    this.markDirty();
  }

  /** Fraction of incident light reflected at normal incidence by the dielectric. */
  get dielectricReflectance(): number {
    const numerator = this.#ior - 1;
    const denominator = this.#ior + 1;
    return this.#ior === 1.5 ? 0.04 : (numerator / denominator) ** 2;
  }

  /** Scales tangent-space normal X/Y before normalization; defaults to 1. */
  get normalScale(): number {
    return this.#normalScale;
  }

  set normalScale(value: number) {
    this.#normalScale = requireFiniteScalar("normalScale", value);
    this.#normalScaleY = this.#normalScale;
    this.markDirty();
  }

  /** Tangent-space Y scale before the texture handedness correction. Setting normalScale sets both axes. */
  get normalScaleY(): number {
    return this.#normalScaleY;
  }
  set normalScaleY(value: number) {
    this.#normalScaleY = requireFiniteScalar("normalScaleY", value);
    this.markDirty();
  }

  /** Whether the rendered surface uses one normal per triangle. */
  get flatShading(): boolean {
    return this.#flatShading;
  }
  set flatShading(value: boolean) {
    this.#flatShading = value;
    this.markDirty();
  }
  /** Perturb surface normals using red-channel height differences scaled by normalScale. */
  get heightMapped(): boolean {
    return this.#heightMapped;
  }
  set heightMapped(value: boolean) {
    this.#heightMapped = value;
    this.markDirty();
  }
  /** Reverses the green component of the base normal texture. */
  get normalMapFlipY() {
    return this.#normalMapFlipY;
  }
  set normalMapFlipY(value: boolean) {
    this.#normalMapFlipY = value;
    this.markDirty();
  }
  /** Reverses the green component of the clearcoat normal texture. */
  get clearcoatNormalMapFlipY() {
    return this.#clearcoatNormalMapFlipY;
  }
  set clearcoatNormalMapFlipY(value: boolean) {
    this.#clearcoatNormalMapFlipY = value;
    this.markDirty();
  }
  /** Signed XY scale of the coat normal, defaulting to one. */
  get clearcoatNormalScale(): number {
    return this.#clearcoatNormalScale;
  }

  set clearcoatNormalScale(value: number) {
    this.#clearcoatNormalScale = requireFiniteScalar(
      "clearcoatNormalScale",
      value,
    );
    this.#clearcoatNormalScaleY = this.#clearcoatNormalScale;
    this.markDirty();
  }

  /** Tangent-space Y scale before the texture handedness correction. Setting clearcoatNormalScale sets both axes. */
  get clearcoatNormalScaleY(): number {
    return this.#clearcoatNormalScaleY;
  }
  set clearcoatNormalScaleY(value: number) {
    this.#clearcoatNormalScaleY = requireFiniteScalar(
      "clearcoatNormalScaleY",
      value,
    );
    this.markDirty();
  }

  /** Blends between unoccluded (0) and the texture's red channel (1). */
  get occlusionStrength(): number {
    return this.#occlusionStrength;
  }

  set occlusionStrength(value: number) {
    this.#occlusionStrength = requireFiniteScalar("occlusionStrength", value);
    this.markDirty();
  }

  /**
   * How metallic the surface is (§59) — glTF's `metallicFactor`, nominally
   * `0` (dielectric) to `1` (conductor); **`0` by default**.
   *
   * It moves two things at once, which is the whole of the metallic workflow:
   * the diffuse lobe is scaled by `1 − metalness`, and the specular reflectance
   * `F0` is interpolated from a dielectric's 4% toward
   * {@link StandardMaterial.baseColor}. A metal is therefore a surface with no
   * diffuse colour whose *reflection* is tinted.
   *
   * The default is `0`, not glTF's file-format default of `1`: `new
   * StandardMaterial()` should be the surface the material one tier down
   * (`LitMaterial`) already draws, made physical — not an untextured black
   * mirror. A glTF importer reads both factors out of the file and assigns them
   * explicitly, so it can never inherit this difference (decision, R-13).
   *
   * Values outside 0…1 pass through rather than clamp, and non-finite values
   * are rejected on **every** assignment (§85, the F14 discipline) — see
   * `requireFiniteScalar`. Assigning bumps {@link Material.version}: it changes
   * what the surface *is*, exactly as writing its colour does.
   */
  get metalness(): number {
    return this.#metalness;
  }

  set metalness(value: number) {
    this.#metalness = requireFiniteScalar("metalness", value);
    this.markDirty();
  }

  /**
   * How rough the surface is (§59) — glTF's `roughnessFactor`, nominally `0`
   * (a mirror) to `1` (fully diffuse); **`1` by default**.
   *
   * The GGX distribution is parameterized by `α = roughness²`, the
   * perceptually-linear remapping glTF and every metallic-roughness renderer
   * use, so halving this value does not halve the highlight — it is authored to
   * be dragged on a slider.
   *
   * The default is `1` for the reason {@link StandardMaterial.metalness}'s `0`
   * is: a fully rough dielectric is the closest a `StandardMaterial` gets to
   * the `LitMaterial` it sits above, which makes `new StandardMaterial()` a
   * legible starting point rather than a black mirror.
   *
   * Range, validation, and versioning are {@link StandardMaterial.metalness}'s
   * exactly.
   */
  get roughness(): number {
    return this.#roughness;
  }

  set roughness(value: number) {
    this.#roughness = requireFiniteScalar("roughness", value);
    this.markDirty();
  }

  /**
   * Writes {@link StandardMaterial.baseColor} and bumps
   * {@link Material.version} once. Returns `this` for chaining (§7b).
   *
   * `alpha` defaults to `1` rather than to the current alpha, for the reason
   * `UnlitMaterial.setColor` documents. Every component is validated before the
   * first write, so a rejected call leaves the colour exactly as it was (the
   * 2026-08-04 torn-state rule, applied to every material in the family).
   */
  setBaseColor(red: number, green: number, blue: number, alpha = 1): this {
    const validRed = requireFiniteColor("red", red);
    const validGreen = requireFiniteColor("green", green);
    const validBlue = requireFiniteColor("blue", blue);
    const validAlpha = requireFiniteColor("alpha", alpha);
    this.baseColor[0] = validRed;
    this.baseColor[1] = validGreen;
    this.baseColor[2] = validBlue;
    this.baseColor[3] = validAlpha;
    this.markDirty();
    return this;
  }

  /**
   * Writes {@link StandardMaterial.emissive} and bumps {@link Material.version}
   * once. Returns `this` for chaining (§7b).
   *
   * Three components and no alpha: emitted light has no transparency. Validated
   * before the first write, exactly as {@link StandardMaterial.setBaseColor}
   * is.
   */
  setEmissive(red: number, green: number, blue: number): this {
    const validRed = requireFiniteColor("emissive red", red);
    const validGreen = requireFiniteColor("emissive green", green);
    const validBlue = requireFiniteColor("emissive blue", blue);
    this.emissive[0] = validRed;
    this.emissive[1] = validGreen;
    this.emissive[2] = validBlue;
    this.markDirty();
    return this;
  }
}

function lightMapChannel(value: 0 | 1): 0 | 1 {
  if (value !== 0 && value !== 1)
    throw new RangeError("lightMapChannel must be 0 or 1.");
  return value;
}
