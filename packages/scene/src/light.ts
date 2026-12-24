/**
 * Lights (§68) — the multi-light tier: directional, point, and spot nodes.
 *
 * §68's initial light set is ambient, hemisphere, directional, point, spot,
 * and rectangular area. The §120 MVP shipped the two cheapest members
 * (2026-08-04); **R-17 adds the two positional ones on 2026-08-09**;
 * hemisphere lands 2026-09-10. Rectangular area remains staged. What is
 * here, and what is not:
 *
 * - **directional** — {@link DirectionalLight}, this module. Exactly one
 *   illuminates a frame: it is the sun, it has dedicated shader uniforms, and
 *   further directional lights are still ignored (deterministically —
 *   scene-graph order decides which one wins, §33). Widening *that* one means
 *   retiring the dedicated uniforms in favour of a third entry kind in the
 *   light set, which is the clustered/forward-plus path's job (§68) and not
 *   this tier's;
 * - **point** — {@link PointLight}, new. A position, an inverse-square falloff,
 *   and an optional range window;
 * - **spot** — {@link SpotLight}, new. A point light with a cone: an axis (the
 *   node's −Z, as a directional light's) and two half-angles;
 * - **ambient** — still a *scene-wide constant term* on `Scene.ambientLight`
 *   rather than a node: with exactly one value per scene there is nothing
 *   positional about it, and a node would only add a traversal to find it;
 * - **hemisphere** — {@link HemisphereLight}, this module (2026-09-10). A
 *   two-colour directional *ambient* term (sky above, ground below) that
 *   belongs beside `Scene.ambientLight` rather than in the punctual set.
 *   Exactly one illuminates a frame: the first visible, enabled hemisphere
 *   in scene-graph order, the same first-match rule the directional light
 *   uses. It is not a lamp — there is no Lambert `n·L` and it does not
 *   cast. For a one-sided rectangular emitter use {@link RectAreaLight}.
 * - **shadows** (`castShadow` in §68's own example) ship at §69's
 *   shadow-map tier (R-18, 2026-08-09): {@link DirectionalLight.castShadow} and
 *   {@link DirectionalLightShadow}, which since W6.3 (2026-11-04) can be
 *   **cascaded** ({@link DirectionalLightShadow.cascades}); and
 *   {@link PunctualLight.castShadow} / {@link PunctualLightShadow} for a point
 *   light (six cube faces) and a spot light (one perspective map), all packed
 *   into one **shadow atlas** per frame. See {@link DirectionalLightShadow} for
 *   cutout coverage and the separate screen-space contact extension;
 * - §68's **CSS color strings** denote sRGB values (§60a). A light option
 *   now accepts either a linear {@link ColorRGB} tuple or a CSS string
 *   (`#rgb`/`#rrggbb`, `rgb()`/`rgba()`); a string is parsed and decoded to
 *   linear-light before it is stored, so the uploaded uniforms stay the
 *   same numbers they have always been;
 * - physically coherent units, light layers, environment/image-based
 *   lighting, tone mapping, and exposure (§68's requirements list) are all
 *   staged with their owning designs.
 *
 * A light is a {@link Node} — the placement decision cameras made (§47,
 * spec rev 1.3 put cameras in `@fourjs/scene`): it sits in the scene graph,
 * is parented, animated, and driven like anything else, and a light on a
 * turntable is a light added under the turntable's node.
 *
 * ## Direction
 *
 * A directional light shines along its node's **−Z axis in world space** —
 * the direction a camera looks (§7a, plan D8), so the same rig conventions
 * aim both. An unrotated light therefore shines toward −Z; a sun overhead is
 * the node rotated −π/2 about X (shining −Y, §7a's "down"). The node's world
 * *position* is irrelevant, as §68's directional model requires. A
 * {@link SpotLight} aims its cone along the same axis, so one rig points
 * either kind; a {@link PointLight} has no axis at all and reads only its
 * node's world *position*. A {@link HemisphereLight} orients its sky along
 * the node's **+Y axis in world space** — §7a's world up — so an unrotated
 * hemisphere is sky-above / ground-below in the Y-up world. That is a
 * different column from the shine axis on purpose: a hemisphere is not a
 * lamp, and "up" is the quantity the shade asks for.
 *
 * ## Intensity, and what a light's numbers mean
 *
 * `color × intensity` is an **irradiance already divided by π** — the
 * radiometric convention R-13 wrote down on 2026-08-08 and the reason neither
 * the Lambert lobe nor the GGX one carries a `1/π`. For a directional light
 * that product *is* the irradiance on a surface facing it. For a point or spot
 * light it is the irradiance at **unit distance** (one metre, §40), which the
 * inverse-square falloff then scales — so a `PointLight` and a
 * `DirectionalLight` of equal `intensity` agree exactly on a surface one metre
 * away and facing both. That is the whole content of the choice: it makes the
 * two kinds comparable without introducing a candela/lumen conversion §68's
 * "physically coherent units *where practical*" does not yet pay for.
 *
 * ## The renderer contract
 *
 * `@fourjs/render` discovers lights **structurally** (its `lights.ts` declares
 * the `DirectionalLightSource` and `PunctualLightSource` shapes) — the same
 * duck-typed pattern as its `ParticleDrawable`, though for the opposite
 * reason: the dependency edge render → scene exists, but the *WebGL backend's*
 * unit tests build scenes from typed doubles and an `instanceof` check would
 * be unfakeable there. `@fourjs/render`'s own tests pin these classes against
 * the contracts, so drift is caught at type level where the particle contract
 * can only catch it by test.
 */

import {
  Matrix4,
  SphericalHarmonics3,
  parseColorRGB,
  srgbToLinearRGB,
  type ColorRGB,
  Vector3,
} from "@fourjs/math";

import { Node } from "./node.js";
import { resolveWorldTransform } from "./world-transforms.js";

/**
 * Straight RGB, each component nominally in 0…1 — `@fourjs/math`'s
 * {@link ColorRGB}, re-exported (hoisted 2026-08-08 by R-15's colour packet,
 * exactly as `ColorRGBA` was hoisted 2026-08-04).
 *
 * The declaration moved; the type did not. A light colour is a **linear-light**
 * value: §60a makes the GPU pipeline linear-light, and `@fourjs/render` uploads
 * these numbers to the shader as they stand. A constructor option may also be
 * a CSS string (§60a: strings denote *sRGB*); it is parsed and decoded with
 * `@fourjs/math`'s `srgbToLinearRGB(parseColorRGB(css), out)` and stored as the
 * same linear tuple, so existing uniform uploads do not change.
 */

/**
 * A light colour as an author may write it: a linear {@link ColorRGB} tuple,
 * or a CSS string that is decoded to linear-light on construction (§60a).
 */
export type LightColorInput = Readonly<ColorRGB> | string;
export type { ColorRGB } from "@fourjs/math";

