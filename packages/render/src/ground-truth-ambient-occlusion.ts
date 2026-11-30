import {
  ShaderGraphBuilder,
  type ShaderExpression,
  type ShaderGraph,
} from "@fourjs/materials";
import { Matrix4, type Box3 } from "@fourjs/math";
import {
  copyCameraProjection,
  resolveWorldTransform,
  type Camera,
} from "@fourjs/scene";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

/** View-space horizon search and depth/normal-aware denoising of camera-visible ambient light. */
export interface GroundTruthAmbientOcclusionOptions {
  readonly source: RenderTarget;
  readonly camera: Camera;
  /** Two color targets matching the source size. Linear rgba16float preserves intermediate precision. */
  readonly scratch: readonly [RenderTarget, RenderTarget];
  readonly target?: RenderTarget | null;
  /** Optional linear RGB view normals encoded in [0,1]. Otherwise normals are reconstructed from depth. */
  readonly normals?: Texture | RenderTargetTexture;
  readonly output?:
    "composite" | "raw" | "denoised" | "normal" | "depth" | "diffuse";
  readonly radius?: number;
  /** Interpret radius in units of 100 horizontal pixels, matching GTAOPass screenSpaceRadius. */
  readonly screenSpaceRadius?: boolean;
  readonly thickness?: number;
  /** Fade occlusion to white within one sampling radius outside these world-space bounds. */
  readonly clipBox?: Box3;
  readonly distanceExponent?: number;
  readonly distanceFalloff?: number;
  readonly scale?: number;
  readonly intensity?: number;
  /** Number of horizon samples, from one to 32. Each search covers both directions in its slice. */
  readonly samples?: number;
  /** Denoising radius in pixels; zero disables it. */
  readonly denoiseRadius?: number;
  /** Number of edge-aware spiral samples, from one to sixteen. */
  readonly denoiseSamples?: number;
  /** Optional repeating red-channel rotation tile for the Poisson kernel. */
  readonly denoiseNoise?: Texture;
  /** Spiral turns in the Poisson kernel. Defaults to two. */
  readonly denoiseRings?: number;
  /** Exponent for spacing Poisson samples across the radius. */
  readonly denoiseRadiusExponent?: number;
  readonly depthPhi?: number;
  readonly normalPhi?: number;
  readonly lumaPhi?: number;
}

function sampling(b: ShaderGraphBuilder) {
  const uv = b.attribute("uv"),
    inverse = b.uniform("inverse", "mat4"),
    one = b.constant(1),
    small = b.constant(1e-7),
    two = b.constant(2),
    tiny = b.constant(1e-9),
    clear = b.uniform("clear", "float");
  const depth = (p: ShaderExpression) =>
    b.sampler("sourceDepth", p).swizzle("x");
  const position = (p: ShaderExpression, d: ShaderExpression) => {
    const h = inverse.multiply(b.vec4(p.multiply(two).subtract(one), d, one));
    return h.swizzle("xyz").divide(h.swizzle("w").max(small));
  };
  const center = depth(uv),
    origin = position(uv, center);
  const occupied = (d: ShaderExpression) => tiny.step(d.subtract(clear).abs());
  return { uv, one, small, depth, position, origin, center, occupied };
}

const cache = new Map<string, ShaderGraph>();
function cached(key: string, create: () => ShaderGraph): ShaderGraph {
  let graph = cache.get(key);
  if (!graph) {
    graph = create();
    cache.set(key, graph);
  }
  return graph;
}

