import { varianceShadowParams } from "./variance-shadows.js";
/**
 * Light collection (§68, §64) — scene graph in, one flat light state out.
 *
 * The lit pipeline (§120 "lighting") needs three things a render item does not
 * carry: the scene ambient term, and the direction and color of the
 * directional light. This module gathers them into a {@link SceneLights}
 * record once per frame, the backend-independent way `render-list.ts` gathers
 * draws — a backend uploads the record's values as uniforms and never walks
 * the scene itself.
 *
 * ## The tier (R-17, 2026-08-09)
 *
 * One walk collects three things:
 *
 * - the scene **ambient** term, read off the root only;
 * - the first visible, enabled **directional** light — the sun, with the
 *   dedicated uniforms and the shadow — plus up to
 *   {@link MAX_DIRECTIONAL_LIGHTS}` - 1` **extra** directionals (W5.1),
 *   packed after the punctual lights; scene-graph order decides (§33);
 * - **light layers** (W5.1): `collectSceneLights(root, out, layerMask)` keeps
 *   a light only if `light.layers & layerMask` is non-zero. The mask is
 *   *per frame*, not per item: backends share one light record across the
 *   frame's views, so a renderer passes the union of its views' layer masks.
 *   Per-item light lists would need a per-draw uniform in every shader
 *   family and are not supported;
 * - visible, enabled **hemisphere** lights — a two-colour
 *   directional ambient (sky / ground) beside the scene term. Exactly
 *   one, the same first-match rule;
 * - up to {@link MAX_PUNCTUAL_LIGHTS} **point, spot and rectangular** lights, flattened
 *   into the four packed arrays a backend uploads as uniform arrays.
 *
 * The primary directional shadow uses dedicated cascade uniforms. Additional
 * directional, point and spot shadows share projected records and atlas tiles.
 * ## Order, and what happens past the bound
 *
 * The walk is the depth-first, insertion-ordered traversal of §6 — the same
 * order `render-list.ts` builds draws in and the same "first match" rule
 * `Scene.find*` uses — with `visible` and `enabled` pruning **whole subtrees**.
 * A scene with more than {@link MAX_PUNCTUAL_LIGHTS} positional lights therefore
 * keeps the **first `MAX_PUNCTUAL_LIGHTS` in that order** and skips the rest:
 * a deterministic, authored, reproducible choice (§33), never "the nearest"
 * (which would flicker as the camera moves) and never "the brightest" (which
 * would flicker as a light animates). Sort by moving the nodes.
 *
 * The overflow is reported **once per root**. Development builds go
 * through {@link @fourjs/core!devWarnOnce} (A-4). Production keeps an
 * unconditional `console.warn`: a scene that quietly drops a lamp is
 * the bug nobody finds, and that message is worth more in a shipped
 * build than the bytes it costs (the 2026-08 decision, still in
 * force). Both paths dedup per root.
 *
 * ## Structural contracts, like `particles.ts`
 *
 * Lights are recognised by the {@link DirectionalLightSource} brand and the
 * ambient term is read off the root through {@link AmbientLightSource} —
 * duck-typing rather than `instanceof DirectionalLight` / `instanceof Scene`,
 * even though (unlike the particle case) the render → scene edge exists in
 * the frozen §3.1 matrix. The reason is one layer down: `@fourjs/render-webgl`
 * may depend on `core`, `math`, and `render` only, so its unit tests build
 * scenes from typed doubles, and an `instanceof` here would make a fake light
 * impossible to write there. Unlike the particle contract, drift *is* caught
 * at type level: this package depends on `@fourjs/scene`, and its unit tests
 * pin the real `DirectionalLight` and `Scene` against these shapes with plain
 * assignments.
 */

import { DEV, DEV_WARNING_PREFIX, devWarnOnce } from "@fourjs/core";
import { Matrix4, Vector3 } from "@fourjs/math";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "@fourjs/materials";
import { ShaderLightBindings, type ShaderBoundLight } from "./shader-light.js";
import { viewLayerMask } from "./render-list.js";
import {
  MAX_SHADOWED_PUNCTUAL_LIGHTS,
  MAX_SHADOW_CASCADES,
  MAX_SHADOW_TILES,
  SHADOW_ATLAS_MAX_EDGE,
  SHADOW_KIND_POINT,
  SHADOW_KIND_SPOT,
  computeAtlasGrid,
  fitDirectionalCascades,
  writeCubeFaceShadowMatrix,
  spotShadowFov,
  writeSpotShadowMatrix,
  type ShadowFitCamera,
} from "./shadow-atlas.js";
import {
  ALL_LAYERS,
  type LightProbe,
  type LightProbeGrid,
  type IesAngularTexture,
  type RectAreaLight,
  type PunctualLight,
  type LayerMask,
  type Node,
  type Viewport,
} from "@fourjs/scene";

/**
 * What the light collector reads from a directional light node — the
 * structural contract `@fourjs/scene`'s `DirectionalLight` satisfies (§68).
 */
export interface DirectionalLightSource {
  /** Smooth shared-cascade and far-plane fades for position-driven sunlight. */
  readonly isSunLight?: boolean;
  /**
   * The brand {@link collectSceneLights} recognises. A literal `true`, not a
   * method, so the check is one property load per node per frame — exactly
   * `ParticleDrawable.isParticleDrawable`'s design.
   */
  readonly isDirectionalLight: true;

  /**
   * Straight RGB in 0…1, in §60a's **linear-light working space** — uploaded to
   * the shader as it stands (the "no colour space attached" deferral this line
   * carried is resolved by R-15, 2026-08-08; an author with a CSS string decodes
   * it with `@fourjs/math`'s `srgbToLinearRGB(parseColorRGB(css), out)`).
   */
  readonly color: readonly [number, number, number];

  /** Scalar multiplier on the color (§68); dimensionless in this tier. */
  readonly intensity: number;

  /**
   * Writes the world-space unit vector the light travels along into `out`
   * and returns it. `@fourjs/scene`'s implementation derives it from the
   * node's world −Z axis; a double supplies whatever the test needs.
   */
  getWorldDirection(out: Vector3): Vector3;

  /**
   * Whether this light casts shadows (§69; R-18, 2026-08-09). Absent — like
   * every member below — reads as `false`.
   *
   * **Optional, and that is the compatibility contract**, not laziness: this
   * interface is satisfied structurally, and the doubles `@fourjs/render-webgl`'s
   * unit tests build were written before §69 existed. A required member here
   * would have broken every one of them at *compile* time, and a host's own
   * minimal light object at run time — while an optional one reads `undefined`,
   * which {@link collectSceneLights} resolves to "does not cast", i.e. exactly
   * the behaviour every scene had before this field.
   */
  readonly castShadow?: boolean;

  /**
   * Resolution and bias of this light's shadow map (§69) — the half
   * {@link SceneLights} carries through to a backend. `@fourjs/scene`'s
   * `DirectionalLightShadow` satisfies it; the volume controls it also carries
   * (`extent`, `near`, `far`) are consumed by
   * {@link DirectionalLightSource.computeShadowMatrix} and never reach a
   * backend, which is why they are not declared here.
   */
  readonly shadow?: DirectionalShadowSource;

  /**
   * Writes the light's world-space **shadow view-projection** into `out` and
   * returns it (§69) — see `@fourjs/scene`'s `DirectionalLight` for the
   * derivation. A light that offers no such method never casts, whatever
   * {@link DirectionalLightSource.castShadow} says: the matrix is the shadow.
   */
  computeShadowMatrix?(out: Matrix4): Matrix4;
}

/**
 * The two shadow numbers a backend needs per frame (§69) — the structural half
 * of `@fourjs/scene`'s `DirectionalLightShadow`.
 *
 * `mapSize` is here rather than derived because a backend has to *allocate* a
 * surface of that size before it can render into one, and `bias`/`normalBias`
 * because both are consumed by the fragment stage that samples it. Everything
 * else on §69's settings object shapes the matrix, which arrives already
 * multiplied out.
 */
export interface DirectionalShadowSource {
  /** Edge of the square shadow map in texels (§69 "configurable resolution"). */
  readonly mapSize: number;

  /** Constant depth offset, in clip-space depth units (§69 "bias"). */
  readonly bias: number;

  /** Offset along the receiver's normal, in metres (§69 "normal-bias"). */
  readonly normalBias: number;
  readonly intensity?: number;

  /**
   * Cascade count `1…4` (W6.3); absent reads as `1`, the pre-W6.3 single
   * volume, so a structural double predating cascades is unaffected.
   */
  readonly cascades?: number;

  /** Practical-split blend `0…1` (W6.3); absent reads as `0.5`. */
  readonly cascadeLambda?: number;
  readonly cascadeFade?: number;
  readonly cascadeBreaks?: (
    count: number,
    near: number,
    far: number,
  ) => readonly number[];

  /** Farthest cascaded view distance, metres (W6.3); absent reads as `100`. */
  readonly cascadeDistance?: number;

  /** Caster reach toward the light beyond a cascade's sphere, metres (W6.3); absent reads as `100`. */
  readonly far?: number;
}

/**
 * The shadow numbers a backend needs for one point or spot light (§69; W6.3) —
 * the structural half of `@fourjs/scene`'s `PunctualLightShadow`.
 */