/**
 * How a {@link DirectionalLight} casts (§69) — the shadow-map resolution, the
 * two bias controls, and the orthographic volume the map covers.
 *
 * ```ts
 * const sun = new DirectionalLight({ intensity: 3, castShadow: true });
 * sun.shadow.mapSize = 2048;
 * sun.shadow.extent = 12;      // a 24 m × 24 m box about the light's position
 * sun.shadow.bias = 0.002;
 * ```
 *
 * Every property is a **validated accessor** (the F14 policy, 2026-08-07): the
 * constructor's §85 check runs again on every write, so a `NaN` map size is a
 * `RangeError` at the assignment that caused it rather than a black frame three
 * systems later. Nothing here is clamped or reordered — WP-3.3's
 * no-silent-rewrites rule — so an unusable value is *refused*, never quietly
 * repaired.
 *
 * ## The volume, and why it is authored rather than fitted
 *
 * A directional light has no position as far as *lighting* is concerned (§68 —
 * see {@link Node.getWorldDirection}), but a shadow map is a
 * rendering of a bounded volume and something has to bound it. This tier takes
 * the volume from the light's own node: the map is rendered from the light's
 * **world position**, looking along its **−Z axis**, through an orthographic
 * box `2 × extent` wide and tall with the near and far planes below. Moving or
 * aiming the light node therefore moves the shadow volume, which is the one
 * control an author already has in their hands.
 *
 * The alternative — fitting the box to the scene's bounds every frame — is
 * *not* this tier's, and deliberately: it needs a world-space bounds pass this
 * engine does not yet run (§87's culling packet owns it), and a volume that
 * silently resizes makes shadow texel density frame-dependent, which is the
 * shimmer §33's determinism language exists to keep out of a recorded run.
 *
 * ## Cascades (W6.3, 2026-11-04)
 *
 * {@link DirectionalLightShadow.cascades} `> 1` replaces the single authored
 * volume with `cascades` camera-fitted ones: the view range
 * `[camera.near, min(camera.far, cascadeDistance)]` is split by the
 * *practical split scheme* (a {@link DirectionalLightShadow.cascadeLambda}
 * blend of logarithmic and uniform splits), each slice gets a rotation-stable
 * bounding-sphere orthographic volume (texel-snapped, so a moving camera does
 * not shimmer), and each is rendered into its own tile of the frame's atlas
 * at `mapSize` texels. `extent` and `near` are then unused; `far` is how far
 * *toward the light* casters are collected beyond a slice's sphere. The
 * default `cascades = 1` is byte-for-byte the pre-W6.3 single volume.
 *
 * ## Caster coverage and contact shadows (§69)
 *
 * - **transparent shadow masks** — the caster pass writes coverage, not
 *   geometry alone: r187's `WebGLShadowMap` copies `material.alphaTest` onto
 *   the depth material (a fixed 0.5 under `alphaToCoverage`) and the depth
 *   fragment discards below the test, so a cut-out caster's hole stays lit.
 *   Both backends use the render item's `shadowCutout` snapshot for
 *   standard, lit, unlit and masked sprite casters. GPU-skinned lit and
 *   unlit meshes sample their mask on the deformed silhouette, including
 *   texture palettes. For short screen-space contact shadows on a depth
 *   image, use the separate `contactShadowPass` in `@fourjs/render`.
 */
export class DirectionalLightShadow {
  #mapSize: number;

  #bias: number;

  #normalBias: number;
  /** Refresh shadow depth on every rendered frame. */
  autoUpdate: boolean;
  /** Request one update on the next successful shadow pass. */
  needsUpdate = false;
  #intensity = 1;
  /** Fraction of the filtered occlusion applied by this light, between zero and one. */
  get intensity(): number {
    return this.#intensity;
  }
  set intensity(value: number) {
    this.#intensity = requireUnit("shadow intensity", value);
  }

  #extent: number;

  #near: number;

  #far: number;

  #cascades: number;

  /** Fraction of each slice blended into its successor (or daylight at the far limit). */
  get cascadeFade(): number {
    return this.#cascadeFade;
  }
  set cascadeFade(value: number) {
    this.#cascadeFade = requireUnit("shadow cascadeFade", value);
  }
  #cascadeFade = 0;

  /** Optional split generator. Return increasing normalized far boundaries, ending at 1. */
  cascadeBreaks?: (
    count: number,
    near: number,
    far: number,
  ) => readonly number[];

  #cascadeLambda: number;

  #cascadeDistance: number;

  #radius: number;

  #blurSamples: number;

  #mapType: number;

