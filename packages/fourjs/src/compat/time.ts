import { DEV } from "@fourjs/core";
import { warn } from "./console.js";
import { FrameTimer } from "../frame-timer.js";

function finite(value: number): number {
  if (!Number.isFinite(value))
    throw new RangeError("Expected a finite time or scale.");
  return value;
}

/** Frame-driven timer. Supply animation frame timestamps in milliseconds.
 * The native timer excludes hidden intervals and clamps backwards samples. */
export class Timer extends FrameTimer {
  /** Last scaled frame duration in seconds, without advancing time. */
  getDelta(): number {
    return this.delta;
  }
  /** Accumulated scaled time in seconds. */
  getElapsed(): number {
    return this.elapsed;
  }
  /** Current multiplier for subsequent updates. */
  getTimescale(): number {
    return this.timeScale;
  }
  /** Pause with zero or run in reverse with a negative scale. */
  setTimescale(value: number): this {
    this.timeScale = finite(value);
    return this;
  }
  /** Advance exactly once per frame. Repeated reads use this sample. */
  override update(timestamp?: number): this {
    return super.update(
      timestamp === undefined ? undefined : finite(timestamp),
    );
  }
}

/** Legacy stopwatch with read-driven updates and public millisecond timestamps.
 * @deprecated Use Timer to sample once per frame. */
export class Clock {
  startTime = 0;
  oldTime = 0;
  elapsedTime = 0;
  running = false;
  constructor(public autoStart = true) {
    if (DEV) warn("Clock is deprecated. Use Timer instead.");
  }
  /** Start a new measurement from zero elapsed seconds. */
  start(): void {
    this.startTime = this.oldTime = performance.now();
    this.elapsedTime = 0;
    this.running = true;
  }
  /** Finish the current interval and require an explicit start to resume. */
  stop(): void {
    this.getElapsedTime();
    this.running = false;
    this.autoStart = false;
  }
  /** Update and read total seconds since start. */
  getElapsedTime(): number {
    this.getDelta();
    return this.elapsedTime;
  }
  /** Read seconds since the last sample, starting on the first read if enabled. */
  getDelta(): number {
    if (!this.running) {
      if (this.autoStart) this.start();
      return 0;
    }
    const now = performance.now();
    const delta = (now - this.oldTime) / 1000;
    this.oldTime = now;
    this.elapsedTime += delta;
    return delta;
  }
}
