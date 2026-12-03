import { interleavedGradientNoise, vogelDiskSample } from "./shader-uv.js";
import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";

/**
 * Inputs for {@link shaderPcfShadowFilter}, mirroring the r187
 * `PCFShadowFilter({ depthTexture, shadowCoord, shadow, depthLayer })` inputs.
 */
export interface ShaderPcfShadowFilterOptions {
  /** Sampler name bound to the shadow map. */
  readonly depthTexture: string;
  /** Shadow coordinate: `xy` the uv, `z` the fragment's depth. */
  readonly shadowCoord: ShaderOperand;
  /** The shadow's filter radius, in texels. */
  readonly radius: ShaderOperand;
  /** The shadow map's width in texels — r187 divides `radius` by it. */
  readonly mapSize: ShaderOperand;
  /**
   * Layer of an array shadow map; omitting it samples a plain 2D map. Array
   * samplers are surface-only, so a `depthLayer` needs a `"surface"` graph.
   */
  readonly depthLayer?: ShaderOperand;
  /** Compares `reference >= texel`, as a reversed shadow map does. */
  readonly reversedDepth?: boolean;
  /**
   * Rotation of the five-tap disk, in radians — r187's
   * `interleavedGradientNoise(screenCoordinate.xy) * 2π` when omitted. See
   * {@link shaderPcfShadowFilter} for the domain difference.
   */
  readonly rotation?: ShaderOperand;
}

/**
 * Inputs for {@link shaderPointShadowFilter}, mirroring r187's
 * `PointShadowFilter({ depthTexture, bd3D, distance, shadow })` inputs plus the
 * shadow-camera values r187 reads through uniform references.
 */
export interface ShaderPointDiskShadowFilterOptions {
  /** Sampler name bound to the shadow cube map. */
  readonly depthTexture: string;
  /** Direction from the light to the fragment — r187's `bd3D`. */
  readonly bd3D: ShaderOperand;
  /** Distance from the light to the fragment — the `length` of the shadow position. */
  readonly distance: ShaderOperand;
  /** The shadow's filter radius, in texels. */
  readonly radius: ShaderOperand;
  /** The shadow cube map's face width in texels. */
  readonly mapSize: ShaderOperand;
  /** Near plane of the shadow camera. */
  readonly near: ShaderOperand;
  /** Far plane of the shadow camera. */
  readonly far: ShaderOperand;
  /** Shadow bias; omitted means none. */
  readonly bias?: ShaderOperand;
  /** Compares `reference >= texel`, as a reversed shadow map does. */
  readonly reversedDepth?: boolean;
  /** Rotation of the five-tap disk, in radians — see {@link ShaderPcfShadowFilterOptions.rotation}. */
  readonly rotation?: ShaderOperand;
}

/**
 * r187's per-fragment disk rotation, `interleavedGradientNoise(screen.xy) · 2π`.
 *
 * The `"screen"` domain's `screenCoordinate` is r187's own coordinate, so the
 * noise value is identical. A `"surface"` graph — which the point filter needs,
 * because a cube sampler is surface-only — has no screen coordinate, so the
 * rotation uses `fragmentPixel`. On r187's **WebGL** build, `screenCoordinate`
 * measures y downward from the top while `fragmentPixel` measures y upward from
 * the bottom; the two agree exactly on a one-pixel-tall target (both report
 * `y = 0.5`). On taller WebGL targets pass `rotation` explicitly with that y
 * flip (`height − y`). Multi-row rotation parity against r187 WebGPU is not
 * reliable — r187's own WebGPU readback was observed flipping between loads.
 */
function diskRotation(b: ShaderGraphBuilder): ShaderExpression {
  const position =
    b.domain === "screen" ? b.screenCoordinate() : b.fragmentPixel();
  return interleavedGradientNoise(position).multiply(2 * Math.PI);
}

/** Applies the shadow map's depth-compare predicate to one stored texel. */
function compareStored(
  texel: ShaderExpression,
  reference: ShaderExpression,
  reversedDepth: boolean,
): ShaderExpression {
  return reversedDepth
    ? reference.compare(">=", texel)
    : texel.compare(">=", reference);
}

/** The stored depth r187's planar filter reads at `uv`, honoring an array layer. */
function planarTexel(
  b: ShaderGraphBuilder,
  depthTexture: string,
  uv: ShaderExpression,
  depthLayer: ShaderOperand | undefined,
): ShaderExpression {
  if (depthLayer === undefined)
    return b.sampler(depthTexture, uv, "2d").swizzle("x");
  return b
    .sampler(depthTexture, b.vec3(uv, b.expression(depthLayer)), "array")
    .swizzle("x");
}