// The 5 × 5 r187 magic-square rotation expressed as the two base-five digits of its index.
function noiseAngle(pixel: ShaderExpression) {
  const x = pixel.swizzle("x"),
    y = pixel.swizzle("y");
  const modulo = (v: ShaderExpression) => v.divide(5).fract().multiply(5);
  return modulo(x.add(y).negate().add(1))
    .multiply(5)
    .add(modulo(x.add(y.multiply(2)).negate().add(3)))
    .add(1)
    .multiply((2 * Math.PI) / 25);
}
function sliceGraph(mapped: boolean, steps: number, clipped: boolean) {
  const b = new ShaderGraphBuilder("screen"),
    { uv, one, small, depth, position, origin, center, occupied } = sampling(b);
  const proj = b.uniform("projection", "mat4"),
    range = b.uniform("range", "vec4"),
    slice = b.uniform("slice", "vec4"),
    size = b.uniform("size", "vec2");
  const rawNormal = mapped
    ? b.sampler("normals", uv).swizzle("xyz").multiply(2).subtract(one)
    : origin.dFdx().cross(origin.dFdy());
  const unit = (v: ShaderExpression) => v.divide(v.length().max(small));
  const normal = unit(rawNormal);
  const view = unit(origin.negate()).mix(
    [0, 0, 1],
    b.uniform("orthographic", "float"),
  );
  const noise = noiseAngle(uv.multiply(size).floor());
  // The reference stores the rotation in an unsigned-byte noise texture.
  const noiseVector = unit(
    b
      .vec2(noise.cos(), noise.sin())
      .multiply(127.5)
      .add(127.5)
      .floor()
      .divide(127.5)
      .subtract(one),
  );
  const cs = slice.swizzle("x"),
    sn = slice.swizzle("y"),
    x = noiseVector.swizzle("x"),
    y = noiseVector.swizzle("y");
  const direction = b.vec3(
    x.multiply(cs).subtract(y.multiply(sn)),
    x.multiply(sn).add(y.multiply(cs)),
    0,
  );
  const bitangent = unit(direction.cross(view)),
    tangent = bitangent.cross(view);
  const projectedNormal = unit(
    normal.subtract(bitangent.multiply(normal.dot(bitangent))),
  );
  let a = view.dot(projectedNormal.cross(bitangent)),
    c = a.negate();
  const radius = range
    .swizzle("x")
    .multiply(
      one.mix(
        position(
          uv.add(b.vec2(b.constant(100).divide(size.swizzle("x")), 0)),
          center,
        ).distance(origin),
        b.uniform("pixelRadius", "float"),
      ),
    );
  const exponent = range.swizzle("z"),
    thickness = range.swizzle("y"),
    falloff = range.swizzle("w"),
    half = b.constant(0.5),
    zero = b.constant(0);
  for (let j = 0; j < steps; j++) {
    const offset = direction.multiply(
      radius.multiply(b.constant((j + 1) / steps).pow(exponent)),
    );
    const attenuation = one.mix(2 / (j + 2), falloff);
    const update = (h: ShaderExpression, p: ShaderExpression) => {
      const clip = proj.multiply(b.vec4(p, one)),
        q = clip
          .swizzle("xy")
          .divide(clip.swizzle("w").max(small))
          .multiply(half)
          .add(half);
      const d = depth(q),
        delta = position(q, d).subtract(origin);
      const valid = occupied(d).multiply(
        delta.swizzle("z").abs().step(thickness),
      );
      return h.add(
        view
          .dot(unit(delta))
          .subtract(h)
          .max(zero)
          .multiply(attenuation)
          .multiply(valid),
      );
    };
    a = update(a, origin.add(offset));
    c = update(c, origin.subtract(offset));
  }
  a = a.clamp(-1, 1);
  c = c.clamp(-1, 1);
  const squaredA = a.multiply(a),
    squaredC = c.multiply(c);
  const sa = one.subtract(squaredA).max(0).pow(0.5),
    sc = one.subtract(squaredC).max(0).pow(0.5);
  const integralX = sc
    .atan2(c)
    .subtract(sa.atan2(a))
    .add(sa.multiply(a))
    .subtract(sc.multiply(c))
    .multiply(0.5);
  const integralY = one.subtract(squaredA.add(squaredC).multiply(0.5));
  let visibility = projectedNormal
    .dot(tangent)
    .multiply(integralX)
    .add(projectedNormal.dot(view).multiply(integralY));
  if (clipped) {
    const world = b
      .uniform("viewToWorld", "mat4")
      .multiply(b.vec4(origin, one))
      .swizzle("xyz");
    const distance = b
      .uniform("boxMin", "vec3")
      .subtract(world)
      .max(world.subtract(b.uniform("boxMax", "vec3")))
      .max(0)
      .length();
    visibility = visibility.mix(one, distance.smoothstep(0, radius));
  }
  const previous = b.sampler("previous", uv).swizzle("x");
  const average = previous
    .multiply(slice.swizzle("z"))
    .add(visibility)
    .divide(slice.swizzle("w"));
  b.output.color = b.vec4(
    one.mix(average, occupied(center)),
    normal.multiply(0.5).add(0.5),
  );
  return b.graph();
}

