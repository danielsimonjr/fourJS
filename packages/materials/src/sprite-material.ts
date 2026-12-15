/**
 * `SpriteMaterial` (§55, §57) — one texture, one tint.
 *
 * §55 requires sprites to carry a texture plus "tint and opacity", and §57
 * lists `SpriteMaterial` as a member of the `Material` family. This packet
 * implements the MVP-tier member: the texture that is sampled, and a straight
 * (non-premultiplied) RGBA tint the sample is multiplied by.
 *
 * As with `UnlitMaterial`, §57's abstract `Material` base was **not** introduced
 * by this packet: every field of it (`opacity`, `transparent`, `blendMode`,
 * `depthTest`, `depthWrite`, `colorWrite`, `stencil`) is render state whose
 * meaning is fixed by the backend packet that translates it into GL calls, and a
 * base class with two subclasses that share nothing but an id and a version
 * constrains nothing.
 *
 * **The base landed on 2026-08-06** (`material.ts`), the backend that gives its
 * fields meaning having shipped in between, and this class extends it: the id
 * spaces merged onto one counter exactly as predicted (see
 * {@link SpriteMaterial.id}), and `version`, `markDirty`, `dispose`, and §57's
 * six render-state fields now live on {@link Material}. This class also gained
 * the {@link SpriteMaterial.kind} discriminant its two siblings already had,
 * now that it shares a base — and therefore a `Renderable.material` slot —
 * with them.
 *
 * ## Where the texture type is declared (decision, WP-3a.3; moved by R-19)
 *
 * In `texture.ts`, as {@link MaterialTexture} — read that module's header for
 * why the contract lives in this package at all rather than being imported from
 * `@fourjs/render`, which owns the concrete class. It was declared *here* while
 * sprites were the only textured pipeline; R-19 gave `UnlitMaterial` and
 * `LitMaterial` a `map`, which made it the family's texture contract.
 * {@link SpriteTexture} stays exported from this module, as an alias, because
 * it is a published name.
 *
 * ## Ownership (§83)
 *
 * A material **points at** its texture; it does not own it. One texture atlas
 * routinely backs hundreds of materials, so {@link Material.dispose} — which
 * this class inherits unchanged — deliberately does *not* dispose the texture:
 * whoever created the texture disposes it. Tearing it out from under its other
 * users is exactly the bug the ownership rule exists to prevent. This is the
 * same rule `Renderable` follows for its geometry and material.
 */

import { Material, type MaterialOptions } from "./material.js";
import type { MaterialTexture } from "./texture.js";
import type { ColorRGBA } from "./unlit-material.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";
import { rotateShaderPosition } from "./shader-uv.js";

/**
 * The read surface of a texture, as a sprite material and a rendering backend
 * see it (§77) — the published name for {@link MaterialTexture}, which is the
 * same contract under the name it grew into when `UnlitMaterial` and
 * `LitMaterial` gained a `map` (R-19, 2026-08-07).
 */
export type SpriteTexture = MaterialTexture;

/**
 * Construction arguments of {@link SpriteMaterial} — its texture and tint, plus
 * §57's shared render state from {@link MaterialOptions}.
 */
export interface SpriteMaterialOptions extends MaterialOptions {
  /** Minimum surviving sampled alpha, after tint and opacity. */
  alphaCutoff?: number | null;
  /** Uses object-space hashed alpha coverage. */
  alphaHash?: boolean;
  /**
   * The texture to sample. Required: a sprite material without one draws
   * nothing, and defaulting it would hide the mistake behind an invisible
   * sprite instead of a type error.
   */
  texture: SpriteTexture;

  /**
   * Initial tint, copied into the material's own array. Defaults to opaque
   * white `[1, 1, 1, 1]`, which multiplies the sampled texel to no change.
   */
  tint?: readonly [number, number, number, number];
}

/**
 * The prefix this family member's ids carry.
 *
 * It used to front a **separate** counter from `UnlitMaterial`'s, because §57's
 * `Material` base — which is what owns one id space for the whole family — was
 * not WP-3a.3's to introduce. The base landed 2026-08-06 and the counter behind
 * this prefix is now the family-wide one in `material.ts`; the prefix stays,
 * because two members sharing the `material-` prefix would mint colliding ids,
 * which is precisely what a cache key must never do (decision, WP-3a.3).
 */
const ID_PREFIX = "sprite-material";

/** Rejects non-finite tint components (§85). */
function requireFinite(name: string, value: number): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `Tint component ${name} must be finite; got ${String(value)} ` +
        "(§85: NaN and infinite values).",
    );
  }
  return value;
}

