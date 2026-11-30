import {
  ShaderGraphBuilder,
  type ShaderGraph,
  type ShaderExpression,
} from "@fourjs/materials";
import type { Camera } from "@fourjs/scene";
import { projectionUniform } from "./depth-projection.js";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";

/** Thin-lens and aperture settings. Distances are world meters, focal length is millimeters, and blur is in pixels. */
export interface OpticalBokehOptions {
  readonly source: RenderTarget;
  readonly camera: Camera;
  readonly target?: RenderTarget | null;
  readonly focusDistance?: number;
  /** Lower-left normalized coordinates for sampling autofocus. Set null to use focusDistance. Defaults to the lower-left corner, as in r187. */
  readonly focusPoint?: readonly [number, number] | null;
  readonly focalLength?: number;
  readonly fStop?: number;
  readonly maxBlur?: number;
  readonly rings?: number;
  readonly samples?: number;
  readonly manualFocusFalloff?: boolean;
  readonly pentagon?: boolean;
  readonly depthBlur?: boolean;
  readonly vignetting?: boolean;
  readonly showFocus?: boolean;
  readonly highlightThreshold?: number;
  readonly highlightGain?: number;
  readonly edgeBias?: number;
  readonly fringe?: number;
  readonly dithering?: number;
}

function pentagonWeight(x: number, y: number, rings: number): number {
  let weight = -4;
  for (const [a, b] of [
    [1, 0],
    [0.309016994, 0.951056516],
    [-0.809016994, 0.587785252],
    [-0.809016994, -0.587785252],
    [0.309016994, -0.951056516],
  ]) {
    const t = Math.max(
      0,
      Math.min(1, (a * x + b * y + rings - 1.3 + 0.4) / 0.8),
    );
    weight += t * t * (3 - 2 * t);
  }
  return Math.max(0, Math.min(1, weight));
}