  constructor(options: DirectionalLightShadowOptions = {}) {
    this.#mapSize = requireMapSize(options.mapSize ?? DEFAULT_SHADOW_MAP_SIZE);
    this.#bias = requireFinite("shadow bias", options.bias ?? DEFAULT_BIAS);
    this.autoUpdate = options.autoUpdate ?? true;
    this.intensity = options.intensity ?? 1;
    this.#normalBias = requireNonNegative(
      "shadow normalBias",
      options.normalBias ?? 0,
    );
    this.#extent = requirePositive(
      "shadow extent",
      options.extent ?? DEFAULT_SHADOW_EXTENT,
    );
    this.#near = requirePositive("shadow near", options.near ?? DEFAULT_NEAR);
    this.#far = requirePositive("shadow far", options.far ?? DEFAULT_FAR);
    requireOrderedPlanes(this.#near, this.#far);
    this.#cascades = requireCascades(options.cascades ?? 1);
    this.cascadeFade = options.cascadeFade ?? 0;
    this.cascadeBreaks = options.cascadeBreaks;
    this.#cascadeLambda = requireUnit(
      "shadow cascadeLambda",
      options.cascadeLambda ?? DEFAULT_CASCADE_LAMBDA,
    );
    this.#cascadeDistance = requirePositive(
      "shadow cascadeDistance",
      options.cascadeDistance ?? DEFAULT_CASCADE_DISTANCE,
    );
    this.#radius = requireNonNegative("shadow radius", options.radius ?? 1);
    this.#blurSamples = requirePositiveInteger(
      "shadow blurSamples",
      options.blurSamples ?? 8,
    );
    this.#mapType = requirePositiveInteger(
      "shadow mapType",
      options.mapType ?? THREE_UNSIGNED_BYTE_TYPE,
    );
  }

  /** r187 `LightShadow.radius` — PCF/VSM filter radius in shadow-map texels. */
  get radius(): number {
    return this.#radius;
  }

  set radius(value: number) {
    this.#radius = requireNonNegative("shadow radius", value);
  }

  /** r187 `LightShadow.blurSamples` — VSM blur sample count. */
  get blurSamples(): number {
    return this.#blurSamples;
  }

  set blurSamples(value: number) {
    this.#blurSamples = requirePositiveInteger("shadow blurSamples", value);
  }

  /** r187 `LightShadow.mapType` — depth texture type (`UnsignedByteType` = 1009). */
  get mapType(): number {
    return this.#mapType;
  }

  set mapType(value: number) {
    this.#mapType = requirePositiveInteger("shadow mapType", value);
  }

  /**
   * Number of cascaded shadow maps, an integer in `1…4` (§69 "cascaded shadow
   * maps"; W6.3). Defaults to `1` — the single authored volume, unchanged.
   *
   * With `cascades > 1` the volume is fitted to the *first view's camera* of
   * each frame (§33: authored view order decides) and split by
   * {@link DirectionalLightShadow.cascadeLambda}; see the class header. A
   * frame handed no camera falls back to one cascade.
   */
  get cascades(): number {
    return this.#cascades;
  }

  set cascades(value: number) {
    this.#cascades = requireCascades(value);
  }

  /**
   * Blend of the two split schemes in `0…1` (W6.3): `0` is uniform splits,
   * `1` is logarithmic, and the *practical* scheme is their lerp —
   * `split(i) = λ · near · (far/near)^(i/N) + (1 − λ) · (near + (far − near) · i/N)`.
   * Defaults to `0.5`.
   */
  get cascadeLambda(): number {
    return this.#cascadeLambda;
  }

  set cascadeLambda(value: number) {
    this.#cascadeLambda = requireUnit("shadow cascadeLambda", value);
  }

  /**
   * The farthest view distance, in metres, that gets a cascade (W6.3).
   * Defaults to `100`. The effective range is clamped to the camera's own
   * `far`; a receiver beyond the last split is lit (the "outside the volume"
   * rule). Must be finite and positive.
   */
  get cascadeDistance(): number {
    return this.#cascadeDistance;
  }

  set cascadeDistance(value: number) {
    this.#cascadeDistance = requirePositive("shadow cascadeDistance", value);
  }

  /**
   * Edge length of the square shadow map in texels (§69 "configurable
   * resolution"). Defaults to `1024`.
   *
   * A finite integer of at least 1; anything else is refused (§85). It is
   * **not** required to be a power of two — the map is sampled with
   * `NEAREST` filtering and never mipmapped, so WebGL 2's non-power-of-two
   * rules do not bite — but a device's `MAX_TEXTURE_SIZE` still does, and a
   * size past it makes the backend's framebuffer incomplete, which skips the
   * shadow rather than the frame (`gl-render-target.ts`).
   */
  get mapSize(): number {
    return this.#mapSize;
  }

  set mapSize(value: number) {
    this.#mapSize = requireMapSize(value);
  }

  /**
   * Constant depth offset subtracted from a receiver's own depth before it is
   * compared against the map (§69 "bias"), in **clip-space depth units**
   * (0…1 across the near-to-far range). Defaults to `0.0015`.
   *
   * Too small and a lit surface shadows itself in stripes (acne); too large
   * and a shadow detaches from its caster (peter-panning). The right value
   * depends on `extent`, `far`, and the map's resolution, which is exactly why
   * §69 makes it an author's control rather than a constant.
   *
   * Any finite number is accepted, negative ones included: a negative bias is
   * a deliberate over-occlusion an author may want, and refusing it would be
   * the silent rewrite WP-3.3 rules out.
   */
  get bias(): number {
    return this.#bias;
  }

  set bias(value: number) {
    this.#bias = requireFinite("shadow bias", value);
  }

  /**
   * Distance, in metres (§40), that a receiver is pushed **along its own
   * surface normal** before its shadow-map coordinate is computed (§69
   * "normal-bias"). Defaults to `0` — off.
   *
   * The other half of the acne fix, and the half that scales with geometry
   * rather than with depth precision: a slope facing away from the light needs
   * an offset proportional to its own size, which a constant depth `bias`
   * cannot express. Must be finite and non-negative — a *negative* normal bias
   * would pull the receiver into its own caster, which is not a look, it is
   * the artefact.
   */
  get normalBias(): number {
    return this.#normalBias;
  }

  set normalBias(value: number) {
    this.#normalBias = requireNonNegative("shadow normalBias", value);
  }

  /**
   * Half-width and half-height of the orthographic shadow volume, in metres
   * (§40). Defaults to `10`, i.e. a 20 m × 20 m box. Must be finite and
   * positive.
   *
   * See the class header for what the volume is centred on and why it is
   * authored rather than fitted to the scene.
   */
  get extent(): number {
    return this.#extent;
  }

  set extent(value: number) {
    this.#extent = requirePositive("shadow extent", value);
  }

  /**
   * Distance in front of the light at which the shadow volume starts, in
   * metres (§40). Defaults to `0.1`. Must be finite, positive, and less than
   * {@link DirectionalLightShadow.far}.
   */
  get near(): number {
    return this.#near;
  }

  set near(value: number) {
    const near = requirePositive("shadow near", value);
    requireOrderedPlanes(near, this.#far);
    this.#near = near;
  }

  /**
   * Distance in front of the light at which the shadow volume ends, in metres
   * (§40). Defaults to `100`. Must be finite, positive, and greater than
   * {@link DirectionalLightShadow.near}.
   *
   * A caster beyond `far`, or nearer than `near`, is simply not in the map;
   * a *receiver* outside the volume is fully lit rather than fully shadowed
   * (see `@fourjs/render-webgl`'s shadow chunk), which is the choice that makes
   * an under-sized volume read as "shadows stop here" rather than as "the
   * world went black".
   */
  get far(): number {
    return this.#far;
  }

  set far(value: number) {
    const far = requirePositive("shadow far", value);
    requireOrderedPlanes(this.#near, far);
    this.#far = far;
  }
}

/** Construction arguments of {@link DirectionalLightShadow} (§69). */
export interface DirectionalLightShadowOptions {
  /** Initial {@link DirectionalLightShadow.mapSize}. Defaults to `1024`. */
  mapSize?: number;
  /** Initial {@link DirectionalLightShadow.bias}. Defaults to `0.0015`. */
  bias?: number;
  /** Initial {@link DirectionalLightShadow.normalBias}. Defaults to `0`. */
  normalBias?: number;
  /** Whether the renderer refreshes this shadow each frame. Defaults to true. */
  autoUpdate?: boolean;
  /** Initial shadow strength, defaulting to full occlusion. */
  intensity?: number;
  /** Initial {@link DirectionalLightShadow.extent}. Defaults to `10`. */
  extent?: number;
  /** Initial {@link DirectionalLightShadow.near}. Defaults to `0.1`. */
  near?: number;
  /** Initial {@link DirectionalLightShadow.far}. Defaults to `100`. */
  far?: number;
  /** Initial {@link DirectionalLightShadow.cascades}. Defaults to `1`. */
  cascades?: number;
  /** Initial {@link DirectionalLightShadow.cascadeLambda}. Defaults to `0.5`. */
  cascadeLambda?: number;
  /** Initial cascade blend fraction, 0…1. Defaults to zero. */
  cascadeFade?: number;
  /** Overrides practical splits with normalized far boundaries ending at one. */
  cascadeBreaks?: DirectionalLightShadow["cascadeBreaks"];
  /** Initial {@link DirectionalLightShadow.cascadeDistance}. Defaults to `100`. */
  cascadeDistance?: number;
  /** Initial {@link DirectionalLightShadow.radius}. Defaults to `1`. */
  radius?: number;
  /** Initial {@link DirectionalLightShadow.blurSamples}. Defaults to `8`. */
  blurSamples?: number;
  /** Initial {@link DirectionalLightShadow.mapType}. Defaults to `1009`. */
  mapType?: number;
}

/** The most cascades one directional light may use (W6.3). */
const MAX_SHADOW_CASCADES = 4;

/** Default {@link DirectionalLightShadow.cascadeLambda}. */
const DEFAULT_CASCADE_LAMBDA = 0.5;

/** Default {@link DirectionalLightShadow.cascadeDistance}, in metres. */
const DEFAULT_CASCADE_DISTANCE = 100;

/** r187 `UnsignedByteType` — default `LightShadow.mapType`. */
const THREE_UNSIGNED_BYTE_TYPE = 1009;

/** Rejects a cascade count outside the integers `1…4` (§85). */
function requireCascades(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > MAX_SHADOW_CASCADES) {
    throw new RangeError(
      `Light shadow cascades must be an integer in 1…${String(MAX_SHADOW_CASCADES)}; ` +
        `got ${String(value)} (§69, §85).`,
    );
  }
  return value;
}

/** Rejects a value outside `0…1` (§85). */
function requireUnit(name: string, value: number): number {
  if (requireFinite(name, value) < 0 || value > 1) {
    throw new RangeError(
      `Light ${name} must be in 0…1; got ${String(value)} (§85).`,
    );
  }
  return value;
}

/**
 * Default shadow-map edge in texels. §69 states no number and Appendix A pins
 * no shadow defaults, so this is a recorded decision: 1024² is one megatexel
 * — a 4 MB depth attachment — which is the largest map that is unremarkable on
 * every WebGL 2 device the §90 compatibility tables name, and the size at
 * which a 20 m volume gives roughly 2 cm texels.
 */
const DEFAULT_SHADOW_MAP_SIZE = 1024;

/**
 * Default constant depth bias. Chosen against the other two defaults: a 20 m
 * volume over a 100 m depth range on a 24-bit map needs about `1.5e-3` of
 * clip-space depth to clear its own quantization on a moderately sloped
 * surface. An author who changes `extent` or `far` by an order of magnitude
 * should expect to revisit it — which is the reason §69 makes it a control.
 */
