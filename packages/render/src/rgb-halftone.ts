import {
  ShaderGraphBuilder,
  type ShaderGraph,
  type ShaderExpression,
} from "@fourjs/materials";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";

/** Printed mark used on each rotated RGB separation. */
export type HalftoneShape = "dot" | "ellipse" | "line" | "square" | "diamond";
/** Operation used to combine screened RGB with the source color. */
export type HalftoneBlendMode =
  "linear" | "multiply" | "add" | "lighter" | "darker";
/** Native RGB halftone screen controls and two caller-owned color intermediates. */
export interface RgbHalftoneOptions {
  readonly source: RenderTarget;
  readonly scratch: readonly [RenderTarget, RenderTarget];
  readonly target?: RenderTarget | null;
  readonly shape?: HalftoneShape;
  /** Source-pixel screen spacing. Defaults to four. */
  readonly radius?: number;
  /** Radians for the red, green and blue screens. Defaults to 15, 30 and 45 degrees. */
  readonly rotations?: readonly [number, number, number];
  readonly scatter?: number;
  readonly blendMode?: HalftoneBlendMode;
  readonly blending?: number;
  readonly greyscale?: boolean;
  readonly disabled?: boolean;
}

const modes = new Map<string, ShaderGraph>();
function channelKernel(
  channel: 0 | 1 | 2,
  shape: HalftoneShape,
  mode: HalftoneBlendMode,
): ShaderGraph {
  const key = `${channel}:${shape}:${channel === 2 ? mode : ""}`;
  const existing = modes.get(key);
  if (existing) return existing;
  const b = new ShaderGraphBuilder("screen"),
    uv = b.uv(),
    size = b.uniform("size", "vec2"),
    p = uv.multiply(size);
  const controls = b.uniform("screen", "vec3"),
    radius = controls.swizzle("x"),
    angle = controls.swizzle("y"),
    scatter = controls.swizzle("z");
  const n = b.vec2(angle.cos(), angle.sin()),
    t = b.vec2(n.swizzle("y").negate(), n.swizzle("x"));
  const zero = b.constant(0),
    one = b.constant(1),
    two = b.constant(2),
    tau = b.constant(2 * Math.PI),
    half = radius.multiply(0.5);
  const hashAngle = (q: ShaderExpression) =>
    q
      .floor()
      .dot([12.9898, 78.233])
      .sin()
      .multiply(43758.5453)
      .fract()
      .multiply(tau);
  const unit = (a: ShaderExpression) => b.vec2(a.cos(), a.sin());
  // Match the nearest corner before scattering. All four corners receive its one shared displacement.
  const u = p.dot(n),
    v = p.dot(t),
    offset = n.multiply(u);
  const axis = (projection: ShaderExpression, distance: ShaderExpression) => {
    const remainder = distance.mod(radius),
      far = half.step(remainder),
      sign = one.subtract(zero.step(projection).multiply(two));
    return {
      scale: far.multiply(radius).subtract(remainder).multiply(sign),
      step: sign.multiply(one.subtract(far.multiply(two))).multiply(radius),
    };
  };
  const x = axis(u, offset.length()),
    y = axis(v, p.subtract(offset).length());
  const nearest = p.subtract(n.multiply(x.scale)).subtract(t.multiply(y.scale));
  const center = nearest.add(
    unit(hashAngle(nearest)).multiply(scatter.multiply(half).multiply(0.5)),
  );
  const dx = n.multiply(x.step),
    dy = t.multiply(y.step);
  const aa = half.min(1.25),
    ring = radius.multiply(0.66),
    axisName = (["x", "y", "z"] as const)[channel];
  const sample = (point: ShaderExpression) =>
    b.sampler("source", point.divide(size)).swizzle(axisName);
  const coverage = (corner: ShaderExpression) => {
    const start = hashAngle(corner);
    let ink = sample(corner);
    for (let i = 0; i < 8; i++)
      ink = ink.add(
        sample(corner.add(unit(start.add((i * Math.PI) / 4)).multiply(ring))),
      );
    ink = ink.divide(9).abs();
    const delta = p.subtract(corner),
      length = delta.length(),
      along = delta.dot(n).abs();
    let distance = length,
      extent: ShaderExpression;
    if (shape === "line") {
      extent = ink.pow(1.5);
      distance = along;
    } else if (shape === "square" || shape === "diamond") {
      const theta = delta
        .swizzle("y")
        .atan2(delta.swizzle("x"))
        .subtract(angle)
        .subtract(shape === "diamond" ? Math.PI / 4 : 0);
      extent = ink
        .pow(1.4)
        .multiply(two.subtract(theta.sin().abs().max(theta.cos().abs())));
    } else {
      extent = ink.pow(1.125);
      if (shape === "ellipse")
        distance = length
          .multiply(1 - 0.20710678)
          .add(along.multiply(0.41421356));
    }
    return extent.multiply(radius).subtract(distance).divide(aa).saturate();
  };
  const ink = coverage(center)
    .add(coverage(center.subtract(dx)))
    .add(coverage(center.subtract(dy)))
    .add(coverage(center.subtract(dx).subtract(dy)))
    .saturate();
  if (channel === 0) b.output.color = b.vec4(ink, zero, zero, one);
  else {
    const prior = b.sampler("previous", uv);
    if (channel === 1)
      b.output.color = b.vec4(prior.swizzle("x"), ink, zero, one);
    else {
      const printed = b.vec3(prior.swizzle("xy"), ink),
        source = b.sampler("source", uv).swizzle("xyz"),
        blend = b.uniform("blending", "float");
      let result: ShaderExpression;
      switch (mode) {
        case "multiply":
          result = printed.mix(printed.multiply(source).max(0), blend);
          break;
        case "add":
          result = printed.mix(printed.add(source).min(1), blend);
          break;
        case "lighter":
          result = printed.mix(printed.max(source), blend);
          break;
        case "darker":
          result = printed.mix(printed.min(source), blend);
          break;
        default:
          result = source.mix(printed, blend);
      }
      const grey = result.dot([1 / 3, 1 / 3, 1 / 3]);
      b.output.color = b.vec4(
        result.mix(b.vec3(grey, grey, grey), b.uniform("greyscale", "float")),
        one,
      );
    }
  }
  const graph = b.graph();
  modes.set(key, graph);
  return graph;
}

