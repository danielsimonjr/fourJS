import { ShaderGraphBuilder, type ShaderExpression } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import {
  validateEffectRenderPass,
  type EffectRenderPass,
} from "./effect-pass.js";
import { noiseAngle, poissonSpiral, sampling } from "./poisson-sampling.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

/** Independent RGB signal and geometry guides for edge-preserving Poisson denoising. */
export interface PoissonDenoiseOptions {
  readonly source: RenderTarget;
  readonly camera: Camera;
  readonly normals: Texture | RenderTargetTexture;
  readonly signal?: Texture | RenderTargetTexture;
  readonly target?: RenderTarget | null;
  readonly noise?: Texture | RenderTargetTexture;
  readonly noiseChannel?: 0 | 1 | 2 | 3;
  readonly radius?: number;
  readonly samples?: number;
  readonly rings?: number;
  readonly radiusExponent?: number;
  readonly lumaPhi?: number;
  readonly normalPhi?: number;
  readonly depthPhi?: number;
  /**
   * Optional red-channel window-depth texture sampled in place of the
   * source's own depth attachment. r187 `PoissonDenoiseShader.getDepth` is
   * `textureLod(tDepth, uv.xy, 0.0).r`, and the #1409e scene-input harness
   * holds window depth in exactly that channel of a half-float copy, so
   * passing it here makes both sides sample one depth image instead of the
   * attachment's 24-bit fixed-point staircase.
   */
  readonly depthTexture?: Texture | RenderTargetTexture;
}

/**
 * Filters linear RGB using luminance, view-space plane distance and encoded
 * view normals. Preserves centre alpha. Fragments whose window depth is the
 * clear value, or whose packed view normal is the zero vector, **discard** —
 * the destination texel is left unchanged — matching r187
 * `PoissonDenoiseShader.js`:
 *
 * `if (depth == 1. || dot(viewNormal, viewNormal) == 0.) { discard; }`
 *
 * (`depth == 1.` is the forward-buffer spelling; this pass uses the `clear`
 * uniform so a reversed attachment discards at 0). Writing the source colour
 * there would be a different operator: r187's discard is destination-preserve,
 * not source passthrough.
 */
export function createPoissonDenoisePass(
  options: PoissonDenoiseOptions,
): EffectRenderPass {
  const {
    source,
    camera,
    normals,
    signal,
    target = null,
    noise,
    noiseChannel = 0,
    radius = 4,
    samples = 16,
    rings = 2,
    radiusExponent = 1,
    lumaPhi = 5,
    normalPhi = 5,
    depthPhi = 5,
  } = options;
  const depthTexture = options.depthTexture;
  if (
    !(source.depthTexture || depthTexture) ||
    source === target ||
    ![
      radius,
      samples,
      rings,
      radiusExponent,
      lumaPhi,
      normalPhi,
      depthPhi,
    ].every(Number.isFinite) ||
    !Number.isInteger(samples) ||
    samples < 1 ||
    samples > 16 ||
    radius < 0 ||
    rings <= 0 ||
    radiusExponent <= 0 ||
    lumaPhi <= 0 ||
    depthPhi <= 0 ||
    normalPhi <= 0 ||
    !Number.isInteger(noiseChannel) ||
    noiseChannel < 0 ||
    noiseChannel > 3
  )
    throw new RangeError(
      "Expected sampleable scene depth and valid Poisson denoising parameters.",
    );
  if (
    [signal, normals, depthTexture, noise].some(
      (t) => t && "renderTarget" in t && t.renderTarget === target,
    )
  )
    throw new RangeError(
      "Poisson denoising requires a separate output target.",
    );
  const b = new ShaderGraphBuilder("screen"),
    { uv, one, small, depth, position, center, origin, occupied } = sampling(b);
  const color = (p: ShaderExpression) =>
    b.sampler(signal ? "signal" : "source", p);
  const normal = (p: ShaderExpression) =>
    b.sampler("normals", p).swizzle("xyz").multiply(2).subtract(1);
  const n = normal(uv),
    base = color(uv),
    rgb = base.swizzle("xyz"),
    luma = b.constant([0.2125, 0.7154, 0.0721]),
    lum = rgb.dot(luma),
    texel = b.uniform("texel", "vec2"),
    phi = b.uniform("phi", "vec3");
  const angle = noise
    ? b
        .sampler(
          "noise",
          uv.divide(texel).multiply(b.uniform("noiseTexel", "vec2")).fract(),
        )
        .swizzle((["x", "y", "z", "w"] as const)[noiseChannel])
        .multiply(2 * Math.PI)
    : noiseAngle(uv.divide(texel).floor());
  const spiral = poissonSpiral(
    b,
    uv,
    texel,
    angle,
    b.uniform("radius", "float"),
    samples,
    rings,
    radiusExponent,
  );
  const colorPhi = phi.swizzle("x"),
    planePhi = phi.swizzle("y"),
    anglePhi = phi.swizzle("z");
  let sum = rgb,
    total = one;
  for (let i = 0; i < samples; i++) {
    const q = spiral(i),
      c = color(q).swizzle("xyz"),
      d = depth(q),
      pos = position(q, d);
    const w = n
      .dot(normal(q))
      .max(0)
      .pow(anglePhi)
      .multiply(
        one
          .subtract(lum.subtract(c.dot(luma)).abs().divide(colorPhi))
          .saturate(),
      )
      .multiply(
        one
          .subtract(origin.subtract(pos).dot(n).abs().divide(planePhi))
          .saturate(),
      )
      .multiply(occupied(d));
    sum = sum.add(c.multiply(w));
    total = total.add(w);
  }
  // r187 discards rather than writing. Coverage ≤ 0 is the graph equivalent
  // (`ShaderGraph.coverage`): nonpositive fragments leave the destination.
  const keep = occupied(center).multiply(small.step(n.dot(n)));
  b.output.coverage = keep;
  b.output.color = b.vec4(rgb.mix(sum.divide(total), keep), base.swizzle("w"));
  const m = new Matrix4();
  const depthInput = depthTexture;
  const pass = {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph: b.graph(),
      ...(depthInput ? {} : { sourceDepth: true as const }),
      textures: {
        ...(depthInput ? { sourceDepth: depthInput } : {}),
        normals,
        ...(signal ? { signal } : {}),
        ...(noise ? { noise } : {}),
      },
      uniforms: {
        radius,
        phi: [lumaPhi, depthPhi, normalPhi],
        get texel() {
          return [1 / source.width, 1 / source.height];
        },
        get inverse() {
          return Array.from(
            copyCameraProjection(
              camera,
              m,
              source.reversedDepthBuffer
                ? "reversed-zero-to-one"
                : "zero-to-one",
            ).invert().elements,
          );
        },
        get clear() {
          return source.reversedDepthBuffer ? 0 : 1;
        },
      },
    },
  } satisfies EffectRenderPass;
  if (noise)
    Object.defineProperty(pass.effect.uniforms, "noiseTexel", {
      enumerable: true,
      get: () => [1 / noise.width, 1 / noise.height],
    });
  validateEffectRenderPass(pass);
  return pass;
}
