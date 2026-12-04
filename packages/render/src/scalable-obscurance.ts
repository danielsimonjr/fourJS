import {
  ShaderGraphBuilder,
  type ShaderExpression,
  type ShaderGraph,
} from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import type { EffectRenderPass, GraphEffect } from "./effect-pass.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";
import { sampling } from "./poisson-sampling.js";

/** Scalable ambient obscurance and separable depth-limited Gaussian filtering. */
export interface ScalableObscuranceOptions {
  readonly source: RenderTarget;
  readonly camera: Camera;
  readonly target?: RenderTarget | null;
  /** Two matching linear surfaces for vertical and horizontal filtering. Required when blurRadius is positive. */
  readonly scratch?: readonly [RenderTarget, RenderTarget];
  /** Optional encoded view normals. Without a map the pass derives normals from reconstructed view positions. */
  readonly normals?: Texture | RenderTargetTexture;
  readonly output?: "visibility" | "composite";
  readonly kernelRadius?: number;
  readonly scale?: number;
  readonly bias?: number;
  readonly minResolution?: number;
  readonly intensity?: number;
  readonly randomSeed?: number;
  readonly blurRadius?: number;
  readonly blurStdDev?: number;
  readonly blurDepthCutoff?: number;
  /**
   * Optional red-channel window-depth texture sampled in place of the
   * source's own depth attachment. r187 `SAOShader.getDepth` reads
   * `texture2D(tDepth, screenPosition).x` from the harness half-float copy.
   */
  readonly depthTexture?: Texture | RenderTargetTexture;
}
function output(
  b: ShaderGraphBuilder,
  v: ShaderExpression,
  composite: boolean,
) {
  const source = b.sampler("source");
  b.output.color = composite
    ? b.vec4(source.swizzle("xyz").multiply(v), source.swizzle("w"))
    : b.vec4(v, v, v, 1);
}
function obscurance(mapped: boolean, composite: boolean): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    { uv, one, small, origin, depth, position, center } = sampling(b);
  let n: ShaderExpression;
  if (mapped)
    n = b.sampler("normals", uv).swizzle("xyz").multiply(2).subtract(1);
  else {
    const face = origin.dFdx().cross(origin.dFdy());
    n = face
      .divide(face.length().max(small))
      .multiply(face.dot(origin).step(0).multiply(2).subtract(1));
  }
  const p = b.uniform("estimator", "vec4"),
    scale = p.swizzle("x"),
    minimum = p.swizzle("y"),
    bias = p.swizzle("z"),
    intensity = p.swizzle("w");
  const valid = (d: ShaderExpression) =>
    b.constant(0.000001).step(d.subtract(b.uniform("clear", "float")).abs());
  const angle = uv
    .add(b.uniform("seed", "float"))
    .dot([12.9898, 78.233])
    .mod(Math.PI)
    .sin()
    .multiply(43758.5453)
    .fract()
    .multiply(2 * Math.PI);
  const radius = b.uniform("radiusStep", "vec2");
  let sum = b.constant(0),
    count = b.constant(0),
    theta = angle,
    r = radius;
  for (let i = 0; i < 7; i++) {
    const q = uv.add(b.vec2(theta.cos(), theta.sin()).multiply(r)),
      d = depth(q),
      delta = position(q, d).subtract(origin),
      dist = delta.length().multiply(scale);
    const occlusion = n
      .dot(delta)
      .subtract(minimum)
      .divide(dist.max(small))
      .subtract(bias)
      .max(0)
      .divide(one.add(dist.multiply(dist)));
    const present = valid(d);
    sum = sum.add(occlusion.multiply(present));
    count = count.add(present);
    theta = theta.add((8 * Math.PI) / 7);
    r = r.add(radius);
  }
  const v = one
    .subtract(
      sum.divide(count.max(one)).multiply(intensity).multiply(valid(center)),
    )
    .saturate();
  output(b, v, composite);
  return b.graph();
}
function blur(radius: number, composite: boolean): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    { uv, one, depth, position, origin, center, occupied } = sampling(b);
  const sample = (p: ShaderExpression) => b.sampler("ao", p).swizzle("x");
  const step = b.uniform("step", "vec2"),
    cutoff = b.uniform("cutoff", "float"),
    sigma = b.uniform("gaussian", "float"),
    cz = origin.swizzle("z");
  let sum = sample(uv),
    weight = one;
  for (const sign of [1, -1]) {
    let active = one;
    for (let i = 1; i <= radius; i++) {
      const q = uv.add(step.multiply(sign * i)),
        d = depth(q);
      active = active.multiply(
        position(q, d).swizzle("z").subtract(cz).abs().step(cutoff),
      );
      const w = b
        .constant(Math.E)
        .pow(sigma.multiply(-i * i))
        .multiply(active);
      sum = sum.add(sample(q).multiply(w));
      weight = weight.add(w);
    }
  }
  output(b, one.mix(sum.divide(weight), occupied(center)), composite);
  return b.graph();
}
const cache = new Map<string, ShaderGraph>();
function cached(key: string, build: () => ShaderGraph) {
  let g = cache.get(key);
  if (!g) {
    g = build();
    cache.set(key, g);
  }
  return g;
}

