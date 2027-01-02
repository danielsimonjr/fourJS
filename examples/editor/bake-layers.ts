import { clipMix, validateLayers } from "./clip-layers.js";
import { held, pose, rotationQuaternion } from "./motion.js";
import type { ClipLayer, ClipRange, Item, Keyframe } from "./types.js";

const objectLimit = 2000;
const precision =
  "glTF timestamps cannot distinguish samples this close together. Lengthen the clip or separate its keys.";
const overflow =
  "Baking layers would exceed 2,000 keys on one object. Shorten the ranges or simplify the animation.";

interface Anchor {
  /** Clip-relative seconds before quantization for the file. */
  local: number;
  /** Preserve a step even when inversion of a source mapping loses precision. */
  exact?: Map<string, number>;
  jumpTo?: number;
}

// glTF input timestamps are nonnegative float32 seconds. At zero a subnormal
// successor cannot survive adding an earlier clip's duration on reimport.
function adjacent(time: number, direction: number) {
  if (time === 0 && direction > 0) return Math.fround(1e-9);
  const data = Float32Array.of(time);
  new Uint32Array(data.buffer)[0] += direction;
  return data[0];
}

function jumps(item: Item, a: Keyframe, b: Keyframe) {
  const mode = a.interpolation;
  if (!mode) return false;
  for (const key of ["position", "rotation", "scale"] as const) {
    if (a[key].some((n, i) => n !== b[key][i] && held(mode[key], i)))
      return true;
  }
  return item.mesh?.morphs?.some(
    ({ weight }, i) =>
      held(mode.weights, i) &&
      (a.weights?.[i] ?? weight) !== (b.weights?.[i] ?? weight),
  );
}

// A single output key grid carries all channels. Split at every raw source
// event, including keys that aren't on the base timeline. Include the held
// side of a discontinuity, after the event for reverse time mappings.
function anchors(
  item: Item,
  range: ClipRange,
  layers: readonly { source: ClipRange; layer: ClipLayer }[],
) {
  const length = range.end - range.start;
  const end = Math.fround(length);
  if (!(end > 0)) throw Error(precision);
  const grid = new Map<number, Anchor>();
  function mark(local: number) {
    const key = Math.fround(local);
    let a = grid.get(key);
    if (!a) {
      if (grid.size >= objectLimit) throw Error(overflow);
      grid.set(key, (a = { local }));
    }
    return a;
  }
  mark(0);
  mark(length);
  const frames = item.keyframes!;
  function events(source: ClipRange, layer?: ClipLayer) {
    const span = source.end - source.start;
    const from = layer?.from ?? 0,
      to = layer?.to ?? 1;
    const input = (fraction: number) =>
      fraction === 1 ? source.end : source.start + span * fraction;
    const start = input(from),
      stop = input(to);
    const low = Math.min(start, stop),
      high = Math.max(start, stop);
    const local = (at: number) =>
      at === start
        ? 0
        : at === stop
          ? length
          : ((at - start) / (stop - start)) * length;
    // A fading additive layer can turn even when holding a fixed pose.
    // Seed long Euler turns before probing so whole rotations cannot alias.
    const fade = layer?.additive
      ? Math.abs(layer.endWeight - layer.startWeight)
      : 0;
    const reference = fade ? pose(item, source.start).rotation : undefined;
    let maxSpin = 0;
    const watch = (frame: Pick<Keyframe, "rotation">) => {
      if (reference)
        maxSpin = Math.max(
          maxSpin,
          ...frame.rotation.map((n, i) => Math.abs(n - reference[i])),
        );
    };
    if (reference) {
      watch(pose(item, start));
      watch(pose(item, stop));
    }
    for (let i = 0; i < frames.length && start !== stop; i++) {
      const frame = frames[i],
        previous = frames[i - 1];
      if (
        previous &&
        frame.time > low &&
        previous.time < high &&
        previous.interpolation?.rotation !== "spherical"
      ) {
        const left = Math.max(low, previous.time),
          right = Math.min(high, frame.time);
        const travel = Math.max(
          ...frame.rotation.map((angle, k) =>
            held(previous.interpolation?.rotation, k)
              ? 0
              : Math.abs(angle - previous.rotation[k]),
          ),
        );
        seed(
          local(left),
          local(right),
          (travel * (right - left)) / (frame.time - previous.time),
        );
      }
      if (frame.time < low || frame.time > high) continue;
      watch(frame);
      const time = local(frame.time);
      // An interior key must never replace a trimmed clip boundary. The
      // boundary pose may itself be interpolated between authored keys.
      const quantized = Math.fround(time);
      if (
        frame.time !== start &&
        frame.time !== stop &&
        (quantized === 0 || quantized === end)
      )
        throw Error(precision);
      const event = mark(time);
      const exact = (event.exact ??= new Map<string, number>());
      if (exact.has(source.name)) throw Error(precision);
      exact.set(source.name, frame.time);
      if (!previous || !jumps(item, previous, frame) || frame.time === low)
        continue;
      const direction = start < stop ? -1 : 1;
      const edge = adjacent(quantized, direction);
      if (!Number.isFinite(edge) || edge < 0 || edge > end)
        throw Error(precision);
      const before = mark(edge);
      if (direction === 1) event.jumpTo = edge;
      else before.jumpTo = quantized;
      const times = (before.exact ??= new Map<string, number>());
      if (times.has(source.name)) throw Error(precision);
      // Sample moving channels at the file's adjacent time. Guard against
      // arithmetic rounding a held channel onto the jump itself.
      const prior =
        frame.time -
        Math.max(Number.MIN_VALUE, Math.abs(frame.time) * Number.EPSILON);
      const mapped = start + (stop - start) * (edge / length);
      times.set(source.name, Math.max(previous.time, Math.min(prior, mapped)));
    }
    seed(0, length, maxSpin * fade);
  }
  function seed(a: number, b: number, angle: number) {
    const count = Math.ceil(angle / 90);
    if (count > objectLimit) throw Error(overflow);
    for (let i = 1; i < count; i++) mark(a + (b - a) * (i / count));
  }
  events(range);
  for (const { source, layer } of layers) events(source, layer);
  return Array.from(grid.entries()).sort(([a], [b]) => a - b);
}