type Output = NonNullable<GroundTruthAmbientOcclusionOptions["output"]>;
function diagnosticGraph(output: "depth" | "normal", mapped: boolean) {
  const b = new ShaderGraphBuilder("screen"),
    { uv, origin, one, small } = sampling(b);
  if (output === "depth") {
    const clip = b.uniform("nearRange", "vec2");
    const v = one
      .subtract(
        origin
          .swizzle("z")
          .negate()
          .subtract(clip.swizzle("x"))
          .multiply(clip.swizzle("y")),
      )
      .saturate();
    b.output.color = b.vec4(v, v, v, one);
  } else if (mapped)
    b.output.color = b.vec4(b.sampler("normals", uv).swizzle("xyz"), one);
  else {
    const n = origin.dFdx().cross(origin.dFdy());
    b.output.color = b.vec4(
      n.divide(n.length().max(small)).multiply(0.5).add(0.5),
      one,
    );
  }
  return b.graph();
}

function outputGraph(
  output: Output,
  filter: boolean,
  noiseMap: boolean,
  rings: number,
  radiusExponent: number,
  count: number,
) {
  const b = new ShaderGraphBuilder("screen"),
    { uv, one, small, depth, position, origin, center, occupied } = sampling(b);
  const source = b.sampler("source"),
    packed = b.sampler("ao", uv);
  const twice = b.constant(2);
  const surfaceNormal = (v: ShaderExpression) =>
    v.swizzle("yzw").multiply(twice).subtract(one);
  const normal = surfaceNormal(packed);
  const settings = b.uniform("finish", "vec4");
  let visibility = packed.swizzle("x").saturate().pow(settings.swizzle("x"));
  if (filter) {
    const texel = b.uniform("texel", "vec2"),
      phi = b.uniform("phi", "vec3");
    let sum = visibility,
      weight = one;
    const angle = noiseMap
        ? b
            .sampler(
              "noise",
              uv
                .divide(texel)
                .multiply(b.uniform("noiseTexel", "vec2"))
                .fract(),
            )
            .swizzle("x")
            .multiply(2 * Math.PI)
        : noiseAngle(uv.divide(texel).floor()),
      cs = angle.cos(),
      sn = angle.sin();
    const scale = settings.swizzle("x"),
      radiusScale = settings.swizzle("z").subtract(one),
      lumaPhi = phi.swizzle("x"),
      depthPhi = phi.swizzle("y"),
      normalPhi = phi.swizzle("z"),
      texelX = texel.swizzle("x"),
      texelY = texel.swizzle("y");
    for (let i = 0; i < count; i++) {
      const rotation = (2 * Math.PI * rings * i) / count,
        x = texelX.multiply(Math.cos(rotation)),
        y = texelY.multiply(Math.sin(rotation));
      const q = uv.add(
        b
          .vec2(sn.multiply(x.add(y)), cs.multiply(y.subtract(x)))
          .multiply(
            one.add(
              radiusScale.multiply(
                (i / Math.max(1, count - 1)) ** radiusExponent,
              ),
            ),
          ),
      );
      const v = b.sampler("ao", q),
        ao = v.swizzle("x").saturate().pow(scale),
        d = depth(q),
        pos = position(q, d);
      const w = normal
        .dot(surfaceNormal(v))
        .saturate()
        .pow(normalPhi)
        .multiply(
          one
            .subtract(ao.subtract(visibility).abs().divide(lumaPhi))
            .saturate(),
        )
        .multiply(
          one
            .subtract(origin.subtract(pos).dot(normal).abs().divide(depthPhi))
            .saturate(),
        )
        .multiply(occupied(d));
      sum = sum.add(w.multiply(ao));
      weight = weight.add(w);
    }
    visibility = sum.divide(weight.max(small));
  }
  visibility = one.mix(visibility, occupied(center));
  if (output === "composite")
    b.output.color = b.vec4(
      source
        .swizzle("xyz")
        .multiply(one.mix(visibility, settings.swizzle("y"))),
      source.swizzle("w"),
    );
  else b.output.color = b.vec4(visibility, visibility, visibility, one);
  return b.graph();
}

