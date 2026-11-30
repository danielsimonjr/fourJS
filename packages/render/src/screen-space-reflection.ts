import {
  ShaderGraphBuilder,
  type ShaderExpression,
  type ShaderGraph,
} from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

/** Scene-space ray controls and inputs for reflection of visible geometry. */
export interface ScreenSpaceReflectionOptions {
  readonly source: RenderTarget;
  readonly camera: Camera;
  readonly target?: RenderTarget | null;
  /** Optional screen-aligned linear texture encoding view normal XYZ as RGB * 2 - 1 and reflectivity in alpha. */
  readonly normals?: RenderTargetTexture | Texture;
  /** Positive traversal distance in view-space units. Defaults to four. */
  readonly maxDistance?: number;
  /** Maximum separation behind the nearest visible surface in view-space units. Defaults to 0.12. */
  readonly thickness?: number;
  /** Maximum fraction of reflected color, between zero and one. Defaults to one half. */
  readonly opacity?: number;
  /** Fade distant hits to zero at maxDistance. Enabled by default. */
  readonly distanceFalloff?: boolean;
}

const kernels = new Map<boolean, ShaderGraph>();

function reflectionKernel(mapped: boolean): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.attribute("uv");
  const settings = b.uniform("settings", "vec4"),
    projection = b.uniform("projection", "mat4"),
    inverse = b.uniform("inverse", "mat4");
  const one = b.constant(1),
    zero = b.constant(0),
    two = b.constant(2),
    epsilon = b.constant(1e-6);
  const signedUv = (coord: ShaderExpression) =>
    coord.multiply(two).subtract(one);
  const depth = (coord: ShaderExpression) =>
    b.sampler("sourceDepth", coord).swizzle("x");
  const reconstruct = (coord: ShaderExpression, d: ShaderExpression) => {
    const h = inverse.multiply(b.vec4(signedUv(coord), d, one));
    return h.swizzle("xyz").divide(h.swizzle("w").max(epsilon));
  };
  const center = depth(uv),
    origin = reconstruct(uv, center);
  const map = mapped ? b.sampler("normals", uv) : null;
  const n = map
    ? signedUv(map.swizzle("xyz"))
    : origin.dFdx().cross(origin.dFdy());
  const normal = n.divide(n.length().max(epsilon));
  const incident = origin
    .normalize()
    .mix([0, 0, -1], b.uniform("orthographic", "float"));
  const direction = incident.reflect(normal);
  const clear = b.uniform("clearDepth", "float");
  const occupied = (d: ShaderExpression) =>
    epsilon.step(d.subtract(clear).abs());
  const source = b.sampler("source");
  const size = b.uniform("sourceSize", "vec2");
  const sourcePixel = uv.multiply(size).floor();
  const maxDistance = settings.swizzle("x"),
    thickness = settings.swizzle("y"),
    falloff = settings.swizzle("w");
  const half = b.constant(0.5);
  let remaining = occupied(center).multiply(epsilon.step(n.length()));
  let hitUv = uv,
    weight = zero;
  // The first visible surface behind the reflected ray wins. Refuse depth discontinuities beyond the
  // thickness band and coordinates outside the viewport instead of reflecting a clamped border pixel.
  const steps = 16;
  for (let i = 1; i <= steps; i++) {
    const fraction = b.constant(i / steps);
    const point = origin.add(
      direction.multiply(maxDistance.multiply(fraction)),
    );
    const clip = projection.multiply(b.vec4(point, one)),
      w = clip.swizzle("w");
    const xy = clip.swizzle("xy").divide(w.max(epsilon)),
      coord = xy.multiply(half).add(half);
    const d = depth(coord),
      sample = reconstruct(coord, d);
    const gap = sample.swizzle("z").subtract(point.swizzle("z"));
    const bounds = xy.abs(),
      inside = bounds.swizzle("x").max(bounds.swizzle("y")).step(one);
    const hit = remaining
      .multiply(inside)
      .multiply(epsilon.step(w))
      .multiply(occupied(d))
      .multiply(half.step(coord.multiply(size).floor().distance(sourcePixel)))
      .multiply(epsilon.step(gap))
      .multiply(gap.step(thickness));
    hitUv = hitUv.mix(coord, hit);
    weight = weight.add(hit.multiply(one.subtract(fraction.multiply(falloff))));
    remaining = remaining.subtract(hit);
  }
  const strength = weight
    .multiply(settings.swizzle("z"))
    .multiply(map ? map.swizzle("w") : one);
  b.output.color = b.vec4(
    source
      .swizzle("xyz")
      .mix(b.sampler("source", hitUv).swizzle("xyz"), strength),
    source.swizzle("w"),
  );
  return b.graph();
}

/** Traces a reflected view-space ray against the scene depth and composites the first hit over scene color. */
export function createScreenSpaceReflectionPass(
  options: ScreenSpaceReflectionOptions,
): EffectRenderPass {
  const {
    source,
    camera,
    target = null,
    normals,
    maxDistance = 4,
    thickness = 0.12,
    opacity = 0.5,
    distanceFalloff = true,
  } = options;
  if (
    !source.depthTexture ||
    target === source ||
    (target &&
      normals &&
      "renderTarget" in normals &&
      normals.renderTarget === target)
  )
    throw new RangeError(
      "Screen-space reflections need sampleable depth and a distinct destination.",
    );
  if (
    ![maxDistance, thickness, opacity].every(Number.isFinite) ||
    maxDistance <= 0 ||
    thickness <= 0 ||
    opacity < 0 ||
    opacity > 1
  )
    throw new RangeError(
      "Invalid screen-space reflection distance, thickness or opacity.",
    );
  const mapped = !!normals;
  let graph = kernels.get(mapped);
  if (!graph) {
    graph = reflectionKernel(mapped);
    kernels.set(mapped, graph);
  }
  const matrix = new Matrix4();
  const current = () =>
    copyCameraProjection(
      camera,
      matrix,
      source.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
    );
  return {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph,
      sourceDepth: true,
      ...(normals ? { textures: { normals } } : {}),
      uniforms: {
        settings: [maxDistance, thickness, opacity, Number(distanceFalloff)],
        get sourceSize() {
          return [source.width, source.height];
        },
        get projection() {
          return Array.from(current().elements);
        },
        get inverse() {
          return Array.from(current().invert().elements);
        },
        get clearDepth() {
          return source.reversedDepthBuffer ? 0 : 1;
        },
        get orthographic() {
          return Number(camera.projectionMatrix.elements[15] === 1);
        },
      },
    },
  };
}
