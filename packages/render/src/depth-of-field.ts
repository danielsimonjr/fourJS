import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { Camera } from "@fourjs/scene";
import { projectionUniform } from "./depth-projection.js";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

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
  const texel = [0, 0];
  const projection = projectionUniform(camera, source);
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
          return projection();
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

/** Source image, camera and lens controls for an opaque 41-sample Bokeh pass. The blur limit is in horizontal UV units. */
export interface BokehOptions extends Omit<
  DepthOfFieldOptions,
  "maxRadius" | "aperture"
> {
  readonly aperture?: number;
  readonly maxBlur?: number;
  readonly aspect?: number;
  /**
   * Optional red-channel window-depth texture sampled in place of the
   * source's own depth attachment. The #1409e scene-input harness stores
   * window depth in the red channel of a half-float copy, and the r187
   * `BokehShader` comparison reads that copy — sampling the attachment here
   * would defocus from a depth one half-float step away from the reference's
   * and shift the 41 taps a fraction of a texel across colour edges. The
   * texture must hold window depth in the source's own depth convention.
   */
  readonly depthTexture?: RenderTargetTexture | Texture;
}

let bokeh: ShaderGraph | undefined;
function bokehGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.uv(),
    z = b.sampler("sourceDepth").swizzle("x");
  const p = b.uniform("projection", "vec4"),
    lens = b.uniform("lens", "vec3");
  const viewZ = p
    .swizzle("y")
    .subtract(z.multiply(p.swizzle("w")))
    .divide(z.multiply(p.swizzle("z")).subtract(p.swizzle("x")));
  const bound = lens.swizzle("z");
  const radius = viewZ
    .add(lens.swizzle("x"))
    .multiply(lens.swizzle("y"))
    .clamp(bound.multiply(-1), bound);
  const step = b.vec2(1, b.uniform("aspect", "float")).multiply(radius);
  const diagonal = [
    [0, 0.4],
    [0.29, 0.29],
    [0.4, 0],
    [0.29, -0.29],
    [0, -0.4],
    [-0.29, -0.29],
    [-0.4, 0],
    [-0.29, 0.29],
  ];
  const between = [
    [0.15, 0.37],
    [0.37, 0.15],
    [0.37, -0.15],
    [0.15, -0.37],
    [-0.15, -0.37],
    [-0.37, -0.15],
    [-0.37, 0.15],
    [-0.15, 0.37],
  ];
  let color = b.sampler("source").swizzle("xyz");
  for (const [scale, ring] of [
    [1, [...diagonal, ...between]],
    [0.9, between],
    [0.7, diagonal],
    [0.4, diagonal],
  ] as const) {
    for (const [x, y] of ring)
      color = color.add(
        b
          .sampler(
            "source",
            uv.add(b.vec2(x * scale, y * scale).multiply(step)),
          )
          .swizzle("xyz"),
      );
  }
  b.output.color = b.vec4(color.divide(41), 1);
  return b.graph();
}
/** Builds the r187 four-ring disk sampler. View-space focus is in world units. */
export function createBokehPass({
  source,
  camera,
  target = null,
  focusDistance,
  aperture = 0.025,
  maxBlur = 0.01,
  aspect,
  depthTexture,
}: BokehOptions): EffectRenderPass {
  if ((!source.depthTexture && !depthTexture) || source === target)
    throw new RangeError(
      "Bokeh requires sampleable depth and a distinct destination.",
    );
  if (
    ![focusDistance, aperture, maxBlur].every(
      (v) => Number.isFinite(v) && v >= 0,
    ) ||
    (aspect !== undefined && (!Number.isFinite(aspect) || aspect <= 0))
  )
    throw new RangeError(
      "Bokeh requires finite nonnegative lens parameters and a positive aspect.",
    );
  const projection = projectionUniform(camera, source);
  return {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      ...(depthTexture
        ? { textures: { sourceDepth: depthTexture } }
        : { sourceDepth: true }),
      graph: (bokeh ??= bokehGraph()),
      uniforms: {
        lens: [focusDistance, aperture, maxBlur],
        get projection() {
          return projection();
        },
        get aspect() {
          return aspect ?? source.width / source.height;
        },
      },
    },
  };
}
