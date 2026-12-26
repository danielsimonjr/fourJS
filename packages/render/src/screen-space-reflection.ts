import {
  MAX_SHADER_GRAPH_NODES,
  ShaderGraphBuilder,
  type ShaderExpression,
  type ShaderGraph,
} from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

/**
 * Which reflection march to unroll.
 *
 * - `"view-space"` — original fourJS fractional view-space samples (the
 *   browser SSR probe and packed 1×1 mask normals). This is the default so
 *   existing callers keep the kernel they already render.
 * - `"r187"` — three.js r187 `SSRShader`: project the reflected segment to
 *   screen space and march one pixel per step with a
 *   `max(3 × pixel view-space width, thickness)` hit band. Size of `normals`
 *   is not consulted; pass this explicitly for the parity comparison.
 */
export type ScreenSpaceReflectionKernel = "r187" | "view-space";

/** Scene-space ray controls and inputs for reflection of visible geometry. */
export interface ScreenSpaceReflectionOptions {
  readonly source: RenderTarget;
  readonly camera: Camera;
  readonly target?: RenderTarget | null;
  /** Optional screen-aligned linear texture encoding view normal XYZ as RGB * 2 - 1 and reflectivity in alpha. */
  readonly normals?: RenderTargetTexture | Texture;
  /**
   * March kernel. Defaults to `"view-space"` (legacy fourJS path). Set
   * `"r187"` for the screen-space `SSRShader` march; do not infer it from
   * normal-map dimensions.
   */
  readonly kernel?: ScreenSpaceReflectionKernel;
  /** Positive traversal distance in view-space units. Defaults to four. */
  readonly maxDistance?: number;
  /** Maximum separation behind the nearest visible surface in view-space units. Defaults to 0.12. */
  readonly thickness?: number;
  /** Maximum fraction of reflected color, between zero and one. Defaults to one half. */
  readonly opacity?: number;
  /** Fade distant hits to zero at maxDistance. Enabled by default. */
  readonly distanceFalloff?: boolean;
  /**
   * Upper bound on one-pixel march steps, like r187's `MAX_STEP`. Defaults to the source diagonal,
   * `Math.ceil(Math.sqrt(width * width + height * height))`, tracking resizes. The unrolled march
   * covers at most `screenSpaceReflectionSteps()` samples whatever this allows.
   * Used only when {@link ScreenSpaceReflectionOptions.kernel} is `"r187"`.
   */
  readonly maxStep?: number;
}

let r187Mapped: ReturnType<typeof reflectionKernel> | undefined;
let r187Derived: ReturnType<typeof reflectionKernel> | undefined;

/** One-pixel samples the unrolled march aims for, matching r187's diagonal of a 32 by 32 target. */
const TARGET_STEPS = 46;

/** View-space fractional steps for SSR without a normal map (pre-r187 parity path). */
const LEGACY_VIEW_STEPS = 16;

/**
 * Original fourJS view-space march. Selected by `kernel: "view-space"`
 * (the default), including when a packed mask-sized normal map is bound.
 */