function differs(a: Keyframe, b: Keyframe, sample: Keyframe, t: number) {
  for (const key of ["position", "scale", "weights"] as const) {
    const actual = sample[key];
    if (!actual) continue;
    const left = a[key]!,
      right = b[key]!;
    if (
      actual.some(
        (v, i) =>
          Math.abs(left[i] + t * (right[i] - left[i]) - v) >
          1e-4 + 1e-6 * Math.abs(v),
      )
    )
      return true;
  }
  const left = rotationQuaternion(a.rotation),
    right = rotationQuaternion(b.rotation);
  // A rounded quaternion at exactly half a turn can flip which arc a
  // consumer chooses. Split this interval even if the probes already fit.
  return (
    left.angleTo(right) >= Math.PI - 0.001 ||
    left.slerp(right, t).angleTo(rotationQuaternion(sample.rotation)) > 0.001
  );
}

// Between source anchors, a linear scale times a fading weight is quadratic.
// Its stationary point can leave a clamp even when every fixed probe is flat.
function linearScaleExtrema(
  item: Item,
  range: ClipRange,
  { source, layer }: { source: ClipRange; layer: ClipLayer },
) {
  const reference = pose(item, source.start).scale;
  const sourceLength = source.end - source.start;
  const clipLength = range.end - range.start;
  function unclamped(local: number) {
    const phase = local / clipLength;
    const weight =
      layer.startWeight + phase * (layer.endWeight - layer.startWeight);
    const fraction = layer.from + phase * (layer.to - layer.from);
    const base = pose(item, range.start + local).scale;
    const next = pose(item, source.start + sourceLength * fraction).scale;
    return base.map(
      (value, axis) => value + weight * (next[axis] - reference[axis]),
    );
  }
  return (start: number, end: number) => {
    const span = end - start;
    const left = unclamped(start + span / 4);
    const center = unclamped(start + span / 2);
    const right = unclamped(start + (3 * span) / 4);
    return center.map((value, axis) => {
      const curvature = left[axis] - value + (right[axis] - value);
      const fraction = 0.5 - (right[axis] - left[axis]) / (8 * curvature);
      return Math.fround(start + span * fraction);
    });
  };
}