/** Builds red, green and blue screen separations with nine color samples per contributing cell. */
export function createRgbHalftonePasses(
  options: RgbHalftoneOptions,
): readonly EffectRenderPass[] {
  const {
    source,
    scratch,
    target = null,
    shape = "dot",
    radius = 4,
    rotations = [Math.PI / 12, Math.PI / 6, Math.PI / 4],
    scatter = 0,
    blendMode = "linear",
    blending = 1,
    greyscale = false,
    disabled = false,
  } = options;
  if (target === source)
    throw new RangeError("RGB halftone output must differ from the source.");
  if (disabled)
    return [
      {
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: { kind: "copy" },
      },
    ];
  if (
    source === scratch[0] ||
    source === scratch[1] ||
    scratch[0] === scratch[1] ||
    scratch[1] === target ||
    scratch.some(
      (t) =>
        t.width !== source.width ||
        t.height !== source.height ||
        t.colorSpace !== "linear",
    )
  )
    throw new RangeError(
      "RGB halftone requires matching linear scratch targets and feedback-free passes.",
    );
  if (
    ![radius, scatter, blending, ...rotations].every(Number.isFinite) ||
    radius <= 0 ||
    scatter < 0 ||
    scatter > 1 ||
    blending < 0 ||
    blending > 1
  )
    throw new RangeError(
      "RGB halftone requires positive radius, finite rotations, and scatter and blending in [0,1].",
    );
  return ([0, 1, 2] as const).map((channel) => ({
    kind: "effect",
    source: source.colorTexture,
    target: channel === 2 ? target : scratch[channel],
    effect: {
      kind: "graph",
      graph: channelKernel(channel, shape, blendMode),
      uniforms: {
        get size() {
          return [source.width, source.height];
        },
        screen: [radius, rotations[channel], scatter],
        ...(channel === 2 ? { blending, greyscale: Number(greyscale) } : {}),
      },
      ...(channel
        ? { textures: { previous: scratch[channel - 1].colorTexture } }
        : {}),
    },
  }));
}