/**
 * A material that samples one texture and multiplies it by a tint (§55, §57).
 *
 * ```ts
 * const material = new SpriteMaterial({ texture, tint: [1, 0.8, 0.8, 1] });
 * material.setTint(1, 1, 1, 0.5);   // half-transparent, version += 1
 * material.dispose();               // §83 — the texture is *not* disposed
 * ```
 *
 * The fragment colour a backend produces is `texture(map, uv) * tint`, with
 * **straight (non-premultiplied) alpha** on both sides: §66 lists premultiplied
 * and straight alpha policies as a requirement and the MVP tier commits to
 * straight, matching `UnlitMaterial.color` and `Viewport.clearColor`. The
 * premultiplied path arrives with §66's blend-mode state.
 *
 * Sprite nodes own frame regions, sizing, nine-slice layout and billboard
 * orientation. Alpha cutoff lives on this material. Normal-mapped sprites
 * use StandardMaterial so lighting and tangent handling follow mesh rendering.
 *
 * ## Version, not events
 *
 * Backends cache uniform uploads and texture bindings against
 * {@link Material.version}, the same contract `UnlitMaterial`,
 * `BufferGeometry`, and `Transform` offer. {@link SpriteMaterial.setTint} and
 * the {@link SpriteMaterial.texture} setter bump it; writing into the tint array
 * in place does not, and must be announced with {@link Material.markDirty}.
 *
 * ## Blending (§66)
 *
 * The sprite pipeline blends **by construction** — it did before §57's
 * `transparent` flag existed and it still does, so a textured quad with an
 * alpha channel composites whether or not the material declares itself
 * transparent. What {@link Material.transparent} decides for a sprite is
 * therefore only its place in §66's sort key 2, and
 * {@link Material.blendMode} — honoured here whatever `transparent` says —
 * decides how it composites: `"additive"` gives the usual glow sprite.
 *
 * Materials are **shared, not owned by nodes** (§83): any number of sprites may
 * point at one, and disposing it is the job of whoever created it.
 */
export class SpriteMaterial extends Material {
  /**
   * Pipeline discriminant (§57, §64) — see `UnlitMaterial.kind`. Added
   * 2026-08-06, when this class joined the {@link Material} base and with it
   * the discriminated union a `Renderable`'s material is dispatched through.
   */
  readonly kind = "sprite" as const;

  /**
   * Straight RGBA in 0…1 multiplied into the sampled texel; opaque white by
   * default.
   *
   * The array instance is `readonly` — write *into* it — because a backend may
   * hold a reference to it, and replacing the array wholesale would leave that
   * reference pointing at the old tint forever. Use
   * {@link SpriteMaterial.setTint}, or write components directly and call
   * {@link Material.markDirty}.
   *
   * Values outside 0…1 are passed through rather than clamped, matching
   * `UnlitMaterial.color`: clamping would silently rewrite authored data, and
   * §60a's extended-range colours are exactly what this array will carry.
   * Non-finite components are rejected (§85).
   */
  readonly tint: ColorRGBA;

  #texture: SpriteTexture;
  #alphaCutoff: number | null = null;
  /** Object-space stochastic coverage for partially transparent texels. */
  alphaHash: boolean;
  /** GPU mask encoding. Negative values enable hashed coverage while retaining the cutoff. */
  get alphaMask(): number {
    const cutoff = this.#alphaCutoff ?? 0;
    return this.alphaHash ? -1 - cutoff : cutoff;
  }
  /** Minimum surviving sampled alpha, or null to disable the cutoff. */
  get alphaCutoff(): number | null {
    return this.#alphaCutoff;
  }
  set alphaCutoff(value: number | null) {
    if (value !== null && (!Number.isFinite(value) || value < 0))
      throw new RangeError(
        "Sprite alpha cutoff must be finite and nonnegative.",
      );
    this.#alphaCutoff = value;
  }

  constructor(options: SpriteMaterialOptions) {
    super(ID_PREFIX, options);
    this.alphaCutoff = options.alphaCutoff ?? null;
    this.alphaHash = options.alphaHash ?? false;
    this.#texture = options.texture;
    const tint = options.tint ?? [1, 1, 1, 1];
    this.tint = [
      requireFinite("red", tint[0]),
      requireFinite("green", tint[1]),
      requireFinite("blue", tint[2]),
      requireFinite("alpha", tint[3]),
    ];
  }

  /**
   * The texture this material samples (§77). Assigning a different one bumps
   * {@link Material.version}, which is what makes a backend re-bind.
   *
   * The version this bumps does **not** follow the texture's own: a texture
   * whose texels change bumps *its* version, and a backend validates its
   * texture upload against that one. Folding the two together would force a
   * material to subscribe to its texture, which is the subscription §53
   * rejected in favour of version counters in the first place.
   *
   * The **old texture is not disposed** — it may still back other materials
   * (§83). Nor is the new one adopted: this material points at it and nothing
   * more.
   */
  get texture(): SpriteTexture {
    return this.#texture;
  }

