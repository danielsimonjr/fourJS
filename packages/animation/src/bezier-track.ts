import {
  AnimationTrack,
  layoutFor,
  quaternionHermiteLayout,
  type AnimationTrackOptions,
  type ComponentLayout,
} from "./track.js";
import type { ValueAdapter } from "./values.js";

/** Per-key, per-component time/value pairs for authored incoming and outgoing Bézier handles. */
export interface BezierKeyframeOptions<T> extends Pick<
  AnimationTrackOptions<T>,
  "path" | "times" | "values" | "adapter"
> {
  inHandles?: ArrayLike<number>;
  outHandles?: ArrayLike<number>;
}

function cubic(s: number, a: number, b: number, c: number, d: number): number {
  const k = 1 - s;
  return k * k * k * a + 3 * k * k * s * b + 3 * k * s * s * c + s * s * s * d;
}
function solve(
  time: number,
  start: number,
  out: number,
  incoming: number,
  end: number,
): number {
  // Work in segment-relative time so solver tolerance does not depend on absolute clock units.
  const duration = end - start,
    target = (time - start) / duration;
  const b = (out - start) / duration,
    c = (incoming - start) / duration;
  let s = target,
    lo = 0,
    hi = 1;
  for (let i = 0; i < 40; i++) {
    const error = cubic(s, 0, b, c, 1) - target;
    if (Math.abs(error) <= 1e-12) break;
    if (error > 0) hi = s;
    else lo = s;
    const k = 1 - s;
    const slope = 3 * (k * k * b + 2 * k * s * (c - b) + s * s * (1 - c));
    const next = s - error / slope;
    s = next > lo && next < hi ? next : (lo + hi) * 0.5;
  }
  return s;
}

/** Evaluates one packed time/value handle pair on each side of an interval. */
export function sampleBezierComponent(
  time: number,
  start: number,
  end: number,
  a: number,
  b: number,
  outs: ArrayLike<number>,
  l: number,
  ins: ArrayLike<number>,
  r: number,
): number {
  return cubic(
    solve(time, start, outs[l], ins[r], end),
    a,
    outs[l + 1],
    ins[r + 1],
    b,
  );
}

/** Samples authored time/value Bézier handles independently per scalar, vector or color component. */
export class BezierKeyframeTrack<T> {
  readonly interpolation = "bezier";
  readonly #base: AnimationTrack<T>;
  readonly #layout: ComponentLayout;
  readonly #scratch: Float64Array;
  readonly inHandles: Float64Array;
  readonly outHandles: Float64Array;
  /** Builds a track with one incoming and outgoing (time, value) pair per key and component. */
  constructor(options: BezierKeyframeOptions<T>) {
    const layout =
      options.adapter.kind === "quaternion"
        ? quaternionHermiteLayout
        : layoutFor(options.adapter.kind);
    if (!layout)
      throw new TypeError("Bézier keys need continuous numeric components.");
    this.#layout = layout;
    this.#base = new AnimationTrack({ ...options, interpolation: "linear" });
    const ins = options.inHandles ?? [],
      outs = options.outHandles ?? [];
    const length =
      ins.length || outs.length
        ? this.#base.keyframeCount * layout.size * 2
        : 0;
    if (ins.length !== length || outs.length !== length)
      throw new RangeError(
        "Bézier handle arrays must hold one (time, value) pair per key and component.",
      );
    this.inHandles = Float64Array.from(ins);
    this.outHandles = Float64Array.from(outs);
    if (
      !this.inHandles.every(Number.isFinite) ||
      !this.outHandles.every(Number.isFinite)
    )
      throw new RangeError("Bézier handles must be finite.");
    this.#scratch = new Float64Array(layout.size * 3);
  }
  /** Property path evaluated by native clip bindings. */
  get path(): string {
    return this.#base.path;
  }
  /** Adapter used to read and write the sampled value. */
  get adapter(): ValueAdapter<T> {
    return this.#base.adapter;
  }
  /** Ordered key times in seconds. */
  get times(): readonly number[] {
    return this.#base.times;
  }
  /** Values at the authored key times. */
  get values(): readonly T[] {
    return this.#base.values;
  }
  /** Time of the first authored key. */
  get startTime(): number {
    return this.#base.startTime;
  }
  /** Time of the last authored key. */
  get endTime(): number {
    return this.#base.endTime;
  }
  /** Number of authored keys. */
  get keyframeCount(): number {
    return this.#base.keyframeCount;
  }
  /** Samples the curve without allocating or modifying the stored keys. */
  sample(time: number, out: T): T {
    if (!this.inHandles.length) return this.#base.sample(time, out);
    const times = this.times,
      values = this.values,
      last = times.length - 1;
    if (time <= times[0] || time >= times[last] || last === 0) {
      const key = time <= times[0] ? values[0] : values[last];
      this.#layout.read(key, this.#scratch, 0);
      return this.#layout.write(this.#scratch, 0, out) as T;
    }
    let left = 0,
      right = last;
    while (right - left > 1) {
      const middle = (left + right) >>> 1;
      if (time < times[middle]) right = middle;
      else left = middle;
    }
    const layout = this.#layout,
      scratch = this.#scratch,
      size = layout.size;
    layout.read(values[left], scratch, 0);
    layout.read(values[right], scratch, size);
    for (let c = 0; c < size; c++) {
      const l = (left * size + c) * 2,
        r = (right * size + c) * 2;
      scratch[2 * size + c] = sampleBezierComponent(
        time,
        times[left],
        times[right],
        scratch[c],
        scratch[size + c],
        this.outHandles,
        l,
        this.inHandles,
        r,
      );
    }
    return layout.write(scratch, 2 * size, out) as T;
  }
  /** Copies the keys and handles, optionally changing the property path. */
  clone(path = this.path): BezierKeyframeTrack<T> {
    return this.#copy(this.#base.clone(path), this.inHandles, this.outHandles);
  }
  /** Scales and shifts both the keys and the handle time coordinates. */
  retime(scale: number, offset = 0): BezierKeyframeTrack<T> {
    const base = this.#base.retime(scale, offset);
    const retime = (handles: Float64Array) =>
      handles.map((v, i) => (i % 2 ? v : v * scale + offset));
    return this.#copy(base, retime(this.inHandles), retime(this.outHandles));
  }
  /** Copies the inclusive key range and its corresponding handles, keeping one key for an empty interval. */
  trim(start: number, end: number): BezierKeyframeTrack<T> {
    const base = this.#base.trim(start, end);
    const stride = this.#layout.size * 2,
      from = this.times.indexOf(base.startTime) * stride,
      to = from + base.keyframeCount * stride;
    return this.#copy(
      base,
      this.inHandles.subarray(from, to),
      this.outHandles.subarray(from, to),
    );
  }
  #copy(
    { path, adapter, times, values }: AnimationTrack<T>,
    inHandles: Float64Array,
    outHandles: Float64Array,
  ): BezierKeyframeTrack<T> {
    return new BezierKeyframeTrack({
      path,
      adapter,
      times,
      values,
      inHandles,
      outHandles,
    });
  }
}
