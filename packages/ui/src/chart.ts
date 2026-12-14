import { Panel, type PanelOptions } from "./panel.js";
import { requireFinite } from "./numbers.js";

/** Capacity is the number of samples retained by a waveform chart. */
export interface ChartOptions extends PanelOptions {
  capacity?: number;
}

/**
 * A bounded, equally spaced waveform (§119). The oldest point is index zero.
 * Skins can read samples directly or write normalized x,y pairs into a reusable buffer.
 */
export class Chart extends Panel {
  readonly #samples: Float64Array;
  #next = 0;
  #count = 0;
  constructor(options: ChartOptions = {}) {
    super(options);
    const capacity = options.capacity ?? 120;
    if (!Number.isSafeInteger(capacity) || capacity < 1)
      throw new RangeError("Chart capacity must be a positive integer");
    this.#samples = new Float64Array(capacity);
    if (options.interactive === undefined) this.interactive = false;
  }
  /** Number of retained samples. */
  get sampleCount(): number {
    return this.#count;
  }
  /** Append a measurement, evicting the oldest once full. */
  append(value: number): void {
    this.#samples[this.#next] = requireFinite("Chart", "sample", value);
    this.#next = (this.#next + 1) % this.#samples.length;
    this.#count = Math.min(this.#count + 1, this.#samples.length);
    this.notifyContentChange();
  }
  /** Retrieve one unscaled measurement in chronological order. */
  sample(index: number): number {
    if (!Number.isInteger(index) || index < 0 || index >= this.#count)
      throw new RangeError("Chart sample index out of range");
    return this.#samples[
      (this.#next + this.#samples.length - this.#count + index) %
        this.#samples.length
    ];
  }
  /** Forget the retained history without reallocating the ring. */
  clear(): void {
    this.#count = 0;
    this.#next = 0;
    this.notifyContentChange();
  }
  /**
   * Write pairs in [0,1] from left to right, clamping y to a fixed range.
   * A lone sample sits at x=0. Returns the number of points written.
   */
  writePoints(out: Float32Array, min: number, max: number): number {
    requireFinite("Chart", "min", min);
    requireFinite("Chart", "max", max);
    if (!(min < max) || !Number.isFinite(max - min))
      throw new RangeError("Chart requires an increasing finite range");
    if (out.length < this.#count * 2)
      throw new RangeError("Chart output is too small");
    for (let i = 0; i < this.#count; i++) {
      out[2 * i] = i / Math.max(this.#count - 1, 1);
      out[2 * i + 1] = Math.max(
        0,
        Math.min(1, (this.sample(i) - min) / (max - min)),
      );
    }
    return this.#count;
  }
}
