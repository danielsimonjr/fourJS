import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";

let tilt: ShaderGraph | undefined, focus: ShaderGraph | undefined;

function tiltGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.uv();
  const step = b
    .uniform("axisStep", "vec2")
    .multiply(uv.swizzle("y").subtract(b.uniform("focusRow", "float")).abs());
  let sum = b.sampler("source").multiply(0.1633);
  for (const [index, weight] of [0.1531, 0.12245, 0.0918, 0.051].entries()) {
    const delta = step.multiply(index + 1);
    sum = sum.add(
      b
        .sampler("source", uv.subtract(delta))
        .add(b.sampler("source", uv.add(delta)))
        .multiply(weight),
    );
  }
  b.output.color = sum;
  return b.graph();
}

/** Nine-tap blur along one axis. Sample spacing in UV units increases with vertical distance from the focus row. */
export function createTiltShiftEffect(
  axis: "horizontal" | "vertical",
  step = 1 / 512,
  focusRow = 0.35,
): GraphEffect {
  if (axis !== "horizontal" && axis !== "vertical")
    throw new RangeError("Unknown tilt shift axis.");
  if (!Number.isFinite(step) || !Number.isFinite(focusRow))
    throw new RangeError("Tilt shift parameters must be finite.");
  return {
    kind: "graph",
    graph: (tilt ??= tiltGraph()),
    uniforms: {
      axisStep: axis === "horizontal" ? [step, 0] : [0, step],
      focusRow,
    },
  };
}

function focusGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.uv(),
    centered = uv.subtract(0.5).multiply(1.4);
  const distance = centered.dot(centered).multiply(2);
  const step = b
    .uniform("texel", "vec2")
    .multiply(
      distance
        .add(b.uniform("wave", "float").multiply(100))
        .multiply(b.uniform("sampleDistance", "float"))
        .multiply(4),
    );
  let lowest = b.sampler("source").swizzle("xyz"),
    sum = lowest;
  for (const [x, y] of [
    [0.111964, 0.993712],
    [0.846724, 0.532032],
    [0.943883, -0.330279],
    [0.330279, -0.943883],
    [-0.532032, -0.846724],
    [-0.993712, -0.111964],
    [-0.707107, 0.707107],
  ]) {
    const sample = b
      .sampler("source", uv.add(b.vec2(x, y).multiply(step)))
      .swizzle("xyz");
    sum = sum.add(sample);
    lowest = sample.mix(lowest, lowest.swizzle("z").step(sample.swizzle("z")));
  }
  const mean = sum.multiply(1 / 8);
  const color = mean.mix(
    lowest.multiply(2).subtract(mean),
    distance.multiply(0.5),
  );
  b.output.color = b.vec4(color.multiply(color).multiply(0.95).add(color), 1);
  return b.graph();
}

/** Paint-like focus effect based on seven off-center samples and their minimum blue channel. Output is opaque. */
export function createFocusEffect(
  width: number,
  height: number,
  sampleDistance = 0.94,
  waveFactor = 0.00125,
): GraphEffect {
  if (
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(height) ||
    height <= 0
  )
    throw new RangeError("Focus dimensions must be positive and finite.");
  if (!Number.isFinite(sampleDistance) || !Number.isFinite(waveFactor))
    throw new RangeError("Focus parameters must be finite.");
  return {
    kind: "graph",
    graph: (focus ??= focusGraph()),
    uniforms: {
      texel: [1 / width, 1 / height],
      sampleDistance,
      wave: waveFactor,
    },
  };
}
