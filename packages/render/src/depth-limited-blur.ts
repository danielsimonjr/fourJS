import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { Camera } from "@fourjs/scene";
import { projectionUniform } from "./depth-projection.js";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";
/** A symmetric RGBA kernel with offsets in source pixels and a depth cutoff in scene units. */
export interface DepthLimitedBlurOptions {
  readonly source: RenderTarget;
  readonly camera: Camera;
  readonly target?: RenderTarget | null;
  readonly depthCutoff: number;
  /** Center weight followed by the weights at each outward pair of offsets. */
  readonly weights: readonly number[];
  /** One offset for each noncentral weight, ordered from the center outward. */
  readonly offsets: readonly (readonly [number, number])[];
  /**
   * Optional red-channel window-depth texture sampled in place of the
   * source's own depth attachment. The #1409e scene-input harness stores
   * window depth in the red channel of a half-float copy, and the r187
   * `DepthLimitedBlurShader` comparison reads that copy — deciding the
   * per-tap depth breaks from the unrounded attachment could break on the
   * other side of a cutoff the reference does not. The texture must hold
   * window depth in the source's own depth convention.
   */
  readonly depthTexture?: RenderTargetTexture | Texture;
}
const kernels = new Map<number, ShaderGraph>();
function kernel(radius: number): ShaderGraph {
  const cached = kernels.get(radius);
  if (cached) return cached;
  const b = new ShaderGraphBuilder("screen"),
    uv = b.uv(),
    one = b.expression(1),
    z = b.sampler("sourceDepth").swizzle("x");
  const rev = b.uniform("reversed", "float");
  b.output.coverage = one.subtract(
    b.expression(1 - 1e-6).step(z.mix(one.subtract(z), rev)),
  );
  let weight = b.uniform("center", "float"),
    sum = b.sampler("source").multiply(weight);
  if (radius) {
    const p = b.uniform("projection", "vec4"),
      texel = b.uniform("texel", "vec2"),
      cutoff = b.uniform("cutoff", "float");
    const depth = (d: typeof z) =>
      p
        .swizzle("y")
        .subtract(d.multiply(p.swizzle("w")))
        .divide(p.swizzle("x").subtract(d.multiply(p.swizzle("z"))));
    const center = depth(z);
    for (const sign of [1, -1]) {
      let open = one;
      for (let i = 0; i < radius; i++) {
        const tap = b.uniform("tap" + i, "vec3"),
          delta = texel.multiply(tap.swizzle("xy")),
          coord = sign === 1 ? uv.add(delta) : uv.subtract(delta);
        open = open.multiply(
          depth(b.sampler("sourceDepth", coord).swizzle("x"))
            .subtract(center)
            .abs()
            .step(cutoff),
        );
        const w = tap.swizzle("z").multiply(open);
        sum = sum.add(b.sampler("source", coord).multiply(w));
        weight = weight.add(w);
      }
    }
  }
  b.output.color = sum.divide(weight);
  const graph = b.graph();
  kernels.set(radius, graph);
  return graph;
}
/** Blurs source RGBA until each side independently encounters a depth discontinuity. Far-plane pixels preserve the destination. */
export function createDepthLimitedBlurPass({
  source,
  camera,
  target = null,
  depthCutoff,
  weights,
  offsets,
  depthTexture,
}: DepthLimitedBlurOptions): EffectRenderPass {
  if ((!source.depthTexture && !depthTexture) || target === source)
    throw new RangeError(
      "Depth-limited blur requires sampleable depth and a distinct destination.",
    );
  if (
    weights.length !== offsets.length + 1 ||
    weights[0] <= 0 ||
    !weights.every((w) => Number.isFinite(w) && w >= 0) ||
    !offsets.every((v) => v.every(Number.isFinite)) ||
    !Number.isFinite(depthCutoff) ||
    depthCutoff < 0
  )
    throw new RangeError(
      "Depth-limited blur requires finite offsets, a positive center weight and nonnegative weights and cutoff.",
    );
  const projection = projectionUniform(camera, source),
    texel = [0, 0];
  const uniforms: Record<string, number | readonly number[]> = {
    center: weights[0],
    get reversed() {
      return Number(source.reversedDepthBuffer === true);
    },
  };
  if (offsets.length) {
    Object.defineProperties(uniforms, {
      projection: { enumerable: true, get: projection },
      texel: {
        enumerable: true,
        get() {
          texel[0] = 1 / source.width;
          texel[1] = 1 / source.height;
          return texel;
        },
      },
    });
    uniforms.cutoff = depthCutoff;
  }
  offsets.forEach(([x, y], i) => {
    uniforms["tap" + i] = [x, y, weights[i + 1]];
  });
  return {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      ...(depthTexture
        ? { textures: { sourceDepth: depthTexture } }
        : { sourceDepth: true }),
      graph: kernel(offsets.length),
      uniforms,
    },
  };
}
