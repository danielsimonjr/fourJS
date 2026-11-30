import {
  ShaderGraphBuilder,
  type ShaderExpression,
  type ShaderGraph,
} from "@fourjs/materials";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import { Matrix4 } from "@fourjs/math";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";

/** Camera and view-space sampling settings for screen-space ambient occlusion. */
export interface AmbientOcclusionOptions {
  /** Scene color and sampleable depth produced by the same camera. */
  readonly source: RenderTarget;
  readonly camera: Camera;
  readonly target?: RenderTarget | null;
  /** Maximum occluder distance in camera-space units. Defaults to one. */
  readonly radius?: number;
  /** Strength of the darkening. Zero leaves source color intact. Defaults to one. */
  readonly intensity?: number;
}

let kernel: ShaderGraph | undefined;
function ambientKernel(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.attribute("uv"),
    inverse = b.uniform("inverseProjection", "mat4");
  const halfPixel = b.uniform("halfPixel", "vec2"),
    scale = b.uniform("scale", "vec2");
  const settings = b.uniform("settings", "vec2"),
    radius = settings.swizzle("x");
  const one = b.constant(1);
  const reconstruct = (coord: ShaderExpression) => {
    const depth = b.sampler("sourceDepth", coord).swizzle("x");
    const h = inverse.multiply(
      b.vec4(coord.multiply(2).subtract(1), depth, one),
    );
    const w = h.swizzle("w").max(1e-8);
    return { point: h.swizzle("xyz").divide(w), reciprocalW: w, depth };
  };
  const center = reconstruct(uv),
    sampleRadius = scale.multiply(radius).multiply(center.reciprocalW);
  const texel = halfPixel.multiply(2);
  const upper = b.constant([1, 1]).subtract(halfPixel);
  let sum = b.constant(0);
  // Opposite view-space unit directions cancel exactly on a plane, including a sloped plane.
  // A closer surface raises the paired horizon. Reject pairs spanning a distant silhouette.
  for (const axis of [
    [0.35, 0],
    [0, 0.35],
    [0.48, 0.48],
    [-0.48, 0.48],
  ]) {
    const delta = sampleRadius
      .multiply(axis)
      .divide(texel)
      .add(0.5)
      .floor()
      .multiply(texel);
    const direction = (coord: ShaderExpression) => {
      const v = reconstruct(coord.max(halfPixel).min(upper)).point.subtract(
        center.point,
      );
      const length = v.length().max(1e-6);
      return { height: v.swizzle("z").divide(length), length };
    };
    const a = direction(uv.add(delta)),
      c = direction(uv.subtract(delta));
    const weight = one
      .subtract(a.length.max(c.length).divide(radius.max(1e-6)))
      .saturate();
    const valid = b.constant(1e-5).step(a.length.min(c.length));
    sum = sum.add(
      a.height
        .add(c.height)
        .subtract(0.02)
        .max(0)
        .multiply(weight)
        .multiply(valid),
    );
  }
  const source = b.sampler("source");
  const amount = sum
    .multiply(0.5)
    .multiply(settings.swizzle("y"))
    .saturate()
    .multiply(
      one.subtract(
        center.depth.subtract(b.uniform("clearDepth", "float")).abs().step(0),
      ),
    );
  b.output.color = b.vec4(
    source.swizzle("xyz").multiply(one.subtract(amount)),
    source.swizzle("w"),
  );
  return b.graph();
}

/** Samples paired depth horizons, attenuates scene RGB at visible creases, and preserves source alpha. */
export function createAmbientOcclusionPass(
  options: AmbientOcclusionOptions,
): EffectRenderPass {
  const { source, camera, target = null, radius = 1, intensity = 1 } = options;
  if (!source.depthTexture || source === target)
    throw new RangeError(
      "Ambient occlusion requires sampleable depth and a distinct destination.",
    );
  if (![radius, intensity].every((v) => Number.isFinite(v) && v >= 0))
    throw new RangeError(
      "Ambient occlusion needs finite nonnegative radius and intensity.",
    );
  const projection = new Matrix4();
  return {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph: (kernel ??= ambientKernel()),
      sourceDepth: true,
      uniforms: {
        settings: [radius, intensity],
        get clearDepth() {
          return source.reversedDepthBuffer ? 0 : 1;
        },
        get inverseProjection() {
          return Array.from(
            copyCameraProjection(
              camera,
              projection,
              source.reversedDepthBuffer
                ? "reversed-zero-to-one"
                : "zero-to-one",
            ).invert().elements,
          );
        },
        get scale() {
          const e = camera.projectionMatrix.elements;
          return [e[0] / 2, e[5] / 2];
        },
        get halfPixel() {
          return [0.5 / source.width, 0.5 / source.height];
        },
      },
    },
  };
}
