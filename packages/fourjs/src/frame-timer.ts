/** Subset of the Page Visibility API used by a frame timer. */
interface VisibilitySource {
  readonly hidden: boolean;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

/** Samples a monotonic host clock once per frame and exposes scaled durations in seconds. */
export class FrameTimer {
  #previous: number;
  #document?: VisibilitySource;
  #delta = 0;
  #elapsed = 0;

  /** Multiplier applied to future frame deltas. Zero pauses accumulation. */
  timeScale = 1;

  /** Accepts a monotonic millisecond clock in the same time domain as animation-frame timestamps. */
  constructor(private readonly now: () => number = () => performance.now()) {
    this.#previous = now();
  }

  /** Seconds accumulated during the last update. Reads never advance time. */
  get delta(): number {
    return this.#delta;
  }

  /** Sum of the scaled frame deltas in seconds. */
  get elapsed(): number {
    return this.#elapsed;
  }

  /** Samples the supplied animation-frame timestamp or the current host time. */
  update(timestampMs = this.now()): this {
    const current = Math.max(timestampMs, this.#previous);
    this.#delta = this.#document?.hidden
      ? 0
      : (current - this.#previous) * 0.001 * this.timeScale;
    this.#previous = current;
    this.#elapsed += this.#delta;
    return this;
  }

  /** Starts a fresh frame at the current host time while preserving accumulated time. */
  reset(): this {
    this.#previous = this.now();
    this.#delta = 0;
    return this;
  }

  /** Excludes time spent in a hidden document, including spans with no animation callbacks. */
  connect(document: VisibilitySource): this {
    this.disconnect();
    this.#document = document;
    document.addEventListener("visibilitychange", this.#visibility);
    return this.reset();
  }

  /** Removes visibility tracking and resumes sampling from the current time. */
  disconnect(): void {
    if (this.#document) {
      this.#document.removeEventListener("visibilitychange", this.#visibility);
      this.#document = undefined;
      this.reset();
    }
  }

  /** Releases the visibility listener. */
  dispose(): void {
    this.disconnect();
  }

  #visibility = (): void => {
    this.reset();
  };
}