export interface PunctualShadowSource {
  /** World-space up direction of an authored spot shadow camera. */
  readonly cameraUp?: Vector3;
  /** Edge of each square map (per cube face) in texels. */
  readonly mapSize: number;
  /** Depth bias as a fraction of the linear `far − near` range. */
  readonly bias: number;
  /** Offset along the receiver's normal, in metres. */
  readonly normalBias: number;
  readonly intensity?: number;
  /** Near plane of the perspective maps, metres. */
  readonly near: number;
  /** Far plane of the perspective maps, metres. */
  readonly far: number;
}

/**
 * How many of §68's **positional** lights — point, spot and rectangular emitters together — one
 * frame may shade with (R-17, 2026-08-09).
 *
 * §68 states no number, and Appendix A pins no light defaults, so this is a
 * recorded decision rather than a quotation. **Eight**, because:
 *
 * - it is a *forward* renderer's bound, and the honest ceiling on one is what
 *   the fragment stage can afford to loop over per pixel. §68's own answer to
 *   "many lights" is the clustered/forward-plus extension path, which is where
 *   a scene with dozens of lamps belongs — not a larger array;
 * - the four arrays cost `8 × (3 + 3 + 3 + 4) = 104` floats, i.e. 32 uniform
 *   vectors. GLES 3.0 guarantees 224 fragment uniform vectors, and this
 *   backend's largest pipeline (§59's standard program) spends about 17 on
 *   everything else — so eight lights fit inside the *guaranteed* minimum with
 *   room to spare on every conformant WebGL 2 device, with no capability query
 *   and no shader variant;
 * - it is the number three of the four engines this project's positioning
 *   document compares against settle on for a forward path, so an author
 *   porting a scene meets no surprise.
 *
 * It is a compile-time constant of the *shader*, not a runtime option, which
 * is the point: a `maxLights` option would mean recompiling pipelines at run
 * time and a §61 renderer may not throw inside a frame.
 */
export const MAX_PUNCTUAL_LIGHTS = 8;

/**
 * The most **directional** lights one frame shades with (§68, W5.1,
 * 2026-11-04) — the sun plus up to three fills.
 *
 * Four, because the practical use of a second directional is a key/fill/rim/
 * bounce rig (the classic studio four) and a fifth is a sign the author wants
 * an environment light, which is the staged IBL tier's job. Each extra costs
 * one slot of the shared light arrays, so the budget is small on purpose: the
 * arrays grow by `MAX_DIRECTIONAL_LIGHTS - 1` slots, not by a second set.
 *
 * Only the **first** directional (scene-graph order) is the "primary": it
 * owns the dedicated `direction` / `directionalColor` uniforms and is the one
 * that casts a shadow (§69's directional tier is unchanged). Directionals 2…4
 * are *extras*, packed after the punctual lights into the same arrays with
 * `punctualParams.w == `{@link EXTRA_DIRECTIONAL_FLAG}`, no shadow, and the
 * direction in `punctualDirections`. Past the cap the rest are skipped and a
 * `devWarnOnce` fires, exactly the punctual overflow rule.
 */
export const MAX_DIRECTIONAL_LIGHTS = 4;

/** Slots in the packed light arrays: punctual plus the extra directionals. */
export const MAX_LIGHT_SLOTS = MAX_PUNCTUAL_LIGHTS + MAX_DIRECTIONAL_LIGHTS - 1;

/** `punctualParams.w` value marking a slot as an extra directional light. */
export const EXTRA_DIRECTIONAL_FLAG = 2;

/**
 * What the collector reads from **any** of §68's positional lights — the half
 * `@fourjs/scene`'s `PunctualLight` base class satisfies (R-17, 2026-08-09).
 *
 * Structural, exactly like {@link DirectionalLightSource} and for exactly the
 * same reason: `@fourjs/render-webgl` may depend on `core`, `math`, and `render`
 * only, so its unit tests build lights as typed doubles.
 */
export interface PunctualLightSourceBase {
  /**
   * The brand {@link collectSceneLights} recognises. A literal `true`, not a
   * method, so the check is one property load per node per frame.
   */
  readonly isPunctualLight: true;

  /** Straight RGB in §60a's linear-light working space (§68). */
  readonly color: readonly [number, number, number];

  /**
   * Scalar multiplier on the colour: the irradiance, over π, at **unit
   * distance** (§68; see `@fourjs/scene`'s `light.ts` for the convention).
   */
  readonly intensity: number;

  /**
   * Distance at which the contribution reaches zero, or `0` for unbounded —
   * the `KHR_lights_punctual` window `@fourjs/scene`'s `PunctualLight` documents.
   */
  readonly range: number;
  /** Explicit smooth-window falloff exponent. */
  readonly decay?: number;

  /** Writes this light's world-space position into `out` and returns it. */
  getWorldPosition(out: Vector3): Vector3;

  /**
   * Whether this light casts a shadow (§69; W6.3). Optional — absent reads
   * `false` — for {@link DirectionalLightSource.castShadow}'s compatibility
   * reason.
   */
  readonly castShadow?: boolean;

  /** Resolution, bias and planes of this light's maps (§69; W6.3). */
  readonly shadow?: PunctualShadowSource;
}

/** A {@link PunctualLightSourceBase} with no axis — §68's point light. */
export interface PointLightSource extends PunctualLightSourceBase {
  readonly lightType: "point";
}

/** A {@link PunctualLightSourceBase} with a cone — §68's spot light. */
export interface SpotLightSource extends PunctualLightSourceBase {
  readonly projector?: boolean;
  readonly projectorMap?: IesAngularTexture | null;
  /** Authored lens for the spotlight's perspective shadow tile. */
  readonly shadowProjection?: {
    readonly focus: number;
    readonly aspect: number;
  };
  /** Signed roll of the projected image around the supplied world-space cone axis. */
  getProjectorRoll?(axis: Vector3): number;
  /** Optional photometric distribution. */
  readonly iesMap?: IesAngularTexture | null;
  /** Packs the emitter frame into this light slot. */
  writeIesFrame?(parameters: Float32Array, offset: number, axis: Vector3): void;
  readonly lightType: "spot";

  /** Half-angle of the fully-lit core, in radians (§7a). */
  readonly innerConeAngle: number;

  /** Half-angle at which the cone reaches zero, in radians (§7a). */
  readonly outerConeAngle: number;

  /**
   * Writes the world-space unit vector the cone points along into `out` — the
   * node's −Z axis, the same convention {@link DirectionalLightSource} uses.
   */
  getWorldDirection(out: Vector3): Vector3;
}

/** Either of §68's positional light types, as the collector sees them. */
export type PunctualLightSource = PointLightSource | SpotLightSource;

/**
 * Where the scene ambient term comes from (§68 "ambient"): the render root,
 * when it offers one — `Scene.ambientLight` is the engine's carrier. A root
 * that is not a `Scene` (a subtree handed straight to `Renderer.render`)
 * simply has no ambient term, and lit surfaces shade from the directional
 * light alone.
 */
export interface AmbientLightSource {
  /** Straight RGB in 0…1, added uniformly to every lit surface (§68). */
  readonly ambientLight: readonly [number, number, number];
}

/**
 * What the collector reads from a hemisphere light node — the structural
 * contract `@fourjs/scene`'s `HemisphereLight` satisfies (§68).
 *
 * A two-colour directional ambient (sky above, ground below), not a
 * punctual lamp: no position, no falloff, no shadow. The sky axis is the
 * node's +Y in world space.
 */
export interface HemisphereLightSource {
  /** Accumulates additional hemisphere emitters into constant and linear RGB terms. */
  addHemisphereCoefficients?(coefficients: Float32Array, axis: Vector3): void;
  /** The brand {@link collectSceneLights} recognises. A literal `true`. */
  readonly isHemisphereLight: true;

  /** Sky colour, straight RGB in 0…1 — premultiplied by intensity in the record. */
  readonly color: readonly [number, number, number];

  /** Ground colour, straight RGB in 0…1 — premultiplied by intensity in the record. */
  readonly groundColor: readonly [number, number, number];

  /**
   * Scalar multiplier on both colours: the irradiance, over π, of a
   * surface facing that colour's hemisphere (§68; R-13).
   */
  readonly intensity: number;

  /**
   * Writes the world-space unit vector toward the sky into `out` — the
   * node's +Y axis, §7a's world up on an unrotated node.
   */
  getWorldUp(out: Vector3): Vector3;
}

/**
 * The frame's flattened lighting (§68), as a backend consumes it. One
 * mutable record, rewritten in place by every {@link collectSceneLights}
 * call — the pooling policy every per-frame structure in this package
 * follows (plan D7). Copy anything you need to keep.
 */
export interface SceneLights {
  /** Optional overflow list for registered clustered Standard shading. */
  clustered?: PunctualLight[];
  /** Contiguous per-view light and shadow uniform arrays, cleared together before collection. */
  readonly uniformData: Float32Array;
  /** Watched shadow-casting lights and their shader slots in this submitted atlas. @internal */
  shaderShadowSlots?: WeakMap<object, number>;
  /** Optional filtered moment parameters for this view. */
  varianceShadows?: Float32Array;
  /** Photometric maps indexed by positional light slot, allocated on first IES use. */
  iesMaps?: (IesAngularTexture | null)[];
  /** Mask and optical records for RGB images sharing the photometric light bank. */
  projectorMask?: number;
  projectorLenses?: Float32Array;
  /** The scene ambient term; `[0, 0, 0]` when the root offers none. */
  readonly ambientColor: [number, number, number];

