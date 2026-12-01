import { observeInspectorMethods } from "./inspector-methods.js";
import type { RenderStatistics } from "@fourjs/render";
import type { ParameterElement } from "./inspector-parameters.js";

/** One synchronous renderer operation and the submissions it issued. */
export interface TimelineCall {
  readonly method: string;
  /** Synchronous method nesting, omitted at the top level. */
  readonly depth?: number;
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

/** A visible call group in the timeline hierarchy or count table. */
export interface TimelineGroup {
  method: string;
  count: number;
  depth: number;
}

/** Groups adjacent matching calls by scope, or counts operations in descending frequency. */
export function groupTimelineCalls(
  frame: TimelineFrame,
  mode: "hierarchy" | "counts",
): TimelineGroup[] {
  if (mode === "counts") {
    const counts = new Map<string, number>();
    for (const { method } of frame.calls) {
      if (!method.startsWith("finish"))
        counts.set(method, (counts.get(method) ?? 0) + 1);
    }
    return [...counts]
      .map(([method, count]) => ({ method, count, depth: 0 }))
      .sort((a, b) => b.count - a.count);
  }
  const groups: TimelineGroup[] = [];
  let previous: TimelineCall | undefined,
    depth = 0;
  for (const call of frame.calls) {
    const begin = call.method.startsWith("begin"),
      finish = call.method.startsWith("finish");
    if (
      !begin &&
      !finish &&
      previous?.method === call.method &&
      previous.depth === call.depth &&
      previous.drawCalls === call.drawCalls &&
      previous.triangles === call.triangles &&
      previous.instances === call.instances
    ) {
      groups[groups.length - 1].count++;
    } else
      groups.push({
        method: call.method,
        count: 1,
        depth: Math.max(depth, call.depth ?? 0),
      });
    if (begin) depth++;
    if (finish) depth = Math.max(0, depth - 1);
    previous = call;
  }
  return groups;
}

/** Bounded renderer frame recording with DOM controls for playback and inspection. */
export class FrameTimelineInspector {
  readonly #frames: TimelineFrame[] = [];
  readonly #root: ParameterElement;
  readonly #record: ParameterElement;
  readonly #clear: ParameterElement;
  readonly #scrub: ParameterElement;
  readonly #detail: ParameterElement;
  readonly #mode: ParameterElement;
  readonly #observers = new Set<{ start(): void; stop(): void }>();
  #active: { id: number; fps: number; calls: TimelineCall[] } | null = null;
  #recording = false;
  #refreshQueued = false;
  #parent?: { frame: TimelineFrame; depth: number };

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
    this.#mode = element("select");
    this.#mode.setAttribute("aria-label", "Timeline view");
    for (const [value, label] of [
      ["raw", "Raw calls"],
      ["hierarchy", "Hierarchy"],
      ["counts", "Count"],
    ]) {
      const option = element("option");
      option.value = value;
      option.textContent = label;
      this.#mode.append(option);
    }
    this.#mode.value = "raw";
    this.#mode.addEventListener("change", this.#show);
    this.#record.textContent = "Record";
    this.#clear.textContent = "Clear";
    this.#scrub.setAttribute("type", "range");
    this.#scrub.setAttribute("aria-label", "Recorded frame");
    this.#scrub.setAttribute("min", "0");
    this.#scrub.setAttribute("max", "0");
    this.#record.addEventListener("click", this.#toggle);
    this.#clear.addEventListener("click", this.clear);
    this.#scrub.addEventListener("input", this.#show);
    this.#root.append(
      this.#record,
      this.#clear,
      this.#scrub,
      this.#detail,
      this.#mode,
    );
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
    if (!frame) {
      this.#detail.textContent = "";
      return;
    }
    const mode = this.#mode.value;
    this.#detail.textContent =
      mode === "counts" || mode === "hierarchy"
        ? groupTimelineCalls(frame, mode)
            .map((g) => "  ".repeat(g.depth) + g.method + " × " + g.count)
            .join("\n")
        : JSON.stringify(frame, null, 2);
  };

  /** Starts a fresh recording. */
  start(): void {
    try {
      for (const observer of this.#observers) observer.start();
    } catch (error) {
      this.stop();
      throw error;
    }
    this.clear();
    this.#recording = true;
    this.#record.textContent = "Stop";
  }
  /** Freezes the recording for inspection. */
  stop(): void {
    this.#recording = false;
    for (const observer of this.#observers) observer.stop();
    this.#record.textContent = "Record";
    this.#show();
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

  /** Observes normal calls on a renderer, backend or graphics context until unsubscribed or disposed. */
  observe<T extends object>(
    target: T,
    methods: readonly Extract<keyof T, string>[],
    renderer: { statistics?: RenderStatistics | null } = target as {
      statistics?: RenderStatistics | null;
    },
  ): () => void {
    const attach = () =>
      observeInspectorMethods(target, methods, (name, run) =>
        this.pass(name, renderer, run),
      );
    let release: (() => void) | undefined = attach();
    const observer = {
      start() {
        release ??= attach();
      },
      stop() {
        release?.();
        release = undefined;
      },
    };
    if (!this.#recording) observer.stop();
    this.#observers.add(observer);
    return () => {
      observer.stop();
      this.#observers.delete(observer);
    };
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
    const parent = this.#parent;
    const depth = parent?.frame === frame ? parent.depth + 1 : 0;
    this.#parent = { frame, depth };
    const call = {
      method,
      ...(depth ? { depth } : {}),
      drawCalls: null as number | null,
      triangles: null as number | null,
      instances: null as number | null,
    };
    frame.calls.push(call);
    try {
      const result = submit();
      if (stats && before) {
        call.drawCalls = stats.drawCalls - before.drawCalls;
        call.triangles = stats.triangles - before.triangles;
        call.instances = stats.instances - before.instances;
      }
      return result;
    } catch (error) {
      frame.calls.splice(frame.calls.indexOf(call), 1);
      throw error;
    } finally {
      this.#parent = parent;
      if (!this.#refreshQueued) {
        this.#refreshQueued = true;
        queueMicrotask(() => {
          this.#refreshQueued = false;
          this.#show();
        });
      }
    }
  }

  /** Exports the same ordered frames and calls shown in the panel. */
  exportJSON(): string {
    return JSON.stringify(this.#frames, null, 2);
  }

  /** Detaches all controls and releases snapshots. */
  dispose(): void {
    this.stop();
    this.clear();
    this.#observers.clear();
    this.#mode.removeEventListener("change", this.#show);
    this.#record.removeEventListener("click", this.#toggle);
    this.#clear.removeEventListener("click", this.clear);
    this.#scrub.removeEventListener("input", this.#show);
    this.#root.remove();
  }
}