/** Builds one SAO capture or a capture followed by vertical and horizontal depth-limited blur passes. */
export function createScalableObscurancePasses(
  options: ScalableObscuranceOptions,
): EffectRenderPass[] {
  const {
    source,
    camera,
    target = null,
    scratch,
    normals,
    kernelRadius = 100,
    scale = 1,
    bias = 0.5,
    minResolution = 0,
    intensity = 0.18,
    randomSeed = 0,
    blurRadius = 8,
    blurStdDev = 4,
    blurDepthCutoff = 0.01,
    depthTexture,
  } = options;
  if (
    !(source.depthTexture || depthTexture) ||
    source === target ||
    !Number.isFinite(camera.far) ||
    ![
      kernelRadius,
      scale,
      bias,
      minResolution,
      intensity,
      randomSeed,
      blurRadius,
      blurStdDev,
      blurDepthCutoff,
    ].every(Number.isFinite) ||
    kernelRadius < 0 ||
    scale <= 0 ||
    minResolution < 0 ||
    intensity < 0 ||
    !Number.isInteger(blurRadius) ||
    blurRadius < 0 ||
    blurRadius > 12 ||
    blurStdDev <= 0 ||
    blurDepthCutoff < 0
  )
    throw new RangeError(
      "Invalid SAO depth, camera range or sampling parameters.",
    );
  if (
    blurRadius &&
    (!scratch ||
      new Set([source, target, ...scratch]).size !== 4 ||
      scratch.some(
        (t) =>
          t.width !== source.width ||
          t.height !== source.height ||
          t.colorSpace !== "linear",
      ))
  )
    throw new RangeError(
      "SAO blur requires two matching, distinct linear scratch targets.",
    );
  if (
    normals &&
    "renderTarget" in normals &&
    (normals.renderTarget === target || scratch?.includes(normals.renderTarget))
  )
    throw new RangeError("SAO normal guidance cannot alias an output.");
  const m = new Matrix4(),
    common = {
      get clear() {
        return source.reversedDepthBuffer ? 0 : 1;
      },
      get inverse() {
        return Array.from(
          copyCameraProjection(
            camera,
            m,
            source.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
          ).invert().elements,
        );
      },
    };
  const composite = options.output !== "visibility";
  const make = (
    graph: ShaderGraph,
    destination: RenderTarget | null,
    textures: GraphEffect["textures"],
    uniforms: NonNullable<GraphEffect["uniforms"]>,
  ): EffectRenderPass => ({
    kind: "effect",
    source: source.colorTexture,
    target: destination,
    effect: {
      kind: "graph",
      graph,
      ...(depthTexture
        ? {
            textures: {
              sourceDepth: depthTexture,
              ...textures,
            },
          }
        : { sourceDepth: true as const, textures }),
      uniforms,
    },
  });
  const mix = !blurRadius && composite;
  const passes = [
    make(
      cached("ao" + Number(!!normals) + Number(mix), () =>
        obscurance(!!normals, mix),
      ),
      blurRadius ? scratch![0] : target,
      normals ? { normals } : undefined,
      {
        get inverse() {
          return common.inverse;
        },
        get clear() {
          return common.clear;
        },
        get estimator() {
          return [
            scale / camera.far,
            minResolution * camera.far,
            bias,
            intensity,
          ];
        },
        seed: randomSeed,
        get radiusStep() {
          return [
            kernelRadius / (7 * source.width),
            kernelRadius / (7 * source.height),
          ];
        },
      },
    ),
  ];
  if (blurRadius && scratch)
    for (const horizontal of [false, true]) {
      const combine = horizontal && composite;
      passes.push(
        make(
          cached("blur" + blurRadius + ":" + Number(combine), () =>
            blur(blurRadius, combine),
          ),
          horizontal ? target : scratch[1],
          { ao: scratch[horizontal ? 1 : 0].colorTexture },
          {
            get inverse() {
              return common.inverse;
            },
            get clear() {
              return common.clear;
            },
            gaussian: 1 / (2 * blurStdDev * blurStdDev),
            get cutoff() {
              return blurDepthCutoff * (camera.far - camera.near);
            },
            get step() {
              return horizontal
                ? [1 / source.width, 0]
                : [0, 1 / source.height];
            },
          },
        ),
      );
    }
  return passes;
}