  /**
   * Whether a directional light was found. When `false` the other two
   * directional fields hold their documented no-light values, so a backend
   * may upload them unconditionally.
   */
  hasDirectionalLight: boolean;

  /**
   * World-space unit vector the light travels along; `(0, 0, -1)` — the
   * direction an unrotated light shines — when there is no light. Owned by
   * the record and rewritten by the next collection.
   */
  readonly direction: Vector3;

  /**
   * The light's color premultiplied by its intensity — the one product every
   * shaded fragment needs, computed once per frame here rather than per
   * fragment there. `[0, 0, 0]` when there is no light, which makes the
   * Lambert term vanish and is why a backend needs no shader variant for the
   * unlit-scene case.
   */
  readonly directionalColor: [number, number, number];

  /**
   * How many entries of the four arrays below are live — `0` through
   * {@link MAX_PUNCTUAL_LIGHTS} (R-17, 2026-08-09).
   *
   * **A backend that sees `0` here must upload nothing at all.** That is not
   * an optimisation, it is the compatibility contract: an `int` uniform's
   * initial value in GL is `0`, so a scene lit the way every scene was lit
   * before this field existed issues byte-for-byte the GL sequence it always
   * did — the same technique R-38's permissive layer mask and R-15's
   * `bool` encode switch used.
   */
  punctualCount: number;

  /**
   * World-space positions, `x, y, z` per light, `MAX_LIGHT_SLOTS` entries
   * long and only the first `punctualCount` of them meaningful.
   *
   * `Float32Array` rather than the `number[]` the fields above use, because
   * these are uploaded **as a block**: a backend hands the array straight to
   * `uniform3fv` with no per-frame copy into scratch, which is the whole
   * reason the packing is done here instead of there. The trailing entries are
   * zeroed by every collection so a transcript of the upload is deterministic
   * rather than showing the previous frame's leftovers.
   */
  readonly punctualPositions: Float32Array;
  /** Zero selects native attenuation; positive entries encode the authored exponent plus one. */
  readonly punctualFalloff: Float32Array;
  /** Packed uniform values: the eight falloff coefficients followed by eight projector roll angles in radians. */
  readonly punctualOptics: Float32Array;

  /**
   * Each light's colour premultiplied by its intensity, `r, g, b` per light —
   * the same product `directionalColor` carries, for the same reason
   * (computed once per frame here rather than per fragment there).
   */
  readonly punctualColors: Float32Array;

  /**
   * Each light's cone axis, `x, y, z` per light: the world-space unit vector
   * the light **travels along**, matching {@link SceneLights.direction}'s
   * convention. A point light has no axis and writes `(0, 0, 0)`.
   */
  readonly punctualDirections: Float32Array;

  /**
   * Four scalars per light, packed so the fragment stage needs no branching on
   * a light *kind* beyond one comparison:
   *
   * ```text
   * Rectangular emitters use w = −1, xyz = half-height edge, and the direction array for the half-width edge.
   * x  range, or 0 for unbounded — the KHR_lights_punctual window
   * y  cos(outerConeAngle);              0 for a point light
   * z  1 / max(cos inner − cos outer, 1e-6);   0 for a point light
   * w  1 for a spot light, 0 for a point light
   * ```
   *
   * The reciprocal in `z` is precomputed **here**, once per light per frame,
   * rather than in the shader once per light per *fragment*; the `max` is what
   * makes an `inner ≥ outer` cone a hard edge instead of a division by zero
   * (see `@fourjs/scene`'s `SpotLight`).
   */
  readonly punctualParams: Float32Array;

  /**
   * Whether the frame's directional light casts a shadow map (§69; R-18,
   * 2026-08-09) — `true` only when that light exists, sets `castShadow`, and
   * offers a `computeShadowMatrix`.
   *
   * **A backend that sees `false` here must issue no shadow call at all** —
   * not a framebuffer bind, not a uniform, not a texture. That is the same
   * compatibility contract {@link SceneLights.punctualCount} states, kept the
   * same way: a `bool` uniform's initial value in GL is `false`, so a scene lit
   * the way every scene was lit before §69 shipped emits byte-for-byte the GL
   * sequence it always did.
   */
  hasShadow: boolean;

  /**
   * World space → shadow-map clip space (§69), written by the casting light's
   * own `computeShadowMatrix`. Identity when {@link SceneLights.hasShadow} is
   * `false`, and owned by the record — read it, upload it, do not mutate it.
   */
  readonly shadowMatrix: Matrix4;

  /**
   * Edge of one square shadow tile in texels; `0` when nothing casts. With a
   * single map this is the map; with cascades or punctual maps it is the
   * largest `mapSize` of any caster, and the atlas is
   * `shadowAtlasWidth × shadowAtlasHeight`. The backend derives the PCF tap
   * offset from the atlas size.
   */
  shadowMapSize: number;

  /** Constant depth bias, in clip-space depth units (§69); `0` when nothing casts. */
  shadowBias: number;

  /** Normal-space bias, in metres (§69, §40); `0` when nothing casts. */
  shadowNormalBias: number;
  /** Strength of the primary directional shadow. */
  shadowIntensity: number;

  /**
   * How many cascades the directional light renders: `0` when it does not
   * cast, otherwise `1…`{@link MAX_SHADOW_CASCADES} (W6.3). `1` is the
   * pre-W6.3 single volume; the cascade matrices are the first
   * `shadowCascadeCount` entries of {@link SceneLights.shadowTileMatrices}
   * (tile `i` is cascade `i`), and `shadowMatrix` equals tile 0.
   */
  shadowCascadeCount: number;
  /** Fraction of each slice blended into its successor. */
  shadowCascadeFade: number;

  /**
   * Far view distance of each cascade, `[c0, c1, c2, c3]`, zero past the live
   * ones. The receiver picks the first cascade whose split is `≥` its view
   * depth, and a depth beyond the last split is lit.
   */
  readonly shadowCascadeSplits: Float32Array;

  /**
   * The fitting camera's view-depth row `[fx, fy, fz, w]`: a world point's view
   * depth is `dot(xyz, p) + w`. Frame state — every view samples the cascades
   * fitted to the first view's camera.
   */
  readonly shadowViewDepth: Float32Array;

  /** The four cascade matrices as 4 × 16 floats, for one uniform upload. */
  readonly shadowCascadeMatrices: Float32Array;

  /**
   * Number of additional shadow records in use, `0…`
   * {@link MAX_SHADOWED_PUNCTUAL_LIGHTS}; the first in scene-graph order.
   */
  shadowPunctualCount: number;

  /**
   * Per light slot (`MAX_LIGHT_SLOTS` rounded up to 12 entries): `k + 1` when
   * the slot's light is shadowed with shadow index `k`, else `0`.
   */
  readonly shadowPunctualSlot: Float32Array;

  /**
   * Per shadow index `k`, four floats: `baseTile`, `bias`, `normalBias`, and
   * the kind (spot `1`, point `2`, directional cascade `3`).
   * A point light's six faces are tiles `baseTile … baseTile + 5`.
   */
  readonly shadowPunctualParams: Float32Array;

  /** Per shadow index `k`, four floats: near, far, receiver metadata, and one minus shadow intensity. */
  readonly shadowPunctualRange: Float32Array;

  /**
   * The spot and secondary directional view-projections, 4 × 16 floats indexed by shadow index
   * `k`; a point light's entry is zero (its faces are projected analytically).
   */
  readonly shadowSpotMatrices: Float32Array;

  /** Tiles the atlas holds this frame — `0` when nothing casts. */
  shadowTileCount: number;

  /**
   * One view-projection per atlas tile (cascades first, then each punctual
   * light's faces), `MAX_SHADOW_TILES` allocated, the first `shadowTileCount`
   * live. The caster pass of tile `i` uploads `shadowTileMatrices[i]`.
   */
  readonly shadowTileMatrices: readonly Matrix4[];

  /** Atlas grid columns (`ceil(sqrt(tiles))`), `0` when nothing casts. */
  shadowAtlasColumns: number;

  /** Atlas grid rows, `0` when nothing casts. */
  shadowAtlasRows: number;

  /** Atlas width in texels (`columns × shadowMapSize`). */
  shadowAtlasWidth: number;

  /** Atlas height in texels (`rows × shadowMapSize`). */
  shadowAtlasHeight: number;

  /**
   * Whether the receiver needs the atlas path — more than one cascade or any
   * punctual shadow. `false` is the pre-W6.3 single-map path exactly.
   */
  shadowExtended: boolean;

  /**
   * Whether a hemisphere light was found. When `false` the three
   * hemisphere fields hold their documented no-light values (zeros), so a
   * backend may upload them unconditionally — or, on GL, upload nothing
   * at all: a `bool` uniform's initial value is `false`, the same
   * compatibility contract {@link SceneLights.punctualCount} states.
   */
  hasHemisphereLight: boolean;

  /**
   * Sky colour premultiplied by intensity. `[0, 0, 0]` when there is no
   * hemisphere, which makes the mix vanish.
   */
  readonly hemisphereSky: [number, number, number];