/** Builds ordered horizon integration and optional cross-bilateral Poisson resolve passes. */
export function createGroundTruthAmbientOcclusionPasses(
  options: GroundTruthAmbientOcclusionOptions,
): readonly EffectRenderPass[] {
  const {
    source,
    camera,
    scratch,
    target = null,
    normals,
    output = "composite",
    radius = 0.25,
    thickness = 1,
    distanceExponent = 1,
    distanceFalloff = 1,
    scale = 1,
    intensity = 1,
    samples = 16,
    screenSpaceRadius = false,
    clipBox,
    denoiseRadius = 8,
    denoiseNoise,
    denoiseSamples = 16,
    denoiseRings = 2,
    denoiseRadiusExponent = 1,
    lumaPhi = 10,
    depthPhi = 2,
    normalPhi = 3,
  } = options;
  if (
    !source.depthTexture ||
    new Set([source, ...scratch, target]).size !== 4 ||
    scratch.some(
      (t) => t.width !== source.width || t.height !== source.height,
    ) ||
    (normals &&
      "renderTarget" in normals &&
      (scratch.includes(normals.renderTarget) ||
        normals.renderTarget === target))
  )
    throw new RangeError(
      "GTAO requires sampleable depth, equal-size distinct scratch targets and a separate output.",
    );
  if (
    ![
      radius,
      thickness,
      distanceExponent,
      distanceFalloff,
      scale,
      intensity,
      samples,
      denoiseRadius,
      denoiseRings,
      denoiseRadiusExponent,
      lumaPhi,
      depthPhi,
      normalPhi,
    ].every(Number.isFinite) ||
    radius <= 0 ||
    thickness <= 0 ||
    distanceExponent <= 0 ||
    distanceFalloff < 0 ||
    distanceFalloff > 1 ||
    scale <= 0 ||
    intensity < 0 ||
    intensity > 1 ||
    !Number.isInteger(samples) ||
    samples < 1 ||
    samples > 32 ||
    !Number.isInteger(denoiseSamples) ||
    denoiseSamples < 1 ||
    denoiseSamples > 16 ||
    denoiseRings <= 0 ||
    denoiseRadiusExponent <= 0 ||
    denoiseRadius < 0 ||
    lumaPhi <= 0 ||
    depthPhi <= 0 ||
    normalPhi < 0
  )
    throw new RangeError("Invalid GTAO horizon or denoising parameters.");
  if (output === "diffuse")
    return [
      {
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: { kind: "copy" },
      },
    ];
  const matrix = new Matrix4();
  const current = () =>
    copyCameraProjection(
      camera,
      matrix,
      source.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
    );
  const cameraUniforms = {
    get inverse() {
      return Array.from(current().invert().elements);
    },
    get clear() {
      return source.reversedDepthBuffer ? 0 : 1;
    },
  };
  if (output === "depth" || output === "normal") {
    const mapped = output === "normal" && !!normals;
    const graph = cached(`diagnostic:${output}:${mapped}`, () =>
      diagnosticGraph(output, mapped),
    );
    const uniforms: Record<string, number | readonly number[]> = mapped
      ? {}
      : Object.defineProperty({}, "inverse", {
          enumerable: true,
          get: () => cameraUniforms.inverse,
        });
    if (output === "depth")
      Object.defineProperty(uniforms, "nearRange", {
        enumerable: true,
        get: () => [camera.near, 1 / (camera.far - camera.near)],
      });
    return [
      {
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: {
          kind: "graph",
          graph,
          sourceDepth: !mapped,
          uniforms,
          ...(mapped ? { textures: { normals } } : {}),
        },
      },
    ];
  }
  const directions = samples < 30 ? 3 : 5,
    steps = Math.ceil(samples / directions);
  const graph = cached(`slice:${!!normals}:${steps}:${!!clipBox}`, () =>
    sliceGraph(!!normals, steps, !!clipBox),
  );
  const passes: EffectRenderPass[] = [];
  let previous = source;
  for (let i = 0; i < directions; i++) {
    const dest = scratch[i % 2],
      angle = (i * Math.PI) / directions;
    passes.push({
      kind: "effect",
      source: source.colorTexture,
      target: dest,
      effect: {
        kind: "graph",
        graph,
        sourceDepth: true,
        textures: {
          previous: previous.colorTexture,
          ...(normals ? { normals } : {}),
        },
        uniforms: Object.defineProperties(
          {
            get inverse() {
              return cameraUniforms.inverse;
            },
            get clear() {
              return cameraUniforms.clear;
            },
            get projection() {
              return Array.from(current().elements);
            },
            get size() {
              return [source.width, source.height];
            },
            get orthographic() {
              return Number(camera.projectionMatrix.elements[15] === 1);
            },
            slice: [Math.cos(angle), Math.sin(angle), i, i + 1],
            range: [radius, thickness, distanceExponent, distanceFalloff],
            pixelRadius: Number(screenSpaceRadius),
          },
          clipBox
            ? {
                boxMin: {
                  enumerable: true,
                  get: () => [clipBox.min.x, clipBox.min.y, clipBox.min.z],
                },
                boxMax: {
                  enumerable: true,
                  get: () => [clipBox.max.x, clipBox.max.y, clipBox.max.z],
                },
                viewToWorld: {
                  enumerable: true,
                  get: () => Array.from(resolveWorldTransform(camera).elements),
                },
              }
            : {},
        ),
      },
    });
    previous = dest;
  }
  const filter =
    denoiseRadius > 0 && (output === "denoised" || output === "composite");
  const buildOutput = () =>
    outputGraph(
      output,
      filter,
      !!denoiseNoise,
      denoiseRings,
      denoiseRadiusExponent,
      denoiseSamples,
    );
  const final =
    denoiseRings === 2 && denoiseRadiusExponent === 1
      ? cached(
          `out:${output}:${filter}:${!!denoiseNoise}:${denoiseSamples}`,
          buildOutput,
        )
      : buildOutput();
  const uniforms: Record<string, number | readonly number[]> = {};
  uniforms.finish = [scale, intensity, denoiseRadius, 0];
  Object.defineProperty(uniforms, "clear", {
    enumerable: true,
    get: () => cameraUniforms.clear,
  });
  if (filter) {
    if (denoiseNoise)
      uniforms.noiseTexel = [1 / denoiseNoise.width, 1 / denoiseNoise.height];
    uniforms.phi = [lumaPhi, depthPhi, normalPhi];
    Object.defineProperties(uniforms, {
      inverse: { enumerable: true, get: () => cameraUniforms.inverse },
      texel: {
        enumerable: true,
        get: () => [1 / source.width, 1 / source.height],
      },
    });
  }
  passes.push({
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph: final,
      sourceDepth: true,
      textures: {
        ao: previous.colorTexture,
        ...(filter && denoiseNoise ? { noise: denoiseNoise } : {}),
      },
      uniforms,
    },
  });
  return passes;
}