interface GatherRange {
  /** Half-open ordinal range of off-center samples. */
  start: number;
  end: number;
  total: number;
}
function makeGraph(
  o: OpticalBokehOptions,
  rings: number,
  samples: number,
  auto: boolean,
  range?: GatherRange,
): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.uv(),
    one = b.expression(1),
    texel = b.uniform("texel", "vec2");
  const depthAt = (coord: ShaderExpression) =>
    b.sampler("sourceDepth", coord).swizzle("x");
  const projection = b.uniform("projection", "vec4");
  const distance = (z: ShaderExpression) =>
    projection
      .swizzle("y")
      .subtract(z.multiply(projection.swizzle("w")))
      .divide(
        projection.swizzle("x").subtract(z.multiply(projection.swizzle("z"))),
      );
  let z = depthAt(uv);
  if (o.depthBlur) {
    const d = texel.multiply(1.25);
    let sum = z.multiply(4);
    // The third r187 offset splats (wh.x - wh.y) into both components.
    const diagonal = d.swizzle("x").subtract(d.swizzle("y"));
    sum = sum.add(depthAt(uv.add(b.vec2(diagonal, diagonal))));
    for (const [x, y, w] of [
      [-1, -1, 1],
      [0, -1, 2],
      [-1, 0, 2],
      [1, 0, 2],
      [-1, 1, 1],
      [0, 1, 2],
      [1, 1, 1],
    ])
      sum = sum.add(depthAt(uv.add(d.multiply([x, y]))).multiply(w));
    z = sum.divide(16);
  }
  const depth = distance(z),
    focus = auto
      ? distance(depthAt(b.uniform("focusPoint", "vec2")))
      : b.uniform("focusDistance", "float");
  const fStop = b.uniform("fStop", "float");
  let blur: ShaderExpression;
  if (o.manualFocusFalloff) {
    const delta = depth.subtract(focus);
    blur = delta
      .subtract(1)
      .divide(3)
      .max(delta.negate().subtract(1).divide(2));
  } else {
    const f = b.uniform("focalLength", "float"),
      d = focus.multiply(1000),
      object = depth.multiply(1000);
    const a = object.multiply(f).divide(object.subtract(f)),
      bb = d.multiply(f).divide(d.subtract(f));
    blur = a
      .subtract(bb)
      .abs()
      .multiply(d.subtract(f).divide(d.multiply(fStop).multiply(0.03)));
  }
  blur = blur.clamp();
  const random = (p: ShaderExpression) =>
    p.dot([12.9898, 78.233]).mod(Math.PI).sin().multiply(43758.5453).fract();
  const noise = b
    .vec2(random(uv), random(uv.add([0.4, 0.6])))
    .multiply(b.uniform("dithering", "float"));
  const step = texel
    .multiply(b.uniform("maxBlur", "float"))
    .add(noise)
    .multiply(blur);
  const fringe = texel.multiply(b.uniform("fringe", "float")).multiply(blur);
  const offsets = [
    [0, 1],
    [-0.866, -0.5],
    [0.866, -0.5],
  ].map((dir) => uv.add(fringe.multiply(dir)));
  const threshold = b.uniform("highlightThreshold", "float"),
    gain = b.uniform("highlightGain", "float").multiply(blur),
    bias = b.uniform("edgeBias", "float");
  const zero = b.expression(0),
    luminance = b.constant([0.299, 0.587, 0.114]);
  const center = b.sampler("source").swizzle("xyz");
  // Keep partial RGB and the accumulated weight in a common normalized scale so
  // an HDR scratch target does not overflow simply because the kernel is large.
  const unit = range ? b.expression(1 / (range.total + 1)) : one;
  const previous = range && range.start > 0 ? b.sampler("bokehSum") : undefined;
  let sum = previous
    ? previous.swizzle("xyz")
    : range
      ? center.multiply(unit)
      : center;
  let weight = previous ? previous.swizzle("w") : unit;
  const start = range?.start ?? 0,
    end = range?.end ?? Infinity;
  const firstRing = Math.floor((1 + Math.sqrt(1 + (8 * start) / samples)) / 2);
  for (let ring = firstRing; ring <= rings; ring++) {
    const first = ((ring - 1) * ring * samples) / 2;
    if (first >= end) break;
    const biasWeight = one.mix(b.expression(ring / rings), bias);
    const ringWeight = range ? biasWeight.multiply(unit) : biasWeight;
    let ringSum: ShaderExpression | undefined,
      shapeWeight = 0;
    for (
      let j = Math.max(0, start - first);
      j < Math.min(ring * samples, end - first);
      j++
    ) {
      const angle = (2 * Math.PI * j) / (ring * samples),
        x = ring * Math.cos(angle),
        y = ring * Math.sin(angle);
      const p = o.pentagon ? pentagonWeight(x, y, rings) : 1;
      if (p === 0 && first + j !== start) continue;
      const coord = step.multiply([x, y]);
      const color = b.vec3(
        b.sampler("source", coord.add(offsets[0])).swizzle("x"),
        b.sampler("source", coord.add(offsets[1])).swizzle("y"),
        b.sampler("source", coord.add(offsets[2])).swizzle("z"),
      );
      const boost = color
        .dot(luminance)
        .subtract(threshold)
        .multiply(gain)
        .max(zero)
        .add(one);
      const sample = color.multiply(p === 1 ? boost : boost.multiply(p));
      ringSum = ringSum ? ringSum.add(sample) : sample;
      shapeWeight += p;
    }
    if (ringSum) {
      sum = sum.add(ringSum.multiply(ringWeight));
      weight = weight.add(ringWeight.multiply(shapeWeight));
    }
  }
  if (range && range.end < range.total) {
    b.output.color = b.vec4(sum, weight);
    return b.graph();
  }
  let result = center.mix(sum.divide(weight), b.expression(0.05).step(blur));
  if (o.showFocus) {
    const edge = depth.multiply(0.002),
      m = blur.smoothstep(0, edge),
      e = blur.smoothstep(one.subtract(edge), 1);
    result = result
      .mix(b.vec3(1, 0.5, 0), one.subtract(m).multiply(0.6))
      .mix(b.vec3(0, 0.5, 1), m.subtract(e).multiply(0.2));
  }
  if (o.vignetting) {
    const adjust = fStop.divide(22);
    result = result.multiply(
      one.subtract(
        uv.subtract(0.5).length().smoothstep(adjust, adjust.add(1.3)),
      ),
    );
  }
  b.output.color = b.vec4(result, 1);
  return b.graph();
}

let previousKey = "",
  previousGraph: ShaderGraph | undefined;
/** Builds the r187 optical bokeh pass, including chromatic and highlight gathering, autofocus, and a pentagonal aperture. */
export function createOpticalBokehPass(
  o: OpticalBokehOptions,
): EffectRenderPass {
  return opticalPass(o);
}