  /**
   * Ground colour premultiplied by intensity. `[0, 0, 0]` when there is
   * no hemisphere.
   */
  readonly hemisphereGround: [number, number, number];

  /**
   * World-space unit vector toward the sky; `(0, 1, 0)` — §7a's world up,
   * the direction an unrotated hemisphere faces — when there is no
   * hemisphere. Owned by the record and rewritten by the next collection.
   *
   * The no-light up is the identity axis rather than zero so a backend
   * that uploads unconditionally still has a finite, documented vector;
   * the zero sky and ground are what make the mix contribute nothing.
   */
  readonly hemisphereUp: Vector3;

  /** Packed, cosine-convolved diffuse polynomial coefficients for all visible diffuse probes. */
  readonly probeCoefficients: Float32Array;
  hasLightProbe: boolean;
  /** Visible irradiance volumes in scene order. */
  readonly probeGrids: LightProbeGrid[];
}

function hasLightBrand(value: unknown, brand: string, method: string): boolean {
  if (typeof value !== "object" || value === null) return false;
  const fields = value as Record<string, unknown>;
  return fields[brand] === true && typeof fields[method] === "function";
}

/** Narrows any value to a {@link DirectionalLightSource} — see `isParticleDrawable`. */
export function isDirectionalLightSource(
  value: unknown,
): value is DirectionalLightSource {
  return hasLightBrand(value, "isDirectionalLight", "getWorldDirection");
}

/**
 * Narrows the render root to an {@link AmbientLightSource}: it must carry an
 * `ambientLight` array of at least three numbers. The element check is on the
 * first component only — one load, like the brand checks — because a root
 * that offers a partially-numeric ambient array is broken in a way §85's
 * development diagnostics own, not this per-frame path.
 */
function isAmbientLightSource(value: unknown): value is AmbientLightSource {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<AmbientLightSource>;
  return (
    Array.isArray(candidate.ambientLight) &&
    candidate.ambientLight.length >= 3 &&
    typeof candidate.ambientLight[0] === "number"
  );
}

/**
 * Narrows any value to a {@link HemisphereLightSource} — the hemisphere brand,
 * checked exactly as {@link isDirectionalLightSource} checks its own.
 */
export function isHemisphereLightSource(
  value: unknown,
): value is HemisphereLightSource {
  return hasLightBrand(value, "isHemisphereLight", "getWorldUp");
}

/**
 * Narrows any value to a {@link PunctualLightSource} — the point/spot brand,
 * checked exactly as {@link isDirectionalLightSource} checks its own: the
 * `isPunctualLight` flag must be `true` and `getWorldPosition` must be a
 * function.
 */
export function isPunctualLightSource(
  value: unknown,
): value is PunctualLightSource {
  return hasLightBrand(value, "isPunctualLight", "getWorldPosition");
}

/** Entries of `shadowPunctualSlot`: the light slots rounded up to a whole vec4. */
const SHADOW_SLOT_ENTRIES = Math.ceil(MAX_LIGHT_SLOTS / 4) * 4;

/**
 * Allocates a {@link SceneLights} record holding the documented no-light
 * state. Create one per consumer and reuse it every frame (plan D7).
 */
export function createSceneLights(): SceneLights {
  // Position, color, direction and cone data; then the fixed shadow blocks.
  const uniformData = new Float32Array(
    MAX_PUNCTUAL_LIGHTS * 2 +
      MAX_LIGHT_SLOTS * 13 +
      8 +
      MAX_SHADOW_CASCADES * 16 +
      SHADOW_SLOT_ENTRIES +
      MAX_SHADOWED_PUNCTUAL_LIGHTS * 24,
  );
  let offset = 0;
  const take = (count: number) => {
    const start = offset;
    offset += count;
    return uniformData.subarray(start, offset);
  };
  const punctualOptics = take(MAX_PUNCTUAL_LIGHTS * 2);
  return {
    uniformData,
    ambientColor: [0, 0, 0],
    hasDirectionalLight: false,
    direction: new Vector3(0, 0, -1),
    directionalColor: [0, 0, 0],
    punctualCount: 0,
    punctualOptics,
    punctualFalloff: punctualOptics.subarray(0, MAX_PUNCTUAL_LIGHTS),
    punctualPositions: take(MAX_LIGHT_SLOTS * 3),
    punctualColors: take(MAX_LIGHT_SLOTS * 3),
    punctualDirections: take(MAX_LIGHT_SLOTS * 3),
    punctualParams: take(MAX_LIGHT_SLOTS * 4),
    hasShadow: false,
    shadowMatrix: new Matrix4(),
    shadowMapSize: 0,
    shadowBias: 0,
    shadowNormalBias: 0,
    shadowIntensity: 1,
    shadowCascadeCount: 0,
    shadowCascadeFade: 0,
    shadowCascadeSplits: take(4),
    shadowViewDepth: take(4),
    shadowCascadeMatrices: take(MAX_SHADOW_CASCADES * 16),
    shadowPunctualCount: 0,
    shadowPunctualSlot: take(SHADOW_SLOT_ENTRIES),
    shadowPunctualParams: take(MAX_SHADOWED_PUNCTUAL_LIGHTS * 4),
    shadowPunctualRange: take(MAX_SHADOWED_PUNCTUAL_LIGHTS * 4),
    shadowSpotMatrices: take(MAX_SHADOWED_PUNCTUAL_LIGHTS * 16),
    shadowTileCount: 0,
    shadowTileMatrices: Array.from(
      { length: MAX_SHADOW_TILES },
      () => new Matrix4(),
    ),
    shadowAtlasColumns: 0,
    shadowAtlasRows: 0,
    shadowAtlasWidth: 0,
    shadowAtlasHeight: 0,
    shadowExtended: false,
    hasHemisphereLight: false,
    hemisphereSky: [0, 0, 0],
    hemisphereGround: [0, 0, 0],
    hemisphereUp: new Vector3(0, 1, 0),
    probeCoefficients: new Float32Array(27),
    hasLightProbe: false,
    probeGrids: [],
  };
}

/** Resets `out` to the documented no-light values. */
function clearSceneLights(out: SceneLights): void {
  out.ambientColor.fill(0);
  out.hasDirectionalLight = false;
  out.direction.set(0, 0, -1);
  out.directionalColor.fill(0);
  out.punctualCount = 0;
  if (out.clustered) out.clustered.length = 0;
  out.iesMaps?.fill(null);
  if (out.projectorMask) out.projectorMask = 0;
  out.uniformData.fill(0);
  // Whole-array fills rather than "clear what the last frame wrote": the dead
  // tail is uploaded along with the live head (one `uniform3fv` per array, no
  // sub-range), so leaving last frame's numbers there would make the upload
  // depend on history and a recorded transcript unreadable.
  // §69, and the same argument as the array fills above: the shadow matrix is
  // uploaded whole whenever it is uploaded at all, so leaving last frame's
  // numbers in it would make the upload depend on history. `identity()` costs
  // sixteen stores on a path that already zeroes 104 floats.
  out.hasShadow = false;
  out.shadowMatrix.identity();
  out.shadowMapSize = 0;
  out.shadowBias = 0;
  out.shadowNormalBias = 0;
  out.shadowIntensity = 1;
  // W6.3: the atlas record. Arrays are uploaded whole, so they are zeroed for
  // the same transcript-determinism reason as the light arrays above; the tile
  // matrices are only ever read below `shadowTileCount`, so they are left.
  out.shadowCascadeCount = 0;
  out.shadowCascadeFade = 0;
  out.shadowPunctualCount = 0;
  out.shadowTileCount = 0;
  out.shadowAtlasColumns = 0;
  out.shadowAtlasRows = 0;
  out.shadowAtlasWidth = 0;
  out.shadowAtlasHeight = 0;
  out.shadowExtended = false;
  out.hasHemisphereLight = false;
  out.hemisphereSky.fill(0);
  out.hemisphereGround.fill(0);
  out.hemisphereUp.set(0, 1, 0);
  if (out.hasLightProbe) out.probeCoefficients.fill(0);
  out.hasLightProbe = false;
  out.probeGrids.length = 0;
}

/** Scratch for the world position and axis reads below (plan D7). */
const lightScratch = new Vector3();

/**
 * Roots already warned about a light-set overflow.
 *
 * Keyed on the **root**, not on a module-level flag, so each scene reports its
 * own overflow once and a second scene in the same process still reports its.
 * A `WeakSet` holds no scene alive.
 */
const warnedOverflowRoots = new WeakSet<object>();
const warnedDirectionalRoots = new WeakSet<object>();

/** Punctual lights the current walk *saw*, including any past the bound. */
let walkPunctualFound = 0;

/** Directional lights the current walk saw (counted past the cap). */
let walkDirectionalFound = 0;

/** The first directional light of the current walk — the primary. */
let walkPrimary: DirectionalLightSource | null = null;

/** Extra directionals stored so far this walk (they sit at the array tail). */
let walkExtraCount = 0;

/** Punctual lights that asked to cast this walk, in scene order (W6.3). */
const walkShadowLights: (PunctualLightSource | DirectionalLightSource)[] = [];

