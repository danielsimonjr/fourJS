import { Quaternion } from "@fourjs/math";
import { sampleBezierComponent } from "./bezier-track.js";
import type { SmoothTrackEnding } from "./smooth-track.js";

/** Writable storage for one packed sample. Typed arrays preserve their normal conversion semantics. */
export type PackedSample = ArrayLike<number> & { [index: number]: number };

/** Reusable numeric interpolation for arbitrary component strides, with a cached interval for sequential playback. */
export abstract class PackedInterpolant {
  readonly result: PackedSample;
  #left = -1;
  constructor(
    readonly times: ArrayLike<number>,
    readonly values: ArrayLike<number>,
    readonly stride: number,
    result: PackedSample = new Float64Array(stride),
  ) {
    if (
      !Number.isSafeInteger(stride) ||
      stride < 1 ||
      !times.length ||
      values.length !== times.length * stride ||
      result.length < stride
    )
      throw new RangeError("Invalid packed interpolation dimensions.");
    for (let i = 0; i < times.length; i++)
      if (!Number.isFinite(times[i]) || (i && times[i] <= times[i - 1]))
        throw new RangeError(
          "Packed sample times must be finite and strictly increasing.",
        );
    this.result = result;
  }
  /** Copies an authored key into the reusable result buffer. */
  copySample(index: number): PackedSample {
    for (let i = 0; i < this.stride; i++)
      this.result[i] = this.values[index * this.stride + i];
    return this.result;
  }
  /** Samples at any time, clamping before and after the authored time domain. */
  evaluate(time: number): PackedSample {
    const times = this.times,
      last = times.length - 1;
    if (time <= times[0]) return this.copySample(0);
    if (time >= times[last]) return this.copySample(last);
    let left = this.#left;
    if (left < 0 || time < times[left] || time >= times[left + 1]) {
      let right = last;
      left = 0;
      while (right - left > 1) {
        const mid = (left + right) >>> 1;
        if (time < times[mid]) right = mid;
        else left = mid;
      }
      if (left !== this.#left) this.intervalChanged(left);
      this.#left = left;
    }
    this.interpolate(
      left,
      time,
      (time - times[left]) / (times[left + 1] - times[left]),
    );
    return this.result;
  }
  /** Receives the lower key index whenever sampling enters a different interval. */
  protected intervalChanged(_left: number): void {}
  /** Writes one interior sample to result. Alpha is relative to the selected interval. */
  protected abstract interpolate(
    left: number,
    time: number,
    alpha: number,
  ): void;
}

/** Packed numeric interpolation modes and per-key time/value Bézier handles. */
export interface PackedInterpolationOptions {
  mode: "step" | "linear" | "smooth" | "quaternion" | "bezier";
  start?: SmoothTrackEnding;
  end?: SmoothTrackEnding;
  inHandles?: ArrayLike<number>;
  outHandles?: ArrayLike<number>;
}

/** Samples numeric attributes, including several independent quaternion rotations per key. */
export class PackedKeyframeInterpolant extends PackedInterpolant {
  constructor(
    times: ArrayLike<number>,
    values: ArrayLike<number>,
    stride: number,
    readonly options: PackedInterpolationOptions,
    result?: PackedSample,
  ) {
    super(times, values, stride, result);
    if (options.mode === "quaternion" && stride % 4)
      throw new RangeError("Quaternion stride must be a multiple of four.");
    if (options.inHandles || options.outHandles) {
      if (
        options.inHandles?.length !== 2 * values.length ||
        options.outHandles?.length !== 2 * values.length
      )
        throw new RangeError(
          "Bézier handles require one time/value pair per component per key.",
        );
    }
  }
  protected override interpolate(
    left: number,
    time: number,
    alpha: number,
  ): void {
    const { values, stride, result, times, options } = this;
    const a = left * stride,
      b = a + stride;
    if (options.mode === "step") {
      this.copySample(left);
      return;
    }
    if (options.mode === "quaternion") {
      for (let c = 0; c < stride; c += 4)
        Quaternion.slerpFlat(result, c, values, a + c, values, b + c, alpha);
      return;
    }
    if (options.mode === "smooth") {
      this.smooth(left, alpha);
      return;
    }
    for (let c = 0; c < stride; c++) {
      result[c] =
        options.mode === "bezier" && options.inHandles && options.outHandles
          ? sampleBezierComponent(
              time,
              times[left],
              times[left + 1],
              values[a + c],
              values[b + c],
              options.outHandles,
              2 * (a + c),
              options.inHandles,
              2 * (b + c),
            )
          : (1 - alpha) * values[a + c] + alpha * values[b + c];
    }
  }
  private smooth(left: number, t: number): void {
    const { times, values, stride, result, options } = this,
      right = left + 1,
      last = times.length - 1;
    const span = times[right] - times[left];
    const prev = left > 0 ? left - 1 : last - 1,
      next = right < last ? right + 1 : 1;
    const t2 = t * t,
      t3 = t * t2;
    for (let c = 0; c < stride; c++) {
      const a = values[left * stride + c],
        b = values[right * stride + c],
        delta = b - a;
      const before =
        (span * (a - values[prev * stride + c])) /
        (times[prev + 1] - times[prev]);
      const after =
        (span * (values[next * stride + c] - b)) /
        (times[next] - times[next - 1]);
      const start =
        left > 0 || options.start === "wrap"
          ? (before + delta) * 0.5
          : options.start === "flat"
            ? 0
            : delta;
      // r187's final zero-slope ghost key repeats the final sample, producing half the final secant.
      const end =
        right < last || options.end === "wrap"
          ? (delta + after) * 0.5
          : options.end === "flat"
            ? 0.5 * delta
            : delta;
      result[c] =
        (2 * t3 - 3 * t2 + 1) * a +
        (t3 - 2 * t2 + t) * start +
        (-2 * t3 + 3 * t2) * b +
        (t3 - t2) * end;
    }
  }
}