/** Bounded export-only mixer. No project transforms, layer settings or rest weights are edited. */
export function layerBaker(
  ranges: readonly ClipRange[],
  items: readonly Item[] = [],
) {
  const clips = [...ranges];
  const samplers = new Map<ClipRange, ReturnType<typeof clipMix>>();
  for (const range of clips) {
    if (!(range.start >= 0 && range.start < range.end && range.end <= 3600))
      throw Error(precision);
    if (!range.layers?.length || range.layersMuted) continue;
    validateLayers(clips, range.name, range.layers);
    samplers.set(range, clipMix({ clips, activeClip: range.name }, items));
  }
  let probes = 0;
  return (item: Item, range: ClipRange): Keyframe[] | undefined => {
    const mix = samplers.get(range);
    if (!mix) return;
    const { sample } = mix;
    const layers = mix.layers.filter(
      ({ layer, matches }) =>
        (layer.startWeight || layer.endWeight) && matches(item.id),
    );
    if (!layers.length) return;
    const grid = anchors(item, range, layers);
    const additive = layers.some(({ layer }) => layer.additive);
    // Any fading additive layer can take the scale to its limit and back.
    const scaleExtrema = item.keyframes!.some((key) => key.tangents?.scale)
      ? []
      : layers
          .filter(
            ({ layer }) =>
              layer.additive && layer.startWeight !== layer.endWeight,
          )
          .map((active) => linearScaleExtrema(item, range, active));
    const rest = item.keyframes!.some((k) => k.weights)
      ? item.mesh?.morphs?.map((m) => m.weight)
      : undefined;
    function evaluate(time: number, anchor?: Anchor): Keyframe {
      if (++probes > 160000)
        throw Error(
          "Layer bake exceeded its sampling budget. Simplify the animation.",
        );
      const value = sample(
        item,
        range.start + (anchor?.local ?? time),
        anchor?.exact,
      );
      return {
        time,
        position: value.position,
        rotation: value.rotation,
        scale: value.scale,
        weights: value.sampledWeights ?? rest,
      };
    }
    const result = [evaluate(...grid[0])];
    function refine(
      a: Keyframe,
      b: Keyframe,
      depth: number,
      discontinuity = false,
    ) {
      const mid = Math.fround((a.time + b.time) / 2);
      if (!discontinuity && mid > a.time && mid < b.time) {
        // A cubic can cross its chord at the midpoint. Probe both halves,
        // also catching nonlinear weight fades, scale limits and nested mixes.
        const m = evaluate(mid);
        const span = b.time - a.time;
        const mismatch = (v: Keyframe) =>
          differs(a, b, v, (v.time - a.time) / span);
        let split: Keyframe | undefined;
        if (
          mismatch(m) ||
          mismatch(evaluate(a.time + span * 0.25)) ||
          mismatch(evaluate(a.time + span * 0.75)) ||
          // Weighted deltas can leave and return to the clamp between
          // quarter points. A later layer may hide that the clamp was hit.
          (additive &&
            [1, 3, 5, 7].some((i) =>
              mismatch(evaluate(a.time + span * (i / 8))),
            ))
        ) {
          split = m;
        } else {
          for (const time of scaleExtrema.flatMap((at) => at(a.time, b.time))) {
            if (!(time > a.time && time < b.time)) continue;
            const peak = evaluate(time);
            if (mismatch(peak)) {
              split = peak;
              break;
            }
          }
        }
        if (split) {
          if (depth >= 28) throw Error(precision);
          refine(a, split, depth + 1);
          refine(split, b, depth + 1);
          return;
        }
      }
      if (result.length >= objectLimit) throw Error(overflow);
      result.push(b);
    }
    for (let i = 1; i < grid.length; i++) {
      const [time, event] = grid[i];
      refine(
        result.at(-1)!,
        evaluate(time, event),
        0,
        grid[i - 1][1].jumpTo === time,
      );
    }
    return result;
  };
}