/** Packed light indices are bounded by MAX_PUNCTUAL_LIGHTS. */
const walkShadowSlots = new Uint8Array(MAX_SHADOWED_PUNCTUAL_LIGHTS);

/** Entries of {@link walkShadowLights} in use. */
let walkShadowCount = 0;

/** Casting punctual lights the walk saw, counted past the cap. */
let walkShadowFound = 0;

const warnedShadowRoots = new WeakSet<object>();

/** The layer mask the current walk keeps lights for. */
let walkLayerMask: LayerMask = ALL_LAYERS;

/**
 * Whether a light survives the walk's layer mask (W5.1). A node double that
 * predates layers reports `undefined`, which reads as "every layer".
 */
function lightOnLayer(node: Node): boolean {
  return ((node.layers ?? ALL_LAYERS) & walkLayerMask) !== 0;
}

function recordShadow(
  light: PunctualLightSource | DirectionalLightSource,
  slot: number,
): void {
  if (light.castShadow !== true || !light.shadow) return;
  walkShadowFound++;
  if (walkShadowCount >= MAX_SHADOWED_PUNCTUAL_LIGHTS) return;
  walkShadowLights[walkShadowCount] = light;
  walkShadowSlots[walkShadowCount++] = slot;
}

/** Writes extra directional `light` into the tail slot reserved for it. */
function writeExtraDirectional(
  light: DirectionalLightSource,
  out: SceneLights,
): void {
  const slot = MAX_PUNCTUAL_LIGHTS + walkExtraCount;
  walkExtraCount += 1;
  if (light.computeShadowMatrix) recordShadow(light, slot);
  const vector = slot * 3;
  light.getWorldDirection(lightScratch).toArray(out.punctualDirections, vector);
  writeLightColor(out.punctualColors, vector, light.color, light.intensity);
  out.punctualParams[slot * 4 + 3] = EXTRA_DIRECTIONAL_FLAG;
}

/**
 * Moves the extras from their reserved tail slots down to sit directly after
 * the live punctual lights, so the shader's single `0…punctualCount` loop
 * covers both. A no-op when the punctual set is full (or there are no extras).
 */
function compactExtraDirectionals(out: SceneLights): void {
  const base = out.punctualCount;
  if (walkExtraCount > 0 && base < MAX_PUNCTUAL_LIGHTS) {
    moveExtraSlots(out.punctualDirections, 3, base);
    moveExtraSlots(out.punctualColors, 3, base);
    moveExtraSlots(out.punctualParams, 4, base);
  }
  out.punctualCount = base + walkExtraCount;
}

/** Moves contiguous extra-light slots, including overlapping source and destination. */
function moveExtraSlots(
  values: Float32Array,
  width: number,
  base: number,
): void {
  const end = width * (MAX_PUNCTUAL_LIGHTS + walkExtraCount);
  values.copyWithin(base * width, MAX_PUNCTUAL_LIGHTS * width, end);
  values.fill(0, (base + walkExtraCount) * width, end);
}

/**
 * Packs one punctual light into the next free slot of `out`.
 *
 * A point light writes its position, its premultiplied colour, and its range;
 * everything else it leaves at the zero {@link clearSceneLights} put there,
 * which is exactly the `w = 0` the fragment stage reads as "no cone". A spot
 * light additionally writes its axis and the two cone scalars.
 */
function writePunctualLight(
  light: PunctualLightSource,
  out: SceneLights,
): void {
  const index = out.punctualCount;
  out.punctualCount = index + 1;
  const vector = index * 3;
  const params = index * 4;

  light.getWorldPosition(lightScratch).toArray(out.punctualPositions, vector);

  writeLightColor(out.punctualColors, vector, light.color, light.intensity);

  out.punctualParams[params] = light.range;
  if (light.decay !== undefined) out.punctualFalloff[index] = 1 + light.decay;
  if (light.lightType === "spot") {
    light
      .getWorldDirection(lightScratch)
      .toArray(out.punctualDirections, vector);

    const cosOuter = Math.cos(light.outerConeAngle);
    const cosInner = Math.cos(light.innerConeAngle);
    out.punctualParams[params + 1] = cosOuter;
    // The floor is what makes `inner >= outer` a hard edge instead of a
    // division by zero; see `@fourjs/scene`'s `SpotLight`.
    out.punctualParams[params + 2] = 1 / Math.max(cosInner - cosOuter, 1e-6);
    out.punctualParams[params + 3] = 1;
    if (light.iesMap && !light.iesMap.disposed && light.writeIesFrame) {
      (out.iesMaps ??= Array<IesAngularTexture | null>(
        MAX_PUNCTUAL_LIGHTS,
      ).fill(null))[index] = light.iesMap;
      light.writeIesFrame(out.punctualParams, params, lightScratch);
    } else if (
      light.projector ||
      (light.projectorMap && !light.projectorMap.disposed)
    ) {
      out.punctualOptics[MAX_PUNCTUAL_LIGHTS + index] =
        light.getProjectorRoll?.(lightScratch) ?? 0;
      const image = light.projectorMap;
      const mapped = image && !image.disposed;
      const aspect =
        light.shadowProjection?.aspect ??
        (light.projector && mapped ? image.width / image.height : 1);
      const focal =
        1 /
        Math.tan(
          spotShadowFov(
            light.outerConeAngle * (light.shadowProjection?.focus ?? 1),
          ) / 2,
        );
      if (mapped) {
        (out.iesMaps ??= Array<IesAngularTexture | null>(
          MAX_PUNCTUAL_LIGHTS,
        ).fill(null))[index] = image;
        out.projectorMask = (out.projectorMask ?? 0) | (1 << index);
        const lens = (out.projectorLenses ??= new Float32Array(
          MAX_PUNCTUAL_LIGHTS * 4,
        ));
        const near = light.shadow?.near ?? 0.5,
          far = light.range > near ? light.range : (light.shadow?.far ?? 500);
        lens[params] = aspect;
        lens[params + 1] = focal;
        lens[params + 2] = near;
        lens[params + 3] = far;
      }
      // Rectangular modes have four-unit bands for the original penumbra angle;
      // circular mapped modes retain the cone coefficients in the other lanes.
      if (!light.projector) {
        out.punctualParams[params + 3] = image?.filter === "nearest" ? 17 : 16;
        return;
      }
      // The rectangular beam has its own projection, plus r187's SDF penumbra angle.
      out.punctualParams[params + 1] = aspect;
      out.punctualParams[params + 2] = focal;
      const mode = mapped ? (image.filter === "nearest" ? 12 : 8) : 4;
      out.punctualParams[params + 3] =
        mode + Math.acos(Math.min(cosInner, 0.99999));
    }
  }
}

/** Writes one intensity-weighted linear RGB triple to a packed or tuple destination. */
function writeLightColor(
  out: Float32Array | number[],
  offset: number,
  rgb: readonly number[],
  intensity: number,
): void {
  for (let i = 0; i < 3; i++) out[offset + i] = rgb[i] * intensity;
}

/** Packs the first hemisphere into `out` — sky, ground, and +Y axis. */
function writeHemisphereLight(
  light: HemisphereLightSource,
  out: SceneLights,
): void {
  out.hasHemisphereLight = true;
  light.getWorldUp(out.hemisphereUp);
  writeLightColor(out.hemisphereSky, 0, light.color, light.intensity);
  writeLightColor(out.hemisphereGround, 0, light.groundColor, light.intensity);
}

/**
 * One depth-first, insertion-ordered walk (§6) gathering the sun and the
 * light set — `render-list.ts`'s `collect` filtering exactly: `visible` and
 * `enabled` prune **whole subtrees**, so a light under a hidden group does not
 * illuminate, just as a drawable under one does not draw.
 *
 * Unlike the single-light collector this replaces, the walk cannot stop early:
 * a directional light found at the first node says nothing about the point
 * lights further along. That is one extra traversal of the scene per frame
 * *that draws something lit* — the same shape of walk `buildRenderList`
 * already performs, and cheaper per node (two flag loads and two brand loads,
 * no material or geometry access).
 *
 * Punctual lights are written into `out` as they are met; the directional
 * light is **returned** rather than stashed, so "first in scene-graph order"
 * is expressed as "a subtree's answer only counts if everything before it had
 * none" and needs no mutable module state to say so.
 */
function collectFrom(node: Node, out: SceneLights): void {
  if (!node.visible || !node.enabled) {
    return;
  }
  if (lightOnLayer(node)) {
    if (isDirectionalLightSource(node)) {
      walkDirectionalFound += 1;
      if (walkPrimary === null) {
        walkPrimary = node;
      } else if (walkExtraCount < MAX_DIRECTIONAL_LIGHTS - 1) {
        writeExtraDirectional(node, out);
      }
    } else if ((node as LightProbeGrid).isLightProbeGrid === true) {
      out.probeGrids.push(node as LightProbeGrid);
    } else if ((node as LightProbe).isLightProbe === true) {
      const probe = node as LightProbe;
      out.hasLightProbe = true;
      probe.addDiffuseCoefficients(out.probeCoefficients, out.ambientColor);
    } else if (isHemisphereLightSource(node)) {
      if (!out.hasHemisphereLight) writeHemisphereLight(node, out);
      else if (node.addHemisphereCoefficients) {
        out.hasLightProbe = true;
        node.addHemisphereCoefficients(out.probeCoefficients, lightScratch);
      }
    } else if ((node as RectAreaLight).isRectAreaLight === true) {
      walkPunctualFound += 1;
      if (out.punctualCount < MAX_PUNCTUAL_LIGHTS) {
        (node as RectAreaLight).writeLightSlot(out, out.punctualCount++);
      }
    } else if (isPunctualLightSource(node)) {
      walkPunctualFound += 1;
      if (out.punctualCount < MAX_PUNCTUAL_LIGHTS) {
        writePunctualLight(node, out);
        recordShadow(node, out.punctualCount - 1);
      } else if (
        node.lightType === "point" ||
        (!node.iesMap && !node.projector && !node.projectorMap)
      ) {
        out.clustered?.push(node as PunctualLight);
      }
    }
  }
  const children = node.children;
  for (let i = 0; i < children.length; i += 1) {
    collectFrom(children[i], out);
  }
}

