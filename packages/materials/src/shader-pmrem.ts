/**
 * TSL `nodes/pmrem` `PMREMNode` / `pmremTexture` (three@0.187.0
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/pmrem/PMREMNode.js | src/nodes/pmrem/PMREMNode.js}).
 *
 * ## What r187's node does
 *
 * `pmremTexture(value, uvNode, levelNode)` wraps a source texture, generates a
 * PMREM for it on the renderer the first time it is drawn, and samples the
 * result: `texture.sample(materialEnvRotation * uv).level(roughnessToMip(level,
 * maxLod)).rgb`. A fourJS graph never generates anything at draw time — the
 * prefiltered cube is what {@link PmremGenerator} already published — so this
 * helper takes the **already filtered** cube and emits the same lookup. The
 * generation half is #1398d's `PmremGenerator`, whose level 0 is the unfiltered
 * capture and whose `radianceMips` are the rough levels; r187's `pmremVersion`
 * cache and its per-renderer `WeakMap` have no counterpart because there is
 * nothing to regenerate.
 *
 * ## The level mapping, written out
 *
 * r187 maps a roughness to a level with the inverse of its own
 * `lodToRoughness`: `maxLod × r × (2 − r)` where `r` is the roughness clamped
 * to `[0, 1]`. {@link shaderPmremLevel} is that expression as graph operators,
 * so a caller hands both engines the same roughness number and gets the same
 * level out — which is what makes `pmremTexture(..., roughness)` comparable
 * instead of a lookup at a hard-coded level.
 *
 * ## What is not claimed
 *
 * The lookup's cube direction rotation by `materialEnvRotation` and r187's
 * fallback to the builder context's `getTextureLevel` are both unclaimed: a
 * fourJS graph states its rotation and level explicitly, so a comparison passes
 * them rather than relying on r187's implicit context. r187's `PMREMNode` can
 * **generate** a PMREM from an equirectangular `value` through
 * `fromEquirectangular` on first draw; this helper never generates — it samples
 * a **cube** the caller already bound through {@link ShaderPmremTextureOptions.sampler},
 * which is the fourJS analogue of a prefiltered cubemap only. Equirectangular
 * sources are out of scope for the graph helper and are named in the ledgers.
 */

import type {
  ShaderGraphBuilder,
  ShaderExpression,
  ShaderOperand,
} from "./node-material-builder.js";

/** The PMREM sampler slot a graph samples a prefiltered cube through. */
export interface ShaderPmremTextureOptions {
  /** The sampler name the material binds the filtered cube to. */
  readonly sampler: string;
  /**
   * The cube lookup direction (r187's `uvNode`). Defaults to the graph's own
   * environment direction, which is the builder's cube direction.
   */
  readonly direction?: ShaderExpression;
  /**
   * The roughness the level is derived from (r187's `levelNode`). Defaults to
   * level 0; {@link shaderPmremLevel} turns a roughness into the level r187
   * would sample.
   */
  readonly roughness?: ShaderOperand;
  /** The last level of the filtered chain (r187's `_maxLod`). Defaults to 5, r187's 256-texel chain. */
  readonly maxLod?: number;
}

/** r187's `roughnessToMip`: the level a PMREM is prefiltered for at `roughness`. */
export function shaderPmremLevel(
  builder: ShaderGraphBuilder,
  roughness: ShaderOperand,
  maxLod: number,
): ShaderExpression {
  if (!Number.isInteger(maxLod) || maxLod < 0)
    throw new RangeError("A PMREM maxLod must be a nonnegative integer.");
  const r = builder.expression(roughness).clamp(0, 1);
  return r
    .multiply(builder.constant(2).subtract(r))
    .multiply(builder.constant(maxLod));
}

/**
 * r187's `pmremTexture`: samples the filtered cube `sampler` in the direction
 * of r187's own lookup, at the level `roughness` maps to. Returns the sampled
 * `vec3` radiance — r187's `.rgb` — so a caller writes it straight into a
 * colour slot.
 */
export function shaderPmremTexture(
  builder: ShaderGraphBuilder,
  options: ShaderPmremTextureOptions,
): ShaderExpression {
  const maxLod = options.maxLod ?? 5;
  const direction = options.direction ?? builder.cubeDirection();
  const level =
    options.roughness === undefined
      ? builder.constant(0)
      : shaderPmremLevel(builder, options.roughness, maxLod);
  return builder
    .sampler(options.sampler, direction, "cube")
    .level(level)
    .swizzle("xyz");
}