  set texture(value: SpriteTexture) {
    this.#texture = value;
    this.markDirty();
  }

  /**
   * Writes the tint and bumps {@link Material.version} once. Returns
   * `this` for chaining (§7b's mutate-and-return convention).
   *
   * `alpha` defaults to `1` rather than to the current alpha, for the reason
   * `UnlitMaterial.setColor`'s does: the three-argument form reads as "tint it
   * this colour", and silently inheriting a previous transparency would make
   * the same call mean different things at different times.
   */
  setTint(red: number, green: number, blue: number, alpha = 1): this {
    // Validate before the first write — see UnlitMaterial.setColor (the
    // 2026-08-04 torn-state review fix, applied to all three materials).
    const validRed = requireFinite("red", red);
    const validGreen = requireFinite("green", green);
    const validBlue = requireFinite("blue", blue);
    const validAlpha = requireFinite("alpha", alpha);
    this.tint[0] = validRed;
    this.tint[1] = validGreen;
    this.tint[2] = validBlue;
    this.tint[3] = validAlpha;
    this.markDirty();
    return this;
  }
}

/**
 * r187 `SpriteNodeMaterial`'s per-node overrides, as `setupPositionView`
 * applies them. `positionNode` replaces the sprite center (r187's default
 * projects the object position through the model-view matrix), and
 * `scaleNode` multiplies the sprite's scale — r187 splats the override to
 * `vec2`, so a scalar scales both axes alike.
 */
export interface ShaderSpriteNodeOverrides {
  /** Sprite-center replacement — r187's `positionNode` field. */
  positionNode?: ShaderOperand;
  /** Sprite-scale multiplier — r187's `scaleNode` field. */
  scaleNode?: ShaderOperand;
  /** Corner rotation in radians — r187's `rotationNode` field. */
  rotationNode?: ShaderOperand;
  /** Fallback when `rotationNode` is unset — r187's `materialRotation`. */
  materialRotation?: ShaderOperand;
  /** Normalized sprite anchor. The center of the unit quad is [0.5, 0.5]. */
  center?: ShaderOperand;
  /** Disable perspective shrinkage by scaling the offset by the center's clip W. */
  sizeAttenuation?: boolean;
  /** Project the camera-facing corner directly when the view rotates. */
  projectionMatrix?: ShaderExpression;
}

/**
 * Builds r187 `SpriteNodeMaterial`'s vertex position for a camera-facing
 * quad with the per-node overrides applied. r187's
 * `setupPositionView` multiplies `modelViewMatrix` by `vec3(positionNode ||
 * 0)` for the center, scales the geometry corner by `modelWorldMatrix`
 * column lengths and `vec2(scaleNode)`, rotates with `rotationNode ||
 * materialRotation`, and adds the corner in view space before projection.
 * Supply the camera projection for rotated views. Axis-aligned views may
 * use the built-in view-projection matrix since the offset has w = 0.
 */
export function shaderSpriteNodeClipPosition(
  builder: ShaderGraphBuilder,
  center: ShaderOperand,
  overrides: ShaderSpriteNodeOverrides = {},
): ShaderExpression {
  const position = overrides.positionNode ?? center;
  const model = builder.modelMatrix();
  const column = (matrix: ShaderExpression, axis: readonly number[]) =>
    matrix.multiply(axis).swizzle("xyz");
  let scale = builder.vec2(
    column(model, [1, 0, 0, 0]).length(),
    column(model, [0, 1, 0, 0]).length(),
  );
  if (overrides.scaleNode !== undefined) {
    scale = scale.multiply(builder.expression(overrides.scaleNode));
  }
  let corner = builder.attribute("position").swizzle("xy");
  if (overrides.center !== undefined)
    corner = corner.subtract(
      builder.expression(overrides.center).subtract(0.5),
    );
  let aligned = corner.multiply(scale);
  const rotation =
    overrides.rotationNode !== undefined
      ? builder.expression(overrides.rotationNode)
      : overrides.materialRotation !== undefined
        ? builder.expression(overrides.materialRotation)
        : builder.constant(0);
  aligned = rotateShaderPosition(builder, aligned, rotation);
  const centerClip = builder
    .modelViewProjection()
    .multiply(builder.vec4(position, 1));
  if (overrides.sizeAttenuation === false)
    aligned = aligned.multiply(centerClip.swizzle("w"));
  const cornerClip = (
    overrides.projectionMatrix ?? builder.viewProjection()
  ).multiply(builder.vec4(aligned, 0, 0));
  return centerClip.add(cornerClip);
}