function legacyReflectionKernel(withNormals: boolean): ShaderGraph {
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
  const map = withNormals ? b.sampler("normals", uv) : null;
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
  for (let i = 1; i <= LEGACY_VIEW_STEPS; i++) {
    const fraction = b.constant(i / LEGACY_VIEW_STEPS);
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

function buildKernel(mapped: boolean, steps: number): ShaderGraphBuilder {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.attribute("uv");
  const settings = b.uniform("settings", "vec4"),
    projection = b.uniform("projection", "mat4"),
    inverse = b.uniform("inverse", "mat4"),
    ortho = b.uniform("orthographic", "float"),
    clear = b.uniform("clearDepth", "float"),
    size = b.uniform("sourceSize", "vec2"),
    marchLimit = b.uniform("maxStep", "float"),
    nearPlane = b.uniform("near", "float");
  const one = b.constant(1),
    zero = b.constant(0),
    two = b.constant(2),
    half = b.constant(0.5),
    epsilon = b.constant(1e-6);
  const maxDistance = settings.swizzle("x"),
    thickness = settings.swizzle("y"),
    falloff = settings.swizzle("w");
  const depth = (coord: ShaderExpression) =>
    b.sampler("sourceDepth", coord).swizzle("x");
  const ndc = (coord: ShaderExpression) => coord.multiply(two).subtract(one);
  const reconstruct = (coord: ShaderExpression, d: ShaderExpression) => {
    const h = inverse.multiply(b.vec4(ndc(coord), d, one));
    return h.swizzle("xyz").divide(h.swizzle("w").max(epsilon));
  };
  const center = depth(uv),
    origin = reconstruct(uv, center);
  const map = mapped ? b.sampler("normals", uv) : null;
  const n = map ? ndc(map.swizzle("xyz")) : origin.dFdx().cross(origin.dFdy());
  const normal = n.divide(n.length().max(epsilon));
  const incident = origin.normalize().mix([0, 0, -1], ortho);
  const direction = incident.reflect(normal);
  const facing = incident.negate().dot(normal);

  // r187 SSRShader: the reflected segment is projected to screen space and
  // marched one pixel per step; a perspective ray that would cross the near
  // plane is cut at it first.
  const rayLength = maxDistance.divide(facing.max(epsilon));
  const farEnd = origin.add(direction.multiply(rayLength));
  const nearZ = nearPlane.negate();
  const crossesNear = farEnd
    .swizzle("z")
    .compare(">", nearZ)
    .multiply(one.subtract(ortho));
  const toNear = nearZ
    .subtract(origin.swizzle("z"))
    .divide(direction.swizzle("z"));
  const end = crossesNear.choose(
    origin.add(direction.multiply(toNear)),
    farEnd,
  );
  const endClip = projection.multiply(b.vec4(end, one));
  const endScreen = endClip
    .swizzle("xy")
    .divide(endClip.swizzle("w"))
    .multiply(half)
    .add(half)
    .multiply(size);
  const start = uv.multiply(size);
  const delta = endScreen.subtract(start);
  const total = delta.abs().swizzle("x").max(delta.abs().swizzle("y"));
  const span = delta.divide(total);
  const sStep = one.divide(total);
  const limit = total.min(marchLimit);
  const line = end.subtract(origin).normalize();

  // The perspective-correct ray depth is 1 / (1/z0 + s (1/z1 - 1/z0)); an
  // orthographic ray interpolates z linearly. Both are a + s k up to a reciprocal.
  const originZ = origin.swizzle("z"),
    endZ = end.swizzle("z"),
    recipOrigin = one.divide(originZ);
  const rayBase = ortho.choose(originZ, recipOrigin);
  const rayRate = ortho.choose(
    endZ.subtract(originZ),
    one.divide(endZ).subtract(recipOrigin),
  );
  // The view-space x extent of one screen pixel at the sample's own depth,
  // tripled, is r187's minimum band thickness (the +x neighbour step).
  const pixelWidth = inverse
    .multiply(b.vec4(two.divide(size.swizzle("x")), zero, zero, zero))
    .swizzle("x")
    .multiply(3);

  const occupied = (d: ShaderExpression) => d.compare("!=", clear);
  let active = occupied(center)
    .multiply(epsilon.step(n.length()))
    .multiply(facing.compare(">", epsilon));
  let s = sStep,
    hitUv = uv.multiply(zero).subtract(one);
  for (let i = 1; i <= steps; i++) {
    const index = b.constant(i);
    const xy = start.add(span.multiply(index));
    const coord = xy.divide(size);
    const d = depth(coord);
    const solid = occupied(d);
    const h = inverse.multiply(b.vec4(ndc(coord), d, one));
    const sample = h.swizzle("xyz").divide(h.swizzle("w"));
    const band = thickness.max(pixelWidth.divide(h.swizzle("w")));

    active = active
      .multiply(index.compare("<", limit))
      .multiply(coord.clamp(zero, one).distance(coord).compare("==", zero));
    const rayDepth = rayBase.add(s.multiply(rayRate));
    const rayZ = ortho.choose(rayDepth, one.divide(rayDepth));
    const behind = rayZ.compare("<=", sample.swizzle("z"));
    const offset = sample.subtract(origin);
    const inBand = offset.cross(line).length().compare("<=", band);
    // A sample facing away from the ray is treated as opaque, and so is
    // one beyond maxDistance from the origin's tangent plane.
    const back = map
      ? direction
          .dot(ndc(b.sampler("normals", coord).swizzle("xyz")))
          .compare(">=", zero)
      : zero;
    const tooFar = normal.dot(offset).compare(">", maxDistance);

    const candidate = active.multiply(solid).multiply(behind).multiply(inBand);
    const hit = candidate.subtract(candidate.multiply(back.max(tooFar)));
    hitUv = hit.choose(coord, hitUv);
    active = active.subtract(candidate);
    s = s.add(sStep.multiply(solid));
  }

  const found = hitUv.swizzle("x").compare(">=", zero);
  const hitPoint = reconstruct(hitUv, depth(hitUv));
  const ratio = one
    .subtract(normal.dot(hitPoint.subtract(origin)).divide(maxDistance))
    .saturate();
  const weight = found.multiply(
    one.add(falloff.multiply(ratio.square().subtract(one))),
  );
  const strength = weight
    .multiply(settings.swizzle("z"))
    .multiply(map ? map.swizzle("w") : one);
  const source = b.sampler("source");
  b.output.color = b.vec4(
    source
      .swizzle("xyz")
      .mix(b.sampler("source", hitUv).swizzle("xyz"), strength),
    source.swizzle("w"),
  );
  return b;
}

/**
 * The march is unrolled sample by sample, so a graph holds at most as many
 * samples as fit in `MAX_SHADER_GRAPH_NODES`. Build one and two samples to
 * measure the fixed and per-sample cost, then unroll as many as fit.
 */
function reflectionKernel(mapped: boolean): {
  graph: ShaderGraph;
  steps: number;
} {
  const one = buildKernel(mapped, 1).nodeCount;
  const perStep = buildKernel(mapped, 2).nodeCount - one;
  const fixed = one - perStep;
  const steps = Math.max(
    1,
    Math.min(
      TARGET_STEPS,
      Math.floor((MAX_SHADER_GRAPH_NODES - fixed) / perStep),
    ),
  );
  return { graph: buildKernel(mapped, steps).graph(), steps };
}

type KernelKind = "legacy" | "legacy-mapped" | "r187";

function resolveKernelKind(
  kernel: ScreenSpaceReflectionKernel | undefined,
  normals: ScreenSpaceReflectionOptions["normals"],
): KernelKind {
  if (kernel === "r187") return "r187";
  if (kernel !== undefined && kernel !== "view-space")
    throw new RangeError(
      'Screen-space reflection kernel must be "r187" or "view-space".',
    );
  return normals ? "legacy-mapped" : "legacy";
}

function kernelFor(
  kind: KernelKind,
  mapped = true,
): { graph: ShaderGraph; steps: number } {
  if (kind !== "r187")
    return {
      graph: legacyReflectionKernel(kind === "legacy-mapped"),
      steps: LEGACY_VIEW_STEPS,
    };
  return mapped
    ? (r187Mapped ??= reflectionKernel(true))
    : (r187Derived ??= reflectionKernel(false));
}

/** Samples the reflection march covers: the unrolled graph is bounded by the shader node budget. */
export function screenSpaceReflectionSteps(mapped = false): number {
  return mapped ? kernelFor("r187").steps : LEGACY_VIEW_STEPS;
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
    maxStep,
    kernel = "view-space",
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
    opacity > 1 ||
    (maxStep !== undefined && !(Number.isFinite(maxStep) && maxStep >= 1))
  )
    throw new RangeError(
      "Invalid screen-space reflection distance, thickness, opacity or step limit.",
    );
  const kind = resolveKernelKind(kernel, normals);
  const { graph } = kernelFor(kind, !!normals);
  const matrix = new Matrix4();
  const current = () =>
    copyCameraProjection(
      camera,
      matrix,
      source.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
    );
  const uniforms: Record<string, number | number[]> = {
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
  };
  if (kind === "r187") {
    Object.defineProperties(uniforms, {
      maxStep: {
        enumerable: true,
        get: () =>
          maxStep ??
          Math.ceil(Math.sqrt(source.width ** 2 + source.height ** 2)),
      },
      near: { enumerable: true, get: () => camera.near },
    });
  }
  return {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph,
      sourceDepth: true,
      ...(normals ? { textures: { normals } } : {}),
      uniforms,
    },
  };
}