/**
 * Assigns the frame's atlas tiles (W6.3): the directional cascades already sit
 * in tiles `0 … C-1`; each accepted punctual shadow follows, in scene-graph
 * order, and receives its perspective matrices. Lights past
 * {@link MAX_SHADOWED_PUNCTUAL_LIGHTS}, or past the atlas's
 * {@link SHADOW_ATLAS_MAX_EDGE}, shade unshadowed with one warning per root.
 */
function allocateShadowAtlas(
  root: Node,
  out: SceneLights,
  camera: ShadowFitCamera | null,
  owners?: Map<object, readonly [number, number]>,
): void {
  let tileSize = out.shadowMapSize;
  for (let k = 0; k < walkShadowCount; k += 1) {
    const mapSize = walkShadowLights[k].shadow?.mapSize as number;
    tileSize = Math.max(tileSize, mapSize);
  }
  if (tileSize <= 0) {
    return;
  }
  const perEdge = Math.max(1, Math.floor(SHADOW_ATLAS_MAX_EDGE / tileSize));
  const maxTiles = Math.min(MAX_SHADOW_TILES, perEdge * perEdge);
  let tiles = out.shadowCascadeCount;
  let accepted = 0;
  for (let k = 0; k < walkShadowCount; k += 1) {
    const light = walkShadowLights[k];
    const authoredSlot = walkShadowSlots[k];
    if (authoredSlot >= MAX_PUNCTUAL_LIGHTS) {
      const directional = light as DirectionalLightSource;
      const slot =
        authoredSlot - MAX_PUNCTUAL_LIGHTS + out.punctualCount - walkExtraCount;
      const count = extraShadow(
        directional,
        slot,
        out,
        camera,
        tiles,
        accepted,
        maxTiles,
      );
      if (count === 0) {
        warnShadowOverflow(
          root,
          "Insufficient atlas capacity for directional cascades.",
        );
        continue;
      }
      owners?.set(light, [tiles, count]);
      tiles += count;
      accepted += count;
      continue;
    }
    const shadow = light.shadow as PunctualShadowSource;
    const kind =
      (light as PunctualLightSource).lightType === "spot"
        ? SHADOW_KIND_SPOT
        : SHADOW_KIND_POINT;
    const need = kind === SHADOW_KIND_SPOT ? 1 : 6;
    if (tiles + need > maxTiles || accepted >= MAX_SHADOWED_PUNCTUAL_LIGHTS) {
      warnShadowOverflow(
        root,
        `Shadow atlas full at ${String(maxTiles)} tiles of ${String(tileSize)} texels; skipping this light.`,
      );
      continue;
    }
    const slot = walkShadowSlots[k];
    const vector = slot * 3;
    const px = out.punctualPositions[vector];
    const py = out.punctualPositions[vector + 1];
    const pz = out.punctualPositions[vector + 2];
    out.shadowPunctualSlot[slot] = accepted + 1;
    const params = accepted * 4;
    owners?.set(light, [tiles, need]);
    out.shadowPunctualParams[params] = tiles;
    out.shadowPunctualParams[params + 1] = shadow.bias;
    out.shadowPunctualParams[params + 2] = shadow.normalBias;
    out.shadowPunctualParams[params + 3] = kind;
    out.shadowPunctualRange[params + 3] = 1 - (shadow.intensity ?? 1);
    out.shadowPunctualRange[params] = shadow.near;
    out.shadowPunctualRange[params + 1] = shadow.far;
    if (kind === SHADOW_KIND_SPOT) {
      const spot = light as SpotLightSource;
      const matrix = out.shadowTileMatrices[tiles];
      out.shadowPunctualRange[params + 1] = writeSpotLightProjection(
        matrix,
        spot,
        shadow,
        px,
        py,
        pz,
        out.punctualDirections[vector],
        out.punctualDirections[vector + 1],
        out.punctualDirections[vector + 2],
      );
      out.shadowSpotMatrices.set(matrix.elements, accepted * 16);
    } else {
      for (let face = 0; face < 6; face += 1) {
        writeCubeFaceShadowMatrix(
          out.shadowTileMatrices[tiles + face],
          face,
          px,
          py,
          pz,
          shadow.near,
          shadow.far,
        );
      }
    }
    tiles += need;
    accepted += 1;
  }
  if (walkShadowFound > MAX_SHADOWED_PUNCTUAL_LIGHTS) {
    warnShadowOverflow(
      root,
      `${String(walkShadowFound)} shadow casters; using the first ${String(MAX_SHADOWED_PUNCTUAL_LIGHTS)} in scene order.`,
    );
  }
  walkShadowLights.length = 0;
  out.shadowPunctualCount = accepted;
  for (let c = 0; c < out.shadowCascadeCount; c += 1) {
    out.shadowCascadeMatrices.set(out.shadowTileMatrices[c].elements, c * 16);
  }
  out.shadowTileCount = tiles;
  out.hasShadow = tiles > 0;
  out.shadowExtended = out.shadowCascadeCount > 1 || accepted > 0;
  if (!tiles) return;
  out.shadowMapSize = tileSize;
  const grid = gridScratch;
  computeAtlasGrid(tiles, tileSize, grid);
  out.shadowAtlasColumns = grid[0];
  out.shadowAtlasRows = grid[1];
  out.shadowAtlasWidth = grid[2];
  out.shadowAtlasHeight = grid[3];
}

const extraSplits = new Float32Array(MAX_SHADOW_CASCADES);
const extraMatrices = Array.from(
  { length: MAX_SHADOW_CASCADES },
  () => new Matrix4(),
);

function writeDirectionalMaps(
  light: DirectionalLightSource,
  shadow: DirectionalShadowSource,
  direction: Vector3,
  out: SceneLights,
  camera: ShadowFitCamera | null,
  splits: Float32Array,
  matrices: readonly Matrix4[],
  near: number,
): number {
  const count = Math.min(shadow.cascades ?? 1, MAX_SHADOW_CASCADES);
  if (
    count > 1 &&
    camera &&
    fitDirectionalCascades(
      camera,
      direction.x,
      direction.y,
      direction.z,
      count,
      shadow.cascadeLambda ?? 0.5,
      shadow.cascadeDistance ?? 100,
      shadow.mapSize,
      shadow.far ?? 100,
      splits,
      out.shadowViewDepth,
      matrices,
      shadow.cascadeBreaks,
      shadow.cascadeFade,
      near,
    )
  )
    return count;
  light.computeShadowMatrix!(matrices[0]);
  return 1;
}

function extraShadow(
  light: DirectionalLightSource,
  slot: number,
  out: SceneLights,
  camera: ShadowFitCamera | null,
  tile: number,
  entry: number,
  maxTiles: number,
): number {
  const shadow = light.shadow!;
  const near = light.isSunLight && camera ? camera.near : 0;
  lightScratch.fromArray(out.punctualDirections, slot * 3);
  const count = writeDirectionalMaps(
    light,
    shadow,
    lightScratch,
    out,
    camera,
    extraSplits,
    extraMatrices,
    near,
  );
  if (tile + count > maxTiles || entry + count > MAX_SHADOWED_PUNCTUAL_LIGHTS)
    return 0;
  out.shadowPunctualSlot[slot] = entry + 1;
  out.punctualParams[slot * 4] = count;
  out.punctualParams[slot * 4 + 1] = shadow.cascadeFade ?? 0;
  out.punctualParams[slot * 4 + 2] = near;
  for (let i = 0; i < count; i++) {
    const k = (entry + i) * 4;
    out.shadowTileMatrices[tile + i].copy(extraMatrices[i]);
    out.shadowSpotMatrices.set(extraMatrices[i].elements, k * 4);
    out.shadowPunctualParams[k] = tile + i;
    out.shadowPunctualParams[k + 1] = shadow.bias;
    out.shadowPunctualParams[k + 2] = shadow.normalBias;
    out.shadowPunctualParams[k + 3] = 3;
    out.shadowPunctualRange[k + 3] = 1 - (shadow.intensity ?? 1);
    out.shadowPunctualRange[k] = i ? extraSplits[i - 1] : near;
    out.shadowPunctualRange[k + 1] = count > 1 ? extraSplits[i] : 0;
  }
  return count;
}

const gridScratch: number[] = [0, 0, 0, 0];