const DEFAULT_BIAS = 0.0015;

/** Default half-extent of the shadow volume, in metres (§40). */
const DEFAULT_SHADOW_EXTENT = 10;

/** Default near plane of the shadow volume, matching §97's camera default. */
const DEFAULT_NEAR = 0.1;

/** Default far plane of the shadow volume, in metres (§40). */
const DEFAULT_FAR = 100;

/** Rejects a non-positive light parameter (§85); `requireFinite` runs first. */
function requirePositive(name: string, value: number): number {
  if (requireFinite(name, value) <= 0) {
    throw new RangeError(
      `Light ${name} must be positive; got ${String(value)} (§85).`,
    );
  }
  return value;
}

/**
 * Largest {@link DirectionalLightShadow.mapSize} and
 * {@link PunctualLightShadow.mapSize}, in texels. A renderer allocates a depth
 * attachment of `mapSize²` texels per tile, so the edge a light (or the file
 * it was loaded from) may ask for is bounded. 16384 is the largest drawing
 * surface edge `@fourjs/render` accepts (`MAXIMUM_SURFACE_DIMENSION`) and the
 * largest 2D texture common WebGL 2 and WebGPU devices allocate.
 */
export const MAXIMUM_SHADOW_MAP_SIZE = 16384;

/**
 * Rejects a shadow-map size that is not an integer in
 * `1…`{@link MAXIMUM_SHADOW_MAP_SIZE} (§85).
 */
function requireMapSize(value: number): number {
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAXIMUM_SHADOW_MAP_SIZE
  ) {
    throw new RangeError(
      "Light shadow mapSize must be a finite integer of at least 1 and at " +
        `most ${String(MAXIMUM_SHADOW_MAP_SIZE)}; got ${String(value)} ` +
        "(§69, §85).",
    );
  }
  return value;
}

/** Rejects a shadow parameter that is not a positive integer (§85). */
function requirePositiveInteger(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(
      `Light ${name} must be a finite integer of at least 1; got ` +
        `${String(value)} (§69, §85).`,
    );
  }
  return value;
}

/** Rejects a shadow volume whose planes do not bound anything (§85). */
function requireOrderedPlanes(near: number, far: number): void {
  if (!(near < far)) {
    throw new RangeError(
      `Light shadow near (${String(near)}) must be less than far (${String(far)}) (§69, §85).`,
    );
  }
}

/**
 * Scratch for {@link DirectionalLight.computeShadowMatrix} — the light's view
 * matrix, composed once per call and never escaping (plan D7).
 */
const shadowViewScratch = new Matrix4();
const projectorOrigin = /* @__PURE__ */ new Vector3();
const projectorRight = /* @__PURE__ */ new Vector3();
const projectorUp = /* @__PURE__ */ new Vector3();
const cameraRight = /* @__PURE__ */ new Vector3();

function setProjectorFrame(light: SpotLight, axis: Vector3): void {
  const up = light.shadow.cameraUp;
  const transform = up
    ? shadowViewScratch.lookAt(projectorOrigin, axis, up)
    : resolveWorldTransform(light);
  cameraRight.setFromMatrixColumn(transform, 0);
  if (Math.abs(axis.y) > 0.999) projectorUp.set(0, 0, 1);
  else projectorUp.set(0, 1, 0);
  projectorRight.crossVectors(axis, projectorUp).normalize();
  projectorUp.crossVectors(projectorRight, axis);
}

/** Construction arguments of {@link DirectionalLight} (§68). */
export interface DirectionalLightOptions {
  /**
   * Initial color, copied into the light's own array as linear-light RGB.
   * A CSS string is parsed as sRGB and decoded first (§60a). Defaults to
   * white `[1, 1, 1]`, §68's own example value.
   */
  color?: LightColorInput;
  /**
   * Initial {@link DirectionalLight.intensity}. Defaults to `1`, so an
   * unconfigured light contributes exactly its color (decision, 2026-08-04:
   * §68's example `intensity: 3` is illustrative and Appendix A pins no light
   * defaults; `1` is the multiplicative identity).
   */
  intensity?: number;
  /**
   * Initial {@link DirectionalLight.castShadow} — §68's own example field,
   * driving §69's machinery. Defaults to `false`; see the property.
   */
  castShadow?: boolean;
  /**
   * Initial {@link DirectionalLight.shadow} settings (§69). Omitted fields
   * take {@link DirectionalLightShadow}'s documented defaults, and the record
   * is constructed whether or not the light casts — so configuring a light
   * before switching it on is a plain assignment rather than an allocation.
   */
  shadow?: DirectionalLightShadowOptions;
}

/**
 * Resolves a light colour option to a stored linear-light {@link ColorRGB}.
 * Numeric tuples are copied as-is (already linear); CSS strings are parsed
 * as sRGB and decoded (§60a) so the GPU still sees the same uniform type.
 */
function resolveLightColor(color: LightColorInput | undefined): ColorRGB {
  const rgb =
    typeof color === "string"
      ? srgbToLinearRGB(parseColorRGB(color), [0, 0, 0])
      : (color ?? [1, 1, 1]);
  return [
    requireFinite("color red", rgb[0]),
    requireFinite("color green", rgb[1]),
    requireFinite("color blue", rgb[2]),
  ];
}

/** Rejects non-finite light parameters (§85). */
function requireFinite(name: string, value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `Light ${name} must be finite; got ${String(value)} ` +
        "(§85: NaN and infinite values).",
    );
  }
  return value;
}

/**
 * A light infinitely far away, shining uniformly along its node's −Z world
 * axis (§68) — sunlight.
 *
 * ```ts
 * const sun = new DirectionalLight({ color: [1, 0.98, 0.9], intensity: 3 });
 * // Shine down −Y: rotate the node's −Z axis onto it (−π/2 about X, §7a).
 * sun.transform.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
 * scene.add(sun);
 * ```
 *
 * A frame shades with **at most one** directional light — the first one in
 * scene-graph order (see `@fourjs/render`'s `collectSceneLights`); further
 * directional lights are still ignored, for the reason the module header
 * gives. {@link PointLight} and {@link SpotLight} are how a scene gets more
 * than one lamp (R-17, 2026-08-09). Visibility
 * follows §6 exactly as it does for drawables: a light under a `visible =
 * false` or `enabled = false` ancestor (or itself hidden or disabled) does
 * not illuminate.
 *
 * There is no version counter, unlike materials and geometry: light uniforms
 * are a handful of floats uploaded per view per frame, so there is no backend
 * cache to invalidate — `color` and `intensity` may simply be written
 * (non-finite values excepted, §85) and take effect next frame.
 */
export class DirectionalLight extends Node {
  /**
   * The brand `@fourjs/render`'s light collection recognises — a literal `true`,
   * one property load per node, exactly as `ParticleDrawable.isParticleDrawable`.
   */
  readonly isDirectionalLight = true as const;

  /**
   * Straight RGB in 0…1; white by default. The array instance is `readonly`
   * — write *into* it — because the renderer may read it every frame and
   * replacing the array would leave a captured reference stale.
   */
  readonly color: ColorRGB;

  /**
   * Scalar multiplier on {@link DirectionalLight.color} (§68). Dimensionless
   * in this tier — §68's "physically coherent units where practical" is
   * staged with the module's dated note. Values outside 0…1 are the point
   * (sunlight is bright); negative values pass through un-clamped like every
   * other color component (WP-3.3's no-silent-rewrites decision). Must be
   * finite; validated at construction, and by contract when written directly.
   */
  intensity: number;

