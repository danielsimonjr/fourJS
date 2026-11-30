import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import { Matrix4 } from "@fourjs/math";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";

/** Source camera, focus plane and image-space aperture settings for a depth-of-field pass. */
export interface DepthOfFieldOptions {
  /** Scene color and sampleable depth from a single camera view. */
  readonly source: RenderTarget;
  /** Camera whose projection produced the source depth. */
  readonly camera: Camera;
  readonly target?: RenderTarget | null;
  /** Positive camera-space distance to the focus plane, in world units. */
  readonly focusDistance: number;
  /** Radius in source pixels for a point at infinity. Defaults to four. */
  readonly aperture?: number;
  /** Maximum blur radius in source pixels. Defaults to eight. */
  readonly maxRadius?: number;
}

let kernel: ShaderGraph | undefined;
function depthKernel(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.attribute("uv");
  const center = b.sampler("source"),
    depth = b.sampler("sourceDepth", uv).swizzle("x");
  const ndc = depth;
  const projection = b.uniform("projection", "vec4"),
    lens = b.uniform("lens", "vec3");
  // For view-space z=-distance: ndc=(-A*distance+B)/(-C*distance+D).
  const p = projection
    .swizzle("x")
    .subtract(ndc.multiply(projection.swizzle("z")));
  const q = projection
    .swizzle("y")
    .subtract(ndc.multiply(projection.swizzle("w")));
  const radius = q
    .subtract(p.multiply(lens.swizzle("x")))
    .abs()
    .divide(q.abs().max(1e-8))
    .multiply(lens.swizzle("y"))
    .min(lens.swizzle("z"));
  const step = b.uniform("texel", "vec2").multiply(radius);
  let sum = center.swizzle("xyz").multiply(4);
  for (const dir of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [0.7071, 0.7071],
    [-0.7071, 0.7071],
    [0.7071, -0.7071],
    [-0.7071, -0.7071],
  ]) {
    sum = sum.add(
      b.sampler("source", uv.add(step.multiply(dir))).swizzle("xyz"),
    );
  }
  b.output.color = b.vec4(sum.divide(12), center.swizzle("w"));
  return b.graph();
}

/** Builds a single-pass, eight-tap lens blur. The source projection and size are read at draw time. */
export function createDepthOfFieldPass(
  options: DepthOfFieldOptions,
): EffectRenderPass {
  const {
    source,
    camera,
    target = null,
    focusDistance,
    aperture = 4,
    maxRadius = 8,
  } = options;
  if (!source.depthTexture || source === target)
    throw new RangeError(
      "Depth of field requires a sampleable depth attachment and a distinct destination.",
    );
  if (
    !Number.isFinite(focusDistance) ||
    focusDistance <= 0 ||
    ![aperture, maxRadius].every((v) => Number.isFinite(v) && v >= 0)
  )
    throw new RangeError(
      "Depth of field needs a positive finite focus distance and finite nonnegative blur radii.",
    );
  const matrix = [0, 0, 0, 0],
    texel = [0, 0];
  const projection = new Matrix4();
  return {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      sourceDepth: true,
      graph: (kernel ??= depthKernel()),
      uniforms: {
        lens: [focusDistance, aperture, maxRadius],
        get projection() {
          const e = copyCameraProjection(
            camera,
            projection,
            source.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
          ).elements;
          matrix[0] = e[10];
          matrix[1] = e[14];
          matrix[2] = e[11];
          matrix[3] = e[15];
          return matrix;
        },
        get texel() {
          texel[0] = 1 / source.width;
          texel[1] = 1 / source.height;
          return texel;
        },
      },
    },
  };
}