function warnLightOverflow(
  root: Node,
  kind: string,
  count: number,
  limit: number,
  warned: WeakSet<object>,
): void {
  if (!DEV && warned.has(root)) return;
  const message = `${String(count)} ${kind} lights; rendering the first ${String(limit)} in scene order.`;
  if (DEV) devWarnOnce(`${kind}-overflow:${root.id}`, message);
  else {
    warned.add(root);
    console.warn(`${DEV_WARNING_PREFIX} ${message}`);
  }
}

/** One development warning per root for a shadow-budget overflow. */
function warnShadowOverflow(root: Node, detail: string): void {
  const message = `Shadow budget exceeded: ${detail}`;
  if (DEV) {
    devWarnOnce(`shadow-overflow:${root.id}`, message);
  } else if (!warnedShadowRoots.has(root)) {
    warnedShadowRoots.add(root);
    console.warn(`${DEV_WARNING_PREFIX} ${message}`);
  }
}

/**
 * Gathers `root`'s lighting into `out` and returns `out` (§68).
 *
 * ```ts
 * const lights = createSceneLights();        // allocated once
 * // per frame, when the render list contains a lit item:
 * collectSceneLights(scene, lights);
 * ```
 *
 * The ambient term is read from the **root only** (see
 * {@link AmbientLightSource}); the directional light is the first one found
 * in scene-graph order, visibility-filtered; the punctual lights are the first
 * {@link MAX_PUNCTUAL_LIGHTS} found in that same order — see the module header
 * for the tier, the ordering rule, and the render-list-identical subtree
 * pruning. A hidden root yields the full no-light state, matching
 * `buildRenderList`'s empty list for a hidden root.
 *
 * Positions and directions are read through `getWorldPosition` /
 * `getWorldDirection`, which resolve the light's own ancestor chain on demand
 * — so the result is correct even before a frame-wide resolve pass, the
 * guarantee `Camera.updateViewMatrix` makes. Neither is **§43-interpolated**
 * (staged, 2026-08-04): a light animated by the simulation reads its last
 * resolved transform, one step behind the interpolated geometry at most — the
 * trade `particles.ts` records for particle positions, made for the same
 * reason.
 *
 * Reuses `out`. When requested, the ownership map receives each shadow-casting
 * light’s first tile and tile count for this collection.
 */
export function collectSceneLights(
  root: Node,
  out: SceneLights,
  layerMask: LayerMask = ALL_LAYERS,
  shadowCamera: ShadowFitCamera | null = null,
  owners?: Map<object, readonly [number, number]>,
): SceneLights {
  return collectLights(
    root,
    out,
    layerMask,
    shadowCamera,
    owners,
    prepareShadowMaps,
  );
}

/** Collects lighting and shadow requests without building maps, for renderers without a caster pipeline. */
export function collectUnshadowedSceneLights(
  root: Node,
  out: SceneLights,
  layerMask: LayerMask = ALL_LAYERS,
  shadowCamera: ShadowFitCamera | null = null,
  owners?: Map<object, readonly [number, number]>,
): SceneLights {
  return collectLights(root, out, layerMask, shadowCamera, owners);
}

function collectLights(
  root: Node,
  out: SceneLights,
  layerMask: LayerMask = ALL_LAYERS,
  shadowCamera: ShadowFitCamera | null = null,
  owners?: Map<object, readonly [number, number]>,
  prepare?: typeof prepareShadowMaps,
): SceneLights {
  owners?.clear();
  clearSceneLights(out);
  if (varianceShadowParams) out.varianceShadows = varianceShadowParams(root);

  if (!root.visible || !root.enabled) {
    return out;
  }

  if (isAmbientLightSource(root)) {
    writeLightColor(out.ambientColor, 0, root.ambientLight, 1);
  }

  walkPunctualFound = 0;
  walkDirectionalFound = 0;
  walkExtraCount = 0;
  walkPrimary = null;
  walkShadowCount = 0;
  walkShadowFound = 0;
  walkLayerMask = layerMask;
  collectFrom(root, out);
  compactExtraDirectionals(out);
  const light = walkPrimary as DirectionalLightSource | null;
  walkPrimary = null;
  if (light !== null) {
    out.hasDirectionalLight = true;
    light.getWorldDirection(out.direction);
    writeLightColor(out.directionalColor, 0, light.color, light.intensity);
  }
  if (prepare) prepare(root, out, light, shadowCamera, owners);
  else {
    out.hasShadow =
      walkShadowCount > 0 ||
      (light?.castShadow === true &&
        !!light.shadow &&
        !!light.computeShadowMatrix);
    walkShadowLights.length = 0;
  }

  if (walkPunctualFound > MAX_PUNCTUAL_LIGHTS + (out.clustered?.length ?? 0))
    warnLightOverflow(
      root,
      "positional",
      walkPunctualFound,
      MAX_PUNCTUAL_LIGHTS,
      warnedOverflowRoots,
    );
  if (walkDirectionalFound > MAX_DIRECTIONAL_LIGHTS)
    warnLightOverflow(
      root,
      "directional",
      walkDirectionalFound,
      MAX_DIRECTIONAL_LIGHTS,
      warnedDirectionalRoots,
    );
  return out;
}

function prepareShadowMaps(
  root: Node,
  out: SceneLights,
  light: DirectionalLightSource | null,
  shadowCamera: ShadowFitCamera | null,
  owners?: Map<object, readonly [number, number]>,
): void {
  const shadow = light?.shadow;
  if (
    light?.castShadow === true &&
    shadow !== undefined &&
    typeof light.computeShadowMatrix === "function"
  ) {
    out.hasShadow = true;
    const sunNear = light.isSunLight && shadowCamera ? shadowCamera.near : 0;
    out.shadowCascadeCount = writeDirectionalMaps(
      light,
      shadow,
      out.direction,
      out,
      shadowCamera,
      out.shadowCascadeSplits,
      out.shadowTileMatrices,
      sunNear,
    );
    if (out.shadowCascadeCount > 1) {
      out.shadowCascadeFade = shadow.cascadeFade ?? 0;
      out.shadowPunctualRange[6] = sunNear;
    }
    out.shadowMatrix.copy(out.shadowTileMatrices[0]);
    owners?.set(light, [0, out.shadowCascadeCount]);
    out.shadowMapSize = shadow.mapSize;
    out.shadowBias = shadow.bias;
    out.shadowNormalBias = shadow.normalBias;
    out.shadowIntensity = shadow.intensity ?? 1;
  }
  allocateShadowAtlas(root, out, shadowCamera, owners);
}

/**
 * The union of the layer masks `views` draw (W5.1) — what a backend passes
 * to {@link collectSceneLights} so a light is kept if *any* view of the frame
 * can see its layer. Empty `views` yields `0` (no light survives, nothing is
 * drawn anyway). Allocates nothing.
 */
export function unionViewLayerMask(views: readonly Viewport[]): LayerMask {
  let mask = 0;
  for (let i = 0; i < views.length; i += 1) {
    mask |= viewLayerMask(views[i]);
  }
  return mask >>> 0;
}

/** Write the spotlight's current projector lens and return the far plane used for shadow sampling. */
export function writeSpotLightProjection(
  out: Matrix4,
  light: Pick<
    SpotLightSource,
    | "range"
    | "shadowProjection"
    | "projector"
    | "projectorMap"
    | "outerConeAngle"
  >,
  shadow: Pick<PunctualShadowSource, "near" | "far" | "cameraUp">,
  px: number,
  py: number,
  pz: number,
  dx: number,
  dy: number,
  dz: number,
): number {
  const lens = light.shadowProjection;
  const far =
    (lens || light.projectorMap) && light.range > shadow.near
      ? light.range
      : shadow.far;
  const aspect =
    lens?.aspect ??
    (light.projector && light.projectorMap && !light.projectorMap.disposed
      ? light.projectorMap.width / light.projectorMap.height
      : 1);
  writeSpotShadowMatrix(
    out,
    px,
    py,
    pz,
    dx,
    dy,
    dz,
    light.outerConeAngle * (lens?.focus ?? 1),
    shadow.near,
    far,
    aspect,
    shadow.cameraUp,
  );
  return far;
}

/** One mutable reflected-light term with r187's `addAssign` and `mulAssign` updates. */
export interface ShaderLightTerm {
  /** The value produced by every update so far. */
  get value(): ShaderExpression;
  /** Adds an operand, mirroring r187's `addAssign`. */
  add(operand: ShaderOperand): void;
  /** Multiplies the accumulated value, mirroring r187's `mulAssign`. */
  multiply(operand: ShaderOperand): void;
}

/** The four accumulated light terms a lighting model writes (r187's `reflectedLight`). */
export interface ShaderReflectedLight {
  readonly directDiffuse: ShaderLightTerm;
  readonly directSpecular: ShaderLightTerm;
  readonly indirectDiffuse: ShaderLightTerm;
  readonly indirectSpecular: ShaderLightTerm;
}

/** The context values a lighting model's indirect term reads (r187's lighting `builder.context`). */
export interface ShaderLightingContextValues {
  /** Accumulated irradiance; {@link ShaderIrradianceNode} contributions add here. */
  readonly irradiance: ShaderLightTerm;
  /** Ambient occlusion, starting at one; {@link ShaderAONode} contributions multiply here. */
  readonly ambientOcclusion: ShaderLightTerm;
  readonly reflectedLight: ShaderReflectedLight;
}