  /**
   * Whether this light casts shadows (§68's example field, §69's feature).
   * **Defaults to `false`.**
   *
   * ```ts
   * const sun = new DirectionalLight({ intensity: 3, castShadow: true });
   * sun.shadow.extent = 15;
   * ```
   *
   * `false` by default because a shadow map is a *whole extra pass* — a
   * depth-only rendering of every caster into an off-screen surface, plus a
   * comparison per shaded fragment — and §61 is explicit that a renderer does
   * not silently spend that. It is also what makes the flag honest as a
   * capability marker: a scene that never sets it emits, to the byte, the GL
   * call sequence it emitted before §69 existed (`multi-light`'s technique,
   * one packet on).
   *
   * At most **one** light casts in a frame, and it is the same one that lights
   * it: `@fourjs/render`'s `collectSceneLights` takes the first visible, enabled
   * directional light in scene-graph order (§33 — authored order decides, not
   * proximity or brightness) and reads this flag off *that* light. A second
   * directional light with `castShadow` set is ignored exactly as its
   * *lighting* is ignored; §69's shadow atlas is what changes that.
   *
   * A plain boolean, not an accessor: there is no invalid value, and R-12's
   * "render state is read per draw, never cached" makes a version bump
   * pointless (F14's rule for the §57 booleans, applied here).
   */
  castShadow: boolean;

  /**
   * Resolution, bias, and volume of this light's shadow map (§69) — see
   * {@link DirectionalLightShadow}.
   *
   * Always present, whatever {@link DirectionalLight.castShadow} says, so that
   * `light.shadow.mapSize = 2048` needs no null check and no allocation on the
   * frame that first switches shadows on. The instance is `readonly` for the
   * reason {@link DirectionalLight.color} is: the renderer may read it every
   * frame, and replacing the object would leave a captured reference stale.
   */
  readonly shadow: DirectionalLightShadow;

  constructor(options: DirectionalLightOptions = {}) {
    super();
    this.color = resolveLightColor(options.color);
    this.intensity = requireFinite("intensity", options.intensity ?? 1);
    this.castShadow = options.castShadow ?? false;
    this.shadow = new DirectionalLightShadow(options.shadow);
  }

  /**
   * Writes this light's **shadow view-projection** — the matrix that takes a
   * world-space point into the shadow map's clip space — into `out` and
   * returns it (§69, §7b's `out`-parameter convention).
   *
   * ```text
   * out = orthographic(−extent, extent, −extent, extent, near, far)
   *     · inverse(worldMatrix)
   * ```
   *
   * The right factor is the light's **view matrix**, derived exactly as
   * `Camera.updateViewMatrix` derives a camera's — the inverse of the resolved
   * world matrix — so the map is rendered from the light's world position,
   * along its −Z axis, with its +Y as up, and any rig that aims a camera aims
   * this. The left factor is the orthographic box
   * {@link DirectionalLightShadow} documents; a directional light's rays are
   * parallel, so the projection is orthographic and nothing here needs a field
   * of view.
   *
   * `depthRange` is WebGL 2's `[-1, 1]` (plan D8, §120's MVP backend), the
   * default `Matrix4.setOrthographic` already applies; a `"zero-to-one"`
   * backend gets its own overload with the packet that ships it.
   *
   * World transforms are resolved on demand, exactly as
   * {@link Node.getWorldDirection} resolves them. A degenerate
   * light — zero scale up the chain — has a **singular** world matrix, and
   * `Matrix4.invert` documents that it leaves such a matrix unchanged rather
   * than producing `NaN`: the result is a finite matrix describing a collapsed
   * volume that nothing can be inside, so the map comes out empty and every
   * receiver reads as lit. Like a degenerate camera (§47), it costs the frame
   * its shadow rather than its existence, and poisons nothing downstream.
   *
   * Allocates nothing: the view matrix is composed into module scratch.
   */
  computeShadowMatrix(out: Matrix4): Matrix4 {
    const shadow = this.shadow;
    shadowViewScratch.copy(resolveWorldTransform(this)).invert();
    return out
      .setOrthographic(
        -shadow.extent,
        shadow.extent,
        -shadow.extent,
        shadow.extent,
        shadow.near,
        shadow.far,
      )
      .multiply(shadowViewScratch);
  }
}

/** Construction arguments of {@link HemisphereLight} (§68). */
export interface HemisphereLightOptions {
  /**
   * Initial sky colour, copied as linear-light RGB. A CSS string is parsed
   * as sRGB and decoded first (§60a). Defaults to white `[1, 1, 1]`.
   */
  color?: LightColorInput;
  /**
   * Initial ground colour, copied as linear-light RGB. A CSS string is
   * parsed as sRGB and decoded first (§60a). Defaults to black `[0, 0, 0]`,
   * so an unconfigured light is "white sky, no ground fill".
   */
  groundColor?: LightColorInput;
  /**
   * Initial {@link HemisphereLight.intensity}. Defaults to `1` — the
   * multiplicative identity, exactly as {@link DirectionalLightOptions}
   * defaults it.
   */
  intensity?: number;
}

/**
 * A two-colour directional ambient term (§68) — sky above, ground below.
 *
 * ```ts
 * const hemi = new HemisphereLight({
 *   color: [0.6, 0.7, 1],
 *   groundColor: [0.3, 0.2, 0.1],
 *   intensity: 0.4,
 * });
 * scene.add(hemi);
 * ```
 *
 * Not a punctual lamp: there is no position in the shade, no falloff, and
 * no `castShadow`. The node's **+Y world axis** is the sky direction
 * (documented on the module header); `color × intensity` is the sky
 * irradiance and `groundColor × intensity` is the ground irradiance, both
 * already divided by π (R-13), and a fragment mixes them by
 * `0.5 · n·up + 0.5`. Visible hemispheres add together. A
 * hemisphere under a hidden or disabled ancestor does not illuminate.
 *
 * On a `StandardMaterial` the term reaches the **diffuse lobe only**, the
 * same rule `Scene.ambientLight` follows, so a pure metal under hemisphere
 * alone stays black until IBL exists.
 */
export class HemisphereLight extends Node {
  /**
   * The brand `@fourjs/render`'s light collection recognises — a literal
   * `true`, one property load per node, exactly as
   * `DirectionalLight.isDirectionalLight`.
   */
  readonly isHemisphereLight = true as const;

  /**
   * Sky colour, straight RGB in 0…1; white by default. The array instance
   * is `readonly` — write *into* it — because the renderer may read it
   * every frame and replacing the array would leave a captured reference
   * stale.
   */
  readonly color: ColorRGB;

  /**
   * Ground colour, straight RGB in 0…1; black by default. Same ownership
   * rule as {@link HemisphereLight.color}.
   */
  readonly groundColor: ColorRGB;

  /**
   * Scalar multiplier on both colours (§68). Dimensionless in this tier;
   * must be finite. Validated at construction, and by contract when
   * written directly.
   */
  intensity: number;

  constructor(options: HemisphereLightOptions = {}) {
    super();
    this.color = resolveLightColor(options.color);
    this.groundColor = resolveLightColor(options.groundColor ?? [0, 0, 0]);
    this.intensity = requireFinite("intensity", options.intensity ?? 1);
  }