/**
 * The r187 `PCFShadowFilter` planar filter: five Vogel-disk taps around
 * `shadowCoord.xy`, each a binary depth compare against `shadowCoord.z`, and
 * their mean.
 *
 * The disk is rotated per fragment by the interleaved gradient noise of the
 * screen coordinate, which spreads five taps into a smoother result than a
 * fixed kernel and removes the banding one leaves. `radius` and `mapSize` are
 * the shadow's own values — r187 reads them from the `LightShadow` through a
 * render-group uniform reference — so they are shader operands here rather
 * than constants. A `radius` of zero collapses all five taps onto the center
 * texel and the result is exactly the single `BasicShadowFilter` compare.
 *
 * A `"screen"` graph's rotation is r187's own, because `screenCoordinate` is
 * the same coordinate r187 reads. A `"surface"` graph has no screen
 * coordinate, so it rotates by `fragmentPixel`; on r187's WebGL build that
 * matches `screenCoordinate` on a one-pixel-tall target, and on taller WebGL
 * targets pass `rotation` with the WebGL y flip (`height − y`) described above.
 *
 * ```ts
 * const shadow = shaderPcfShadowFilter(builder, {
 *   depthTexture: "shadowMap",
 *   shadowCoord: builder.vec3(uv, depth),
 *   radius: builder.uniform("radius", "float"),
 *   mapSize: 4,
 * });
 * ```
 */
export function shaderPcfShadowFilter(
  b: ShaderGraphBuilder,
  options: ShaderPcfShadowFilterOptions,
): ShaderExpression {
  const coord = b.expression(options.shadowCoord);
  const reversed = options.reversedDepth === true;
  const phi = b.expression(options.rotation ?? diskRotation(b));
  const texel = b
    .expression(options.radius)
    .divide(b.expression(options.mapSize));
  let total: ShaderExpression | undefined;
  for (let index = 0; index < 5; index += 1) {
    const uv = coord
      .swizzle("xy")
      .add(vogelDiskSample(b, index, 5, phi).multiply(texel));
    const tap = compareStored(
      planarTexel(b, options.depthTexture, uv, options.depthLayer),
      coord.swizzle("z"),
      reversed,
    );
    total = total === undefined ? tap : total.add(tap);
  }
  return total!.multiply(1 / 5);
}

/**
 * The r187 `PointShadowFilter` point filter: the same five Vogel-disk taps,
 * displaced in the tangent frame around the light-to-fragment direction
 * `bd3D` instead of in uv.
 *
 * Each tap's direction re-enters the cube map, and its reference depth is
 * recomputed for that tap: r187's `getPointShadowDepthFn` returns
 * `depthA + depthB / maxAbs` for the forward depth buffer, where `depthA` is
 * `far / (far - near) + bias` and `depthB` is
 * `-(near * far) / ((far - near) * distance)`. That `maxAbs` divide is the
 * perspective divide a cube face applies to a tap that leaves the axis the
 * fragment entered on; dropping it is `maxAbs = 1` and compares every tap
 * against `depthA + depthB`. The logarithmic-depth branch r187 takes when the renderer runs
 * with `logarithmicDepthBuffer` is not modelled here — this is the linear one.
 *
 * The tangent frame is r187's: cross the direction with `+Y` when
 * `|x| > |z|` and with `+X` otherwise, then the bitangent with the direction.
 *
 * ```ts
 * const shadow = shaderPointShadowFilter(builder, {
 *   depthTexture: "shadowCube",
 *   bd3D: builder.uniform("bd3D", "vec3"),
 *   distance: builder.uniform("distance", "float"),
 *   radius: 3,
 *   mapSize: 4,
 *   near: 1,
 *   far: 5,
 * });
 * ```
 */
export function shaderPointShadowFilter(
  b: ShaderGraphBuilder,
  options: ShaderPointDiskShadowFilterOptions,
): ShaderExpression {
  const direction = b.expression(options.bd3D);
  const dist = b.expression(options.distance);
  const reversed = options.reversedDepth === true;
  const texel = b
    .expression(options.radius)
    .divide(b.expression(options.mapSize));
  const absDirection = direction.abs();
  const useY = absDirection
    .swizzle("x")
    .compare(">", absDirection.swizzle("z"));
  const axis = b.vec3(useY.choose(0, 1), useY.choose(1, 0), 0);
  const tangent = direction.cross(axis).normalize();
  const bitangent = direction.cross(tangent);
  const phi = b.expression(options.rotation ?? diskRotation(b));
  const range = b.expression(options.far).subtract(options.near);
  const nearFar = b
    .expression(options.near)
    .multiply(options.far)
    .divide(range.multiply(dist));
  const bias =
    options.bias === undefined ? undefined : b.expression(options.bias);
  const biased = (value: ShaderExpression) =>
    bias === undefined ? value : value.add(bias);
  const depthA = reversed
    ? biased(b.expression(options.near).divide(range)).negate()
    : biased(b.expression(options.far).divide(range));
  const depthB = reversed ? nearFar : nearFar.negate();
  let total: ShaderExpression | undefined;
  for (let index = 0; index < 5; index += 1) {
    const sample = vogelDiskSample(b, index, 5, phi);
    const offset = tangent
      .multiply(sample.swizzle("x"))
      .add(bitangent.multiply(sample.swizzle("y")))
      .multiply(texel);
    const tap = direction.add(offset);
    const absTap = tap.abs();
    const maxAbs = absTap
      .swizzle("x")
      .max(absTap.swizzle("y"))
      .max(absTap.swizzle("z"));
    const reference = depthA.add(depthB.divide(maxAbs));
    const compare = compareStored(
      b.sampler(options.depthTexture, tap, "cube").swizzle("x"),
      reference,
      reversed,
    );
    total = total === undefined ? compare : total.add(compare);
  }
  return total!.multiply(1 / 5);
}