/** Per-light data a model's direct term receives, mirroring r187's `lightingModel.direct` input. */
export interface ShaderDirectLightInput {
  /** Linear RGB radiance: the light's emitted color times its distance falloff. */
  readonly lightColor: ShaderExpression;
  /** Unit vector from the shaded fragment toward the light, in world space. */
  readonly lightDirection: ShaderExpression;
  readonly reflectedLight: ShaderReflectedLight;
}

/**
 * Mirror of r187's `LightingModel` hooks for an authored surface graph. The
 * direct term runs once per light of the {@link LightsNode} array, in array
 * order; the indirect term runs once after every direct light and reads the
 * context the {@link ShaderMaterialLighting} contributions have written.
 */
export interface ShaderLightingModel {
  direct(input: ShaderDirectLightInput): void;
  indirect?(context: ShaderLightingContextValues): void;
}

/**
 * Mirror of r187's `LightingNode` contract surface: a material lighting
 * contribution applied to a lighting context before the model runs.
 */
export interface ShaderMaterialLighting {
  apply(context: ShaderLightingContextValues): void;
}

/**
 * Mirror of r187's `LightingNode`: a material lighting contribution applied to
 * a lighting context before the model runs. The r187 base node declares a
 * `vec3` output, is accepted wherever light nodes are built, never caches, and
 * contributes nothing on its own; the mirror's base class applies nothing, and
 * the concrete contributions below override `apply`.
 */
export abstract class ShaderLightingNode implements ShaderMaterialLighting {
  apply(_context: ShaderLightingContextValues): void {}
}

/**
 * Mirror of r187's `AONode`: multiplies the context's ambient occlusion by one
 * node. r187 defaults the constructor argument to `null` and then multiplies
 * the context by it; fourJS refuses the missing operand (§85) instead of
 * building a graph that cannot compile.
 */
export class ShaderAONode extends ShaderLightingNode {
  readonly #aoNode: ShaderOperand;

  constructor(aoNode: ShaderOperand) {
    super();
    this.#aoNode = aoNode;
  }

  override apply({ ambientOcclusion }: ShaderLightingContextValues): void {
    ambientOcclusion.multiply(this.#aoNode);
  }
}

/** Mirror of r187's `IrradianceNode`: adds one node to the context's irradiance. */
export class ShaderIrradianceNode extends ShaderLightingNode {
  readonly #node: ShaderOperand;

  /** @param node - A node contributing irradiance, as r187's constructor requires. */
  constructor(node: ShaderOperand) {
    super();
    this.#node = node;
  }

  override apply({ irradiance }: ShaderLightingContextValues): void {
    irradiance.add(this.#node);
  }
}

/**
 * Mirror of r187's `LightsNode`: an explicit array of scene lights. The fourJS
 * engine collects a scene's lights into packed arrays; this node is the
 * authoring-side list an application hands to
 * {@link shaderLightingContext} when the shaded graph must evaluate exactly
 * those lights, in array order, independently of what the scene contains.
 */
export class LightsNode {
  #lights: readonly ShaderBoundLight[];

  constructor(lights: readonly ShaderBoundLight[] = []) {
    this.#lights = lights;
  }

  /** Configures the node with an array of lights, mirroring r187's chainable `setLights`. */
  setLights(lights: readonly ShaderBoundLight[]): this {
    this.#lights = lights;
    return this;
  }

  /** The configured array, in the order the graph evaluates it. */
  getLights(): readonly ShaderBoundLight[] {
    return this.#lights;
  }

  /** Whether the array holds any light. */
  get hasLights(): boolean {
    return this.#lights.length > 0;
  }
}

/**
 * Mirror of r187's `lights` factory: constructs a {@link LightsNode} and
 * configures it with the given array. The argument defaults to an empty array,
 * as r187's does.
 */
export function lights(list: readonly ShaderBoundLight[] = []): LightsNode {
  return new LightsNode().setLights(list);
}

/** The result of authoring a lighting context: the outgoing light and its light bindings. */
export interface ShaderLightingContext {
  /** The outgoing light: total diffuse (with the backdrop blended) plus the specular terms. */
  readonly outgoing: ShaderExpression;
  /** One binding per light of the node's array, in array order; attach each `update` to the draw hook. */
  readonly bindings: readonly ShaderLightBindings[];
}

/**
 * Mirror of r187's `lightingContext` factory and of the `LightsNode.setup`
 * evaluation it drives. Builds the context — zero irradiance, unit ambient
 * occlusion and four zero reflected-light terms — applies the material
 * lightings in array order, evaluates every light of `lightsNode`'s array the
 * way r187's `PointLightNode` does (its `directPointLight` color and
 * `getDistanceAttenuation` falloff, already credited against r187), runs the
 * model's direct and indirect terms, and blends the backdrop into the total
 * diffuse exactly as `LightsNode.setup` does: a backdrop without an alpha
 * replaces the total diffuse, and an alpha mixes it over the total diffuse.
 *
 * The bound light colors use the engine's packed native diffuse units — the
 * light's color times its intensity, three.js intensity over π — so the mirror
 * multiplies by π to hand the model r187's radiance units.
 *
 * @param builder - A surface-domain graph builder.
 * @param lightsNode - The explicit light list to evaluate.
 * @param model - The lighting model, or `null` for a context no model runs in.
 * @param materialLightings - AO and irradiance contributions, in array order.
 * @param backdropNode - A vec3 backdrop replacing or blending over the total diffuse.
 * @param backdropAlphaNode - A float mixing the backdrop over the total diffuse.
 * @throws RangeError when the backdrop operands have the wrong types, or when
 *   a directional light in the list is asked for a range or decay.
 */
export function shaderLightingContext(
  builder: ShaderGraphBuilder,
  lightsNode: LightsNode,
  model: ShaderLightingModel | null = null,
  materialLightings: readonly ShaderMaterialLighting[] = [],
  backdropNode: ShaderOperand | null = null,
  backdropAlphaNode: ShaderOperand | null = null,
): ShaderLightingContext {
  const zero3 = builder.vec3(0, 0, 0);
  const one = builder.constant(1);
  const reflectedLight: ShaderReflectedLight = {
    directDiffuse: createLightTerm(zero3),
    directSpecular: createLightTerm(zero3),
    indirectDiffuse: createLightTerm(zero3),
    indirectSpecular: createLightTerm(zero3),
  };
  const context: ShaderLightingContextValues = {
    irradiance: createLightTerm(zero3),
    ambientOcclusion: createLightTerm(one),
    reflectedLight,
  };
  for (const lighting of materialLightings) lighting.apply(context);

  const bindings: ShaderLightBindings[] = [];
  if (lightsNode.hasLights) {
    const position = builder
      .modelMatrix()
      .multiply(builder.vec4(builder.attribute("position"), 1))
      .swizzle("xyz");
    for (const light of lightsNode.getLights()) {
      const binding = new ShaderLightBindings(builder, light);
      bindings.push(binding);
      const delta = binding.read("position").subtract(position);
      const distance = delta.length();
      // r187 normalizes with `length || 1`, so a degenerate light vector
      // divides by one instead of producing NaN.
      const lightDirection = delta.divide(
        distance.compare("==", 0).choose(builder.constant(1), distance),
      );
      // r187's `getDistanceAttenuation` (Frostbite equation 26): the inverse
      // `max(distance^decay, 0.01)` falloff, windowed by the squared smooth
      // range cutoff when the light has one.
      const falloff = distance
        .pow(binding.read("decay"))
        .max(0.01)
        .reciprocal();
      const range = binding.read("range");
      const attenuation = range
        .compare(">", 0)
        .choose(
          falloff.multiply(
            distance.divide(range).fourthPower().oneMinus().clamp().square(),
          ),
          falloff,
        );
      const lightColor = binding
        .read("color")
        .multiply(Math.PI)
        .multiply(attenuation);
      model?.direct({ lightColor, lightDirection, reflectedLight });
    }
  }
  model?.indirect?.(context);

  let totalDiffuse = reflectedLight.directDiffuse.value.add(
    reflectedLight.indirectDiffuse.value,
  );
  if (backdropNode !== null) {
    const backdrop = builder.expression(backdropNode);
    if (builder.typeOf(backdrop) !== "vec3")
      throw new RangeError("A lighting-context backdrop must be a vec3.");
    if (backdropAlphaNode === null) {
      totalDiffuse = backdrop;
    } else {
      const alpha = builder.expression(backdropAlphaNode);
      if (builder.typeOf(alpha) !== "float")
        throw new RangeError(
          "A lighting-context backdrop alpha must be a float.",
        );
      totalDiffuse = totalDiffuse.mix(backdrop, alpha);
    }
  }
  const outgoing = totalDiffuse
    .add(reflectedLight.directSpecular.value)
    .add(reflectedLight.indirectSpecular.value);
  return { outgoing, bindings };
}

/** Builds one mutable term over the builder's snapshot-preserving locals. */
function createLightTerm(initial: ShaderExpression): ShaderLightTerm {
  let value = initial;
  return {
    get value() {
      return value;
    },
    add(operand) {
      value = value.add(operand);
    },
    multiply(operand) {
      value = value.multiply(operand);
    },
  };
}