  /**
   * Writes this light's **sky direction** — the node's +Y axis in world
   * space — into `out` and returns it (§7b's `out`-parameter convention).
   *
   * +Y is §7a's world up, so an unrotated hemisphere is sky-above /
   * ground-below without a rotation. Ancestor scale is divided out by the
   * normalize; a degenerate chain yields the zero vector rather than
   * `NaN`, matching {@link Node.getWorldDirection}.
   *
   * Allocates nothing: the basis column is read from the resolved world
   * matrix.
   */
  getWorldUp(out: Vector3): Vector3 {
    const elements = resolveWorldTransform(this).elements;
    // Column-major Matrix4 (§7b): column 1 — elements 4, 5, 6 — is this
    // node's local +Y axis in world space.
    out.set(elements[4], elements[5], elements[6]);
    return out.normalize();
  }
  /** Adds the constant and linear components of this world-space diffuse hemisphere. */
  addHemisphereCoefficients(sh: Float32Array, axis: Vector3): void {
    this.getWorldUp(axis);
    const scale = this.intensity * 0.5;
    for (let i = 0; i < 3; i++) {
      const sky = this.color[i],
        ground = this.groundColor[i];
      const slope = (sky - ground) * scale;
      sh[i] += (sky + ground) * scale;
      sh[i + 3] += slope * axis.y;
      sh[i + 6] += slope * axis.z;
      sh[i + 9] += slope * axis.x;
    }
  }
}

/** Dimensions and emitted linear radiance of a one-sided rectangular light. */
export interface RectAreaLightOptions {
  /** Linear RGB or a supported color string. Defaults to white. */
  color?: LightColorInput;
  /** Radiance multiplier per unit area. Defaults to one. */
  intensity?: number;
  /** Full local X extent in world units. Defaults to ten. */
  width?: number;
  /** Full local Y extent in world units. Defaults to ten. */
  height?: number;
}

/** A finite rectangular emitter centered at the origin of its local XY plane, shining toward local −Z. */
export class RectAreaLight extends Node {
  /** Identifies the rectangular emitter during light collection. */
  readonly isRectAreaLight = true;
  /** Linear RGB emission. */
  readonly color: ColorRGB;
  /** Radiance per unit projected area. */
  intensity: number;
  /** Full width along local X. */
  width: number;
  /** Full height along local Y. */
  height: number;
  constructor(options: RectAreaLightOptions = {}) {
    super();
    this.color = resolveLightColor(options.color);
    this.intensity = requireNonNegative("intensity", options.intensity ?? 1);
    this.width = requireNonNegative("width", options.width ?? 10);
    this.height = requireNonNegative("height", options.height ?? 10);
  }

  /** Packs radiance, world center and half-edge vectors into one native positional light slot.
   * @internal
   */
  writeLightSlot(
    slot: {
      punctualPositions: Float32Array;
      punctualDirections: Float32Array;
      punctualParams: Float32Array;
      punctualColors: Float32Array;
    },
    index: number,
  ): void {
    const e = resolveWorldTransform(this).elements;
    const vectorOffset = index * 3,
      parameterOffset = index * 4;
    for (let i = 0; i < 3; i++) {
      slot.punctualPositions[vectorOffset + i] = e[12 + i];
      slot.punctualDirections[vectorOffset + i] = e[i] * this.width * 0.5;
      slot.punctualParams[parameterOffset + i] = e[4 + i] * this.height * 0.5;
      slot.punctualColors[vectorOffset + i] = this.color[i] * this.intensity;
    }
    slot.punctualParams[parameterOffset + 3] = -1;
  }
}

const DIFFUSE_PROBE_WEIGHTS = [
  0.282095, 0.325735, 0.325735, 0.325735, 0.273137, 0.273137, 0.078848,
  0.273137, 0.136569,
];

/** A world-space, second-order diffuse radiance probe. Visible probes add together. */
export class LightProbe extends Node {
  readonly isLightProbe = true;
  readonly sh: SphericalHarmonics3;
  intensity: number;

  constructor(sh = new SphericalHarmonics3(), intensity = 1) {
    super();
    this.sh = sh;
    this.intensity = requireFinite("intensity", intensity);
  }
  /** Accumulates cosine-convolved RGB polynomial terms into 27 packed components.
   * The factors include the Lambertian 1/π in the renderer's light convention.
   * Ambient-only sources may contribute to the optional separate ambient sum.
   */
  addDiffuseCoefficients(out: Float32Array, _ambient?: number[]): void {
    for (let i = 0; i < 9; i++) {
      const { x, y, z } = this.sh.coefficients[i];
      const w = DIFFUSE_PROBE_WEIGHTS[i] * this.intensity;
      out[3 * i] += x * w;
      out[3 * i + 1] += y * w;
      out[3 * i + 2] += z * w;
    }
  }
}

/** Rejects a negative light parameter (§85); `requireFinite` runs first. */
function requireNonNegative(name: string, value: number): number {
  if (requireFinite(name, value) < 0) {
    throw new RangeError(
      `Light ${name} must not be negative; got ${String(value)} (§85).`,
    );
  }
  return value;
}

/** Construction arguments shared by {@link PointLight} and {@link SpotLight}. */
export interface PunctualLightOptions {
  /** Optional authored distance exponent with a squared cutoff window and smooth spot penumbra. */
  decay?: number;
  /**
   * Initial color, copied into the light's own array as linear-light RGB.
   * A CSS string is parsed as sRGB and decoded first (§60a). Defaults to
   * white `[1, 1, 1]`, §68's own example value.
   */
  color?: LightColorInput;
  /**
   * Initial {@link PunctualLight.intensity}. Defaults to `1` — the
   * multiplicative identity, exactly as {@link DirectionalLightOptions}
   * defaults it.
   */
  intensity?: number;
  /**
   * Initial {@link PunctualLight.range}, in metres (§40). Defaults to `0`,
   * which means **unbounded**.
   */
  range?: number;
  /**
   * Initial {@link PunctualLight.castShadow} (§69; W6.3). Defaults to `false`.
   */
  castShadow?: boolean;
  /**
   * Initial {@link PunctualLight.shadow} settings. Omitted fields take
   * {@link PunctualLightShadow}'s defaults.
   */
  shadow?: PunctualLightShadowOptions;
}

/** Construction arguments of {@link PunctualLightShadow} (§69; W6.3). */
export interface PunctualLightShadowOptions {
  /** Optional world-space roll reference for the spot shadow camera. */
  cameraUp?: Vector3;
  /** Initial {@link PunctualLightShadow.mapSize}. Defaults to `1024`. */
  mapSize?: number;
  /** Initial {@link PunctualLightShadow.bias}. Defaults to `0.001`. */
  bias?: number;
  /** Initial {@link PunctualLightShadow.normalBias}. Defaults to `0.02`. */
  normalBias?: number;
  /** Whether the renderer refreshes this shadow each frame. Defaults to true. */
  autoUpdate?: boolean;
  /** Initial shadow strength, defaulting to full occlusion. */
  intensity?: number;
  /** Initial {@link PunctualLightShadow.near}. Defaults to `0.1`. */
  near?: number;
  /** Initial {@link PunctualLightShadow.far}. Defaults to `50`. */
  far?: number;
  /** Initial {@link PunctualLightShadow.radius}. Defaults to `1`. */
  radius?: number;
  /** Initial {@link PunctualLightShadow.blurSamples}. Defaults to `8`. */
  blurSamples?: number;
  /** Initial {@link PunctualLightShadow.mapType}. Defaults to `1009`. */
  mapType?: number;
}

/**
 * How a {@link PointLight} or {@link SpotLight} casts (§69; W6.3,
 * 2026-11-04) — the perspective-shadow counterpart of
 * {@link DirectionalLightShadow}.
 *
 * ```ts
 * const lamp = new PointLight({ intensity: 6, castShadow: true });
 * lamp.shadow.far = 30;
 * ```
 *
 * A spot light renders **one** perspective map along its cone axis (field of
 * view `2 × outerConeAngle`, clamped to 160°); a point light renders **six**
 * 90° cube faces, so it costs six tiles of the frame's shadow atlas. All maps
 * share one atlas texture per frame, tiled at the largest `mapSize` of any
 * caster. At most `MAX_SHADOWED_PUNCTUAL_LIGHTS` (`@fourjs/render`, 4) punctual lights cast per
 * frame — the first in scene-graph order (§33) — and the rest shade unshadowed
 * with one development warning.
 *
 * `bias` is a fraction of the `near…far` range *measured in linear depth*
 * (so, as with the directional light, a clip-space-depth-like 0…1 number whose
 * metric size is `bias × (far − near)`); `normalBias` is in metres.
 * Every property is a validated accessor, the F14 policy.
 */
