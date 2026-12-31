import {
  PackedKeyframeInterpolant,
  type PackedInterpolationOptions,
  type PackedSample,
  type SmoothTrackEnding,
} from "@fourjs/animation";
import {
  WrapAroundEnding,
  ZeroCurvatureEnding,
  ZeroSlopeEnding,
} from "./constants.js";

type Settings = {
  endingStart?: number;
  endingEnd?: number;
  inTangents?: ArrayLike<number>;
  outTangents?: ArrayLike<number>;
  [key: string]: unknown;
};

function storage(values: ArrayLike<number>, size: number): PackedSample {
  if (!Number.isSafeInteger(size) || size < 1 || size > values.length)
    throw new RangeError("Invalid sample size.");
  if (!ArrayBuffer.isView(values)) return new Array<number>(size);
  // Invoke the typed array intrinsic: Buffer.slice would alias the first sample.
  const buffer = Uint8Array.prototype.slice.call(values, 0, size);
  buffer.fill(0);
  return buffer;
}

/** Packed numeric sampler with reusable output and the r187 interval extension hooks. */
export class Interpolant extends PackedKeyframeInterpolant {
  protected static readonly curve?: PackedInterpolationOptions["mode"];
  declare result: PackedSample;
  settings: Settings | null = null;
  DefaultSettings_: Settings = {};
  _cachedIndex = 0;

  constructor(
    parameterPositions: ArrayLike<number>,
    sampleValues: ArrayLike<number>,
    sampleSize: number,
    resultBuffer?: PackedSample | null,
  ) {
    super(
      parameterPositions,
      sampleValues,
      sampleSize,
      { mode: new.target.curve ?? "linear" },
      resultBuffer ?? storage(sampleValues, sampleSize),
    );
  }
  get parameterPositions() {
    return this.times;
  }
  get sampleValues() {
    return this.values;
  }
  get valueSize() {
    return this.stride;
  }
  get resultBuffer() {
    return this.result;
  }
  set resultBuffer(buffer: PackedSample) {
    if (buffer.length < this.stride)
      throw new RangeError("Result buffer is too small.");
    this.result = buffer;
  }
  getSettings_() {
    return this.settings ?? this.DefaultSettings_;
  }
  copySampleValue_(index: number): PackedSample {
    return super.copySample(index);
  }
  override copySample(index: number) {
    return this.copySampleValue_(index);
  }
  /** Subclasses can cache interval data here. The built-in kernels read the current buffers directly. */
  intervalChanged_(_i1: number, _t0: number, _t1: number): void {}
  interpolate_(i1: number, t0: number, time: number, t1: number): PackedSample {
    if (!(this.constructor as typeof Interpolant).curve)
      throw new Error("An Interpolant subclass must implement interpolate_().");
    super.interpolate(i1 - 1, time, (time - t0) / (t1 - t0));
    return this.result;
  }
  protected override interpolate(left: number, time: number): void {
    const right = left + 1;
    if (this._cachedIndex !== right) {
      this._cachedIndex = right;
      this.intervalChanged_(right, this.times[left], this.times[right]);
    }
    this.interpolate_(right, this.times[left], time, this.times[right]);
  }
  override evaluate(time: number): PackedSample {
    // The compatibility hook sees the first key as the start of an interval.
    // Only times strictly below that key take the leading clamp.
    if (time < this.times[0]) this._cachedIndex = 0;
    else if (time >= this.times[this.times.length - 1])
      this._cachedIndex = this.times.length;
    else if (time === this.times[0]) {
      this.interpolate(0, time);
      return this.result;
    }
    return super.evaluate(time);
  }
}

/** Holds the left key until the next authored time. */
export class DiscreteInterpolant extends Interpolant {
  protected static override readonly curve = "step";
}

/** Component-wise linear interpolation over a packed number or vector. */
export class LinearInterpolant extends Interpolant {
  protected static override readonly curve = "linear";
}

/** Shortest-path spherical interpolation for each group of four xyzw components. */
export class QuaternionLinearInterpolant extends Interpolant {
  protected static override readonly curve = "quaternion";
}

function ending(value?: number): SmoothTrackEnding {
  return value === WrapAroundEnding
    ? "wrap"
    : value === ZeroSlopeEnding
      ? "flat"
      : "natural";
}

/** Smooth interpolation with independent endpoint conditions on nonuniform times. */
export class CubicInterpolant extends Interpolant {
  protected static override readonly curve = "smooth";
  override DefaultSettings_ = {
    endingStart: ZeroCurvatureEnding,
    endingEnd: ZeroCurvatureEnding,
  };
  override interpolate_(
    i1: number,
    t0: number,
    time: number,
    t1: number,
  ): PackedSample {
    const settings = this.getSettings_();
    this.options.start = ending(settings.endingStart);
    this.options.end = ending(settings.endingEnd);
    return super.interpolate_(i1, t0, time, t1);
  }
}

/** Independent time and value controls for each component, laid out in key order. */
export type BezierSettings = {
  inTangents: number[] | Float32Array | Float64Array;
  outTangents: number[] | Float32Array | Float64Array;
};

/** Evaluate packed cubic Bézier handles, falling back to linear sampling without handles. */
export class BezierInterpolant extends Interpolant {
  protected static override readonly curve = "bezier";
  override interpolate_(
    i1: number,
    t0: number,
    time: number,
    t1: number,
  ): PackedSample {
    const { inTangents, outTangents } = this.getSettings_();
    const count = 2 * this.values.length;
    if (
      (inTangents || outTangents) &&
      (inTangents?.length !== count || outTangents?.length !== count)
    )
      throw new RangeError(
        "Each Bézier component requires incoming and outgoing time/value pairs.",
      );
    this.options.inHandles = inTangents;
    this.options.outHandles = outTangents;
    return super.interpolate_(i1, t0, time, t1);
  }
}