function opticalPass(
  o: OpticalBokehOptions,
  range?: GatherRange,
  previous?: RenderTarget,
): EffectRenderPass {
  const {
    source,
    target = null,
    camera,
    focusDistance = 1,
    focusPoint = [0, 0],
    focalLength = 24,
    fStop = 0.9,
    maxBlur = 1,
    rings = 3,
    samples = 4,
    highlightThreshold = 0.5,
    highlightGain = 2,
    edgeBias = 0.5,
    fringe = 0.7,
    dithering = 0.0001,
  } = o;
  if (!source.depthTexture || source === target)
    throw new RangeError(
      "Optical bokeh requires sampleable depth and a distinct target.",
    );
  if (
    !Number.isSafeInteger(rings) ||
    rings < 1 ||
    !Number.isSafeInteger(samples) ||
    samples < 1 ||
    (!range && (rings * (rings + 1) * samples) / 2 > 40)
  )
    throw new RangeError(
      "Optical bokeh requires positive integer rings and samples with at most 40 off-center samples.",
    );
  if (
    ![focusDistance, focalLength, fStop].every(
      (v) => Number.isFinite(v) && v > 0,
    ) ||
    ![
      maxBlur,
      highlightThreshold,
      highlightGain,
      edgeBias,
      fringe,
      dithering,
    ].every(Number.isFinite) ||
    maxBlur < 0 ||
    (focusPoint && !focusPoint.every(Number.isFinite))
  )
    throw new RangeError(
      "Optical bokeh requires positive lens distances and f-stop, finite settings and nonnegative maximum blur.",
    );
  const auto = focusPoint !== null;
  const key = [
    rings,
    samples,
    range?.start,
    range?.end,
    auto,
    !!o.manualFocusFalloff,
    !!o.pentagon,
    !!o.depthBlur,
    !!o.vignetting,
    !!o.showFocus,
  ].join(",");
  if (previousKey !== key || !previousGraph) {
    previousGraph = makeGraph(o, rings, samples, auto, range);
    previousKey = key;
  }
  const projection = projectionUniform(camera, source),
    texel = [0, 0];
  return {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      graph: previousGraph,
      sourceDepth: true,
      ...(previous && { textures: { bokehSum: previous.colorTexture } }),
      uniforms: {
        get projection() {
          return projection();
        },
        get texel() {
          texel[0] = 1 / source.width;
          texel[1] = 1 / source.height;
          return texel;
        },
        ...(auto ? { focusPoint: [...focusPoint] } : { focusDistance }),
        ...(!o.manualFocusFalloff && { focalLength }),
        ...((!o.manualFocusFalloff ||
          (o.vignetting && (!range || range.end === range.total))) && {
          fStop,
        }),
        maxBlur,
        highlightThreshold,
        highlightGain,
        edgeBias,
        fringe,
        dithering,
      },
    },
  };
}

/** Builds an ordered optical bokeh chain. Larger apertures accumulate RGBA sums
 * in two caller-owned floating-point targets matching the source size. */
export function createOpticalBokehPasses(
  o: OpticalBokehOptions,
  scratch?: readonly [RenderTarget, RenderTarget],
): EffectRenderPass[] {
  const rings = o.rings ?? 3,
    samples = o.samples ?? 4,
    total = (rings * (rings + 1) * samples) / 2;
  if (
    !Number.isSafeInteger(rings) ||
    rings < 1 ||
    !Number.isSafeInteger(samples) ||
    samples < 1 ||
    !Number.isSafeInteger(total)
  )
    throw new RangeError(
      "Optical bokeh requires whole positive ring and sample counts.",
    );
  if (total <= 40) return [createOpticalBokehPass(o)];
  if (
    !scratch ||
    scratch[0] === scratch[1] ||
    scratch.some(
      (t) =>
        t === o.source ||
        t === o.target ||
        t.width !== o.source.width ||
        t.height !== o.source.height ||
        t.format === "rgba8",
    )
  )
    throw new RangeError(
      "Larger optical bokeh apertures require two distinct, source-sized floating-point scratch targets.",
    );
  const passes: EffectRenderPass[] = [];
  let previous: RenderTarget | undefined;
  for (let start = 0; start < total; start += 32) {
    const end = Math.min(total, start + 32),
      dest = end === total ? o.target : scratch[passes.length % 2];
    passes.push(
      opticalPass({ ...o, target: dest }, { start, end, total }, previous),
    );
    previous = dest ?? undefined;
  }
  return passes;
}

let depthGraph: ShaderGraph | undefined;
/** Visualizes view-space depth as inverted smooth grayscale, the companion to the optical bokeh shader. */
export function createBokehDepthPass(
  source: RenderTarget,
  camera: Camera,
  near = 1,
  far = 1000,
  target: RenderTarget | null = null,
): EffectRenderPass {
  if (
    !source.depthTexture ||
    source === target ||
    !Number.isFinite(near) ||
    !Number.isFinite(far) ||
    near >= far
  )
    throw new RangeError(
      "Bokeh depth requires a sampleable source and ordered finite depth limits.",
    );
  if (!depthGraph) {
    const b = new ShaderGraphBuilder("screen"),
      z = b.sampler("sourceDepth").swizzle("x"),
      p = b.uniform("projection", "vec4"),
      limits = b.uniform("limits", "vec2");
    const depth = p
      .swizzle("y")
      .subtract(z.multiply(p.swizzle("w")))
      .divide(p.swizzle("x").subtract(z.multiply(p.swizzle("z"))));
    const gray = b
      .expression(1)
      .subtract(depth.smoothstep(limits.swizzle("x"), limits.swizzle("y")));
    b.output.color = b.vec4(gray, gray, gray, 1);
    depthGraph = b.graph();
  }
  const projection = projectionUniform(camera, source);
  return {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect: {
      kind: "graph",
      sourceDepth: true,
      graph: depthGraph,
      uniforms: {
        limits: [near, far],
        get projection() {
          return projection();
        },
      },
    },
  };
}