export class PunctualLightShadow {
  /** World-space spot camera roll reference. Point shadows always face the six cube directions. */
  declare cameraUp?: Vector3;
  #mapSize: number;

  #bias: number;

  #normalBias: number;
  /** Refresh shadow depth on every rendered frame. */
  autoUpdate: boolean;
  /** Request one update on the next successful shadow pass. */
  needsUpdate = false;
  #intensity = 1;
  /** Fraction of the filtered occlusion applied by this light, between zero and one. */
  get intensity(): number {
    return this.#intensity;
  }
  set intensity(value: number) {
    this.#intensity = requireUnit("shadow intensity", value);
  }

  #near: number;

  #far: number;

  #radius: number;

  #blurSamples: number;

  #mapType: number;

  constructor(options: PunctualLightShadowOptions = {}) {
    if (options.cameraUp) this.cameraUp = options.cameraUp.clone();
    this.#mapSize = requireMapSize(options.mapSize ?? DEFAULT_SHADOW_MAP_SIZE);
    this.#bias = requireFinite(
      "shadow bias",
      options.bias ?? DEFAULT_PUNCTUAL_BIAS,
    );
    this.autoUpdate = options.autoUpdate ?? true;
    this.intensity = options.intensity ?? 1;
    this.#normalBias = requireNonNegative(
      "shadow normalBias",
      options.normalBias ?? DEFAULT_PUNCTUAL_NORMAL_BIAS,
    );
    this.#near = requirePositive("shadow near", options.near ?? DEFAULT_NEAR);
    this.#far = requirePositive(
      "shadow far",
      options.far ?? DEFAULT_PUNCTUAL_FAR,
    );
    requireOrderedPlanes(this.#near, this.#far);
    this.#radius = requireNonNegative("shadow radius", options.radius ?? 1);
    this.#blurSamples = requirePositiveInteger(
      "shadow blurSamples",
      options.blurSamples ?? 8,
    );
    this.#mapType = requirePositiveInteger(
      "shadow mapType",
      options.mapType ?? THREE_UNSIGNED_BYTE_TYPE,
    );
  }

  /** Edge of each square map (per cube face) in texels; a positive integer. */
  get mapSize(): number {
    return this.#mapSize;
  }

  set mapSize(value: number) {
    this.#mapSize = requireMapSize(value);
  }

  /** Depth bias as a fraction of `far − near` (linear depth); any finite number. */
  get bias(): number {
    return this.#bias;
  }

  set bias(value: number) {
    this.#bias = requireFinite("shadow bias", value);
  }

  /** Receiver offset along its normal, in metres; finite and non-negative. */
  get normalBias(): number {
    return this.#normalBias;
  }

  set normalBias(value: number) {
    this.#normalBias = requireNonNegative("shadow normalBias", value);
  }

  /** r187 `LightShadow.radius` — PCF/VSM filter radius in shadow-map texels. */
  get radius(): number {
    return this.#radius;
  }

  set radius(value: number) {
    this.#radius = requireNonNegative("shadow radius", value);
  }

  /** r187 `LightShadow.blurSamples` — VSM blur sample count. */
  get blurSamples(): number {
    return this.#blurSamples;
  }

  set blurSamples(value: number) {
    this.#blurSamples = requirePositiveInteger("shadow blurSamples", value);
  }

  /** r187 `LightShadow.mapType` — depth texture type (`UnsignedByteType` = 1009). */
  get mapType(): number {
    return this.#mapType;
  }

  set mapType(value: number) {
    this.#mapType = requirePositiveInteger("shadow mapType", value);
  }

  /** Near plane of the perspective map(s), metres; positive and below `far`. */
  get near(): number {
    return this.#near;
  }

  set near(value: number) {
    const near = requirePositive("shadow near", value);
    requireOrderedPlanes(near, this.#far);
    this.#near = near;
  }

  /** Far plane of the perspective map(s), metres; positive and above `near`. */
  get far(): number {
    return this.#far;
  }

  set far(value: number) {
    const far = requirePositive("shadow far", value);
    requireOrderedPlanes(this.#near, far);
    this.#far = far;
  }
}

/** Default punctual constant bias (fraction of the linear depth range). */
const DEFAULT_PUNCTUAL_BIAS = 0.001;

/** Default punctual normal bias, in metres. */
const DEFAULT_PUNCTUAL_NORMAL_BIAS = 0.02;

/** Default punctual far plane, in metres. */
const DEFAULT_PUNCTUAL_FAR = 50;

/**
 * The shared half of §68's two *positional* light types — a light that has a
 * place in the world and fades with distance from it (R-17, 2026-08-09).
 *
 * Abstract because §68 has no "punctual light" of its own: the class exists so
 * that {@link PointLight} and {@link SpotLight} cannot disagree about what
 * `color × intensity` means, how `range` windows the falloff, or where the
 * light *is*. Concrete subclasses add only what distinguishes them, which for
 * a spot light is exactly a cone.
 *
 * ## Falloff (§68, "physically coherent units where practical")
 *
 * Irradiance at distance `d` is `color × intensity / d²` — the inverse-square
 * law, unmodified, because a point emitter genuinely obeys it and any
 * "smoother" curve would be an art direction rather than a light. The one
 * departure is {@link PunctualLight.range}, glTF's `KHR_lights_punctual`
 * window:
 *
 * ```text
 * attenuation = clamp(1 − (d / range)⁴, 0, 1) / d²          range > 0
 * attenuation = 1 / d²                                       range = 0
 * ```
 *
 * The window is a **culling aid, not physics**: it drives the contribution
 * smoothly to exactly zero at `d = range` so a renderer may one day skip the
 * light beyond it without a visible seam. `range = 0` — the default — declares
 * that no such cut-off exists, which is why the default is the honest one.
 *
 * The `1/d²` term is evaluated in the shader with `d²` floored at a tiny
 * epsilon, so a surface *at* the light's exact position renders very bright
 * rather than `NaN`; the floor lives where the division does, the placement
 * rule R-13 fixed for `roughness`.
 */
export abstract class PunctualLight extends Node {
  /**
   * The brand `@fourjs/render`'s light collection recognises — a literal `true`,
   * one property load per node, exactly as `DirectionalLight.isDirectionalLight`.
   */
  readonly isPunctualLight = true as const;

  /** Which of §68's positional types this is; fixed by the subclass. */
  abstract readonly lightType: "point" | "spot";

  /**
   * Straight linear-light RGB in 0…1; white by default. The array instance is
   * `readonly` — write *into* it — for the reason
   * {@link DirectionalLight.color} records.
   */
  readonly color: ColorRGB;

  /**
   * Scalar multiplier on {@link PunctualLight.color} (§68): the irradiance,
   * over π, this light delivers to a surface **one metre away and facing it**
   * (see the module header). Must be finite; negatives pass through
   * un-clamped, like every other authored colour component.
   */
  intensity: number;

  /**
   * Distance in metres (§40) at which this light's contribution reaches
   * exactly zero, or `0` for **unbounded** — see the class header for the
   * window this switches on. Must be finite and non-negative.
   */
  range: number;
  /** Explicit decay exponent selects the smooth authored falloff; undefined retains the native inverse-square window. */
  declare decay?: number;

  /**
   * Whether this light casts a shadow (§69; W6.3). **Defaults to `false`** for
   * the reason {@link DirectionalLight.castShadow} gives: a map is a whole
   * extra pass per face. A spot costs one map and a point light six, in the
   * frame's shared atlas; at most `MAX_SHADOWED_PUNCTUAL_LIGHTS` (`@fourjs/render`, 4) cast per
   * frame, the first in scene-graph order.
   */
  castShadow: boolean;

  /** Resolution, bias, and planes of this light's shadow maps (§69). */
  readonly shadow: PunctualLightShadow;

  constructor(options: PunctualLightOptions = {}) {
    super();
    this.color = resolveLightColor(options.color);
    this.intensity = requireFinite("intensity", options.intensity ?? 1);
    this.range = requireNonNegative("range", options.range ?? 0);
    if (options.decay !== undefined)
      this.decay = requireNonNegative("decay", options.decay);
    this.castShadow = options.castShadow ?? false;
    this.shadow = new PunctualLightShadow(options.shadow);
  }

  /**
   * Writes this light's world-space position into `out` and returns it (§7b's
   * `out`-parameter convention) — the translation column of the resolved world
   * matrix.
   *
   * World transforms are resolved on demand, exactly as
   * {@link Node.getWorldDirection} resolves them: O(depth),
   * version-cached, so the render path's prior resolve pass makes this a few
   * comparisons. Unlike a direction, a position needs no normalization and has
   * no degenerate case — a light under a zero scale still sits somewhere.
   */
  getWorldPosition(out: Vector3): Vector3 {
    const elements = resolveWorldTransform(this).elements;
    // Column-major Matrix4 (§7b): elements 12, 13, 14 are the translation.
    return out.set(elements[12], elements[13], elements[14]);
  }
}

/**
 * An omnidirectional light at a point in space (§68) — a bare bulb.
 *
 * ```ts
 * const lamp = new PointLight({ color: [1, 0.9, 0.75], intensity: 4, range: 12 });
 * lamp.transform.position.set(0, 3, 0);
 * scene.add(lamp);
 * ```
 *
 * Everything about it is {@link PunctualLight}'s; the class adds only the
 * discriminant. Visibility follows §6 exactly as a drawable's does: a light
 * under a `visible = false` or `enabled = false` ancestor does not illuminate.
 * There is no version counter, for the reason {@link DirectionalLight} records
 * — light uniforms are a handful of floats uploaded per frame.
 *
 * A frame draws at most {@link @fourjs/render!MAX_PUNCTUAL_LIGHTS} point and
 * spot lights together; the rest are skipped, in a documented order, with one
 * warning. See `@fourjs/render`'s `collectSceneLights`.
 */
export class PointLight extends PunctualLight {
  readonly lightType = "point" as const;
}

/** A borrowed CPU-backed image for photometric profiles or projected spotlight color. */
export interface LightImageTexture {
  /** Stable resource identifier, including in scene texture catalogs. */
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly format?: string;
  readonly colorSpace?: string;
  readonly filter?: string;
  readonly data: Uint8Array | null;
  readonly version: number;
  readonly disposed: boolean;
}

/** Borrowed angular radiance texture used for IES photometry. */
export type IesAngularTexture = LightImageTexture;

/** Construction arguments of {@link SpotLight} (§68). */
export interface SpotLightOptions extends PunctualLightOptions {
  /** RGB slide projected inside the spot shadow lens. */
  projectorMap?: LightImageTexture | null;
  /** Apply a rectangular projector footprint using the spot shadow lens. */
  projector?: boolean;
  /** Angular radiant intensity profile. A null map uses the analytic cone. */
  iesMap?: IesAngularTexture | null;
  /**
   * Initial {@link SpotLight.innerConeAngle}, in radians (§7a). Defaults to
   * `0` — glTF `KHR_lights_punctual`'s default, i.e. a cone that fades from
   * its axis outward with no fully-lit core.
   */
  innerConeAngle?: number;
  /**
   * Initial {@link SpotLight.outerConeAngle}, in radians (§7a). Defaults to
   * `Math.PI / 4`, glTF's default: a 90° cone.
   */
  outerConeAngle?: number;
}

/**
 * A point light restricted to a cone about its node's −Z axis (§68).
 *
 * ```ts
 * const spot = new SpotLight({
 *   intensity: 8,
 *   outerConeAngle: Math.PI / 6,
 *   innerConeAngle: Math.PI / 8,
 * });
 * spot.transform.position.set(0, 4, 0);
 * // Aim it down −Y, exactly as a directional light is aimed (§7a).
 * spot.transform.rotation.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
 * scene.add(spot);
 * ```
 *
 * ## The cone (§7a: half-angles, in radians)
 *
 * Both angles are measured from the axis, not across the cone, and both are
 * glTF `KHR_lights_punctual`'s — the same parameterization a loaded asset
 * carries, so an importer assigns them straight across. Inside
 * `innerConeAngle` the light is at full strength; between the two it falls off
 * smoothly; outside `outerConeAngle` it contributes nothing:
 *
 * ```text
 * t = clamp((cos θ − cos outer) / (cos inner − cos outer), 0, 1)
 * ```
 *
 * Nothing here clamps or reorders the two angles (WP-3.3's no-silent-rewrites
 * rule). `inner ≥ outer` is therefore expressible and means a **hard-edged**
 * cone: `@fourjs/render` divides by `max(cos inner − cos outer, 1e-6)`, which
 * turns the ramp into a step rather than into a division by zero. An angle
 * past `π/2` is likewise expressible and lights a hemisphere or more — a
 * floodlight, not an error.
 */
export class SpotLight extends PunctualLight {
  /** Use a rectangular projection and the shadow lens aspect for direct lighting. */
  projector: boolean;
  /** Borrowed CPU-backed RGBA8 image projected onto direct illumination. */
  projectorMap: LightImageTexture | null;
  /** Explicit shadow camera lens. Its far plane tracks a positive emitter range. */
  declare shadowProjection?: {
    readonly focus: number;
    readonly aspect: number;
  };
  readonly lightType = "spot" as const;
  /** Peak-normalized photometry. Polar angle runs across X, azimuth across Y. */
  iesMap: IesAngularTexture | null;

  /** Half-angle of the fully-lit core, in radians (§7a). See the class header. */
  innerConeAngle: number;

  /** Half-angle at which the cone reaches zero, in radians (§7a). */
  outerConeAngle: number;

  /** Signed rotation of the projected image around the world-space cone axis, in radians. */
  getProjectorRoll(axis: Vector3): number {
    if (!this.shadow.cameraUp) return 0;
    setProjectorFrame(this, axis);
    return Math.atan2(
      -cameraRight.dot(projectorUp),
      cameraRight.dot(projectorRight),
    );
  }

  /** Writes the emitter roll relative to the shader's horizontal basis around its world-space axis.
   * @internal
   */
  writeIesFrame(parameters: Float32Array, offset: number, axis: Vector3): void {
    setProjectorFrame(this, axis);
    const a = cameraRight.dot(projectorRight),
      b = cameraRight.dot(projectorUp);
    // The pair angle carries roll and its magnitude carries the projection aspect.
    const scale =
      (this.shadowProjection?.aspect ?? 1) / (Math.hypot(a, b) || 1);
    parameters[offset + 1] = a * scale;
    parameters[offset + 2] = b * scale;
    parameters[offset + 3] = 3;
  }

  constructor(options: SpotLightOptions = {}) {
    super(options);
    this.projector = options.projector ?? false;
    this.projectorMap = options.projectorMap ?? null;
    this.iesMap = options.iesMap ?? null;
    this.innerConeAngle = requireFinite(
      "innerConeAngle",
      options.innerConeAngle ?? 0,
    );
    this.outerConeAngle = requireFinite(
      "outerConeAngle",
      options.outerConeAngle ?? Math.PI / 4,
    );
  }
}
