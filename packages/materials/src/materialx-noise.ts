import type {
  ShaderGraphBuilder,
  ShaderExpression,
  ShaderOperand,
} from "./node-material-builder.js";
import { rotateMaterialXVector } from "./shader-uv.js";

/** Signed MaterialX gradient noise in two or three dimensions, with independently hashed color channels. */
export function materialXPerlin(
  b: ShaderGraphBuilder,
  position = b.uv(),
  options: {
    channels?: 1 | 3 | 4;
    amplitude?: ShaderOperand;
    pivot?: ShaderOperand;
  } = {},
): ShaderExpression {
  const sample = b.materialXNoiseKernel(
    "perlin",
    options.channels ?? 1,
    position,
    [],
  );
  return sample.multiply(options.amplitude ?? 1).add(options.pivot ?? 0);
}

/** A stable hash value or RGB color for the enclosing integer lattice cell. */
export function materialXCell(
  b: ShaderGraphBuilder,
  position = b.uv(),
  channels: 1 | 3 = 1,
): ShaderExpression {
  return b.materialXNoiseKernel("cell", channels, position, []);
}

/** Accumulates signed gradient noise over up to 32 octaves. A scalar vec2 input uses planar noise. */
export function materialXFractal(
  b: ShaderGraphBuilder,
  position = b.uv(),
  options: {
    channels?: 1 | 2 | 3 | 4;
    octaves?: ShaderOperand;
    lacunarity?: ShaderOperand;
    diminish?: ShaderOperand;
    amplitude?: ShaderOperand;
  } = {},
): ShaderExpression {
  const channels = options.channels ?? 1;
  const point =
    channels !== 1 && b.typeOf(position) === "vec2"
      ? b.vec3(position, 0)
      : position;
  return b
    .materialXNoiseKernel("fractal", channels, point, [
      options.octaves ?? 3,
      options.lacunarity ?? 2,
      options.diminish ?? 0.5,
    ])
    .multiply(options.amplitude ?? 1);
}

/** Returns the closest cell distance or successive nearest distances. Style 1 returns the winning cell’s hash. */
export function materialXWorley(
  b: ShaderGraphBuilder,
  position = b.uv(),
  options: {
    channels?: 1 | 2 | 3;
    jitter?: ShaderOperand;
    style?: ShaderOperand;
    metric?: ShaderOperand;
  } = {},
): ShaderExpression {
  const channels = options.channels ?? 1;
  return b.materialXNoiseKernel("worley", channels, position, [
    options.jitter ?? 1,
    options.style ?? 0,
    options.metric ?? (channels === 1 ? 0 : 1),
  ]);
}

/** Selects Perlin, cell, Worley or fractal noise (modes 0 through 3), then remaps the output interval. */
export function materialXUnifiedNoise(
  b: ShaderGraphBuilder,
  mode: 0 | 1 | 2 | 3 | ShaderExpression,
  position = b.uv(),
  options: {
    frequency?: ShaderOperand;
    offset?: ShaderOperand;
    jitter?: ShaderOperand;
    minimum?: ShaderOperand;
    maximum?: ShaderOperand;
    clampOutput?: boolean | ShaderExpression;
    octaves?: ShaderOperand;
    lacunarity?: ShaderOperand;
    diminish?: ShaderOperand;
    style?: ShaderOperand;
  } = {},
): ShaderExpression {
  const planar = b.typeOf(position) === "vec2";
  const p = position.multiply(options.frequency ?? 1).add(options.offset ?? 0);
  const angle = b
    .expression(options.jitter ?? 1)
    .subtract(1)
    .multiply(90000);
  const rotated = rotateMaterialXVector(
    b,
    p,
    angle,
    planar ? undefined : [0.1, 1, 0],
  );
  function field(which: number): ShaderExpression {
    switch (which) {
      case 0:
        return materialXPerlin(b, rotated, { amplitude: 0.5, pivot: 0.5 });
      case 1:
        return materialXCell(b, rotated);
      case 2:
        return materialXWorley(b, p, {
          jitter: options.jitter,
          style: options.style,
        });
      default:
        return materialXFractal(b, planar ? b.vec3(p, angle) : rotated, {
          octaves: options.octaves ?? 1,
          lacunarity: options.lacunarity,
          diminish: options.diminish,
        });
    }
  }
  const value =
    typeof mode === "number"
      ? field(mode)
      : b.switchValue(
          b.unary("sign", mode).multiply(mode.abs().floor()),
          [0, 1, 2, 3].map((i) => ({ labels: [i], value: field(i) })),
          planar ? 0 : field(0),
        );
  const lo = b.expression(options.minimum ?? 0),
    hi = b.expression(options.maximum ?? 1);
  const ranged = lo.add(value.multiply(hi.subtract(lo)));
  const clamp = options.clampOutput;
  return clamp === true
    ? ranged.clamp(lo, hi)
    : clamp
      ? clamp.compare("==", 1).choose(ranged.clamp(lo, hi), ranged)
      : ranged;
}
