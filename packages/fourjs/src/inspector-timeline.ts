import type { RenderStatistics } from "@fourjs/render";
import type { ParameterElement } from "./inspector-parameters.js";

/** One synchronous renderer operation and the submissions it issued. */
export interface TimelineCall {
  readonly method: string;
  readonly drawCalls: number | null;
  readonly triangles: number | null;
  readonly instances: number | null;
}

/** Captured frame, with frame rate derived from elapsed wall-clock seconds. */
export interface TimelineFrame {
  readonly id: number;
  readonly fps: number;
  readonly calls: readonly TimelineCall[];
}

/** Bounded renderer frame recording with DOM controls for playback and inspection. */
export class FrameTimelineInspector {
  readonly #frames: TimelineFrame[] = [];
  readonly #root: ParameterElement;
  readonly #record: ParameterElement;
  readonly #clear: ParameterElement;
  readonly #scrub: ParameterElement;
  readonly #detail: ParameterElement;
  #active: { id: number; fps: number; calls: TimelineCall[] } | null = null;
  #recording = false;

  constructor(
    host: ParameterElement,
    readonly capacity = 500,
  ) {
    if (!Number.isSafeInteger(capacity) || capacity < 1)
      throw new RangeError("Frame capacity must be a positive integer.");
    const element = (tag: string) => host.ownerDocument.createElement(tag);
    this.#root = element("section");
    this.#record = element("button");
    this.#clear = element("button");
    this.#scrub = element("input");
    this.#detail = element("pre");
    this.#record.textContent = "Record";
    this.#clear.textContent = "Clear";
    this.#scrub.setAttribute("type", "range");
    this.#scrub.setAttribute("aria-label", "Recorded frame");
    this.#scrub.setAttribute("min", "0");
    this.#scrub.setAttribute("max", "0");
    this.#record.addEventListener("click", this.#toggle);
    this.#clear.addEventListener("click", this.clear);
    this.#scrub.addEventListener("input", this.#show);
    this.#root.append(this.#record, this.#clear, this.#scrub, this.#detail);
    host.append(this.#root);
  }

  /** Frames in chronological order, retained until cleared or evicted. */
  get frames(): readonly TimelineFrame[] {
    return this.#frames;
  }

  #toggle = () => {
    if (this.#recording) this.stop();
    else this.start();
  };
  #show = () => {
    const frame = this.#frames[Number(this.#scrub.value)];
    this.#detail.textContent = frame ? JSON.stringify(frame, null, 2) : "";
  };

  /** Starts a fresh recording. */
  start(): void {
    this.clear();
    this.#recording = true;
    this.#record.textContent = "Stop";
  }
  /** Freezes the recording for inspection. */
  stop(): void {
    this.#recording = false;
    this.#record.textContent = "Record";
  }

  /** Removes captured frames. */
  readonly clear = (): void => {
    this.#frames.length = 0;
    this.#active = null;
    this.#scrub.setAttribute("max", "0");
    this.#scrub.value = "0";
    this.#show();
  };

  /** Opens a new frame before submitting its renderer passes. */
  beginFrame(id: number, elapsedSeconds: number): void {
    if (!this.#recording) return;
    const fps = 1 / elapsedSeconds;
    this.#active = {
      id,
      fps: fps > 0 && Number.isFinite(fps) ? fps : 0,
      calls: [],
    };
    this.#frames.push(this.#active);
    if (this.#frames.length > this.capacity) this.#frames.shift();
    const last = String(this.#frames.length - 1);
    this.#scrub.setAttribute("max", last);
    this.#scrub.value = last;
    this.#show();
  }

  /** Runs a synchronous draw, effect or compute submission and snapshots its counter deltas. */
  pass<T>(
    method: string,
    renderer: { statistics?: RenderStatistics | null },
    submit: () => T,
  ): T {
    const frame = this.#active;
    if (!this.#recording || !frame) return submit();
    const stats = renderer.statistics;
    const before = stats && { ...stats };
    const result = submit();
    frame.calls.push({
      method,
      drawCalls: stats && before ? stats.drawCalls - before.drawCalls : null,
      triangles: stats && before ? stats.triangles - before.triangles : null,
      instances: stats && before ? stats.instances - before.instances : null,
    });
    this.#show();
    return result;
  }

  /** Exports the same ordered frames and calls shown in the panel. */
  exportJSON(): string {
    return JSON.stringify(this.#frames, null, 2);
  }

  /** Detaches all controls and releases snapshots. */
  dispose(): void {
    this.stop();
    this.clear();
    this.#record.removeEventListener("click", this.#toggle);
    this.#clear.removeEventListener("click", this.clear);
    this.#scrub.removeEventListener("input", this.#show);
    this.#root.remove();
  }
}
