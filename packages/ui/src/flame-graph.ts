/**
 * Deterministic hierarchical frame-timing profiler flamegraph widget for
 * `@fourjs/ui`: flattens nested render/physics/script spans, computes self vs.
 * total time, supports subtree zoom, search highlighting, and per-category
 * self-time breakdown.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { Vector2 } from "@fourjs/math";
import { requireFinite, resolveRowHeight } from "./numbers.js";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Input profiler span tree node (all durations in caller-supplied milliseconds). */
export interface FlameGraphSample {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly startMs: number;
  readonly durationMs: number;
  readonly children?: readonly FlameGraphSample[];
}

/** Flattened visible flamegraph bar laid out in normalized `[0, 1]` X coordinates. */
export interface FlameGraphFrame {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly depth: number;
  readonly startMs: number;
  readonly durationMs: number;
  readonly selfMs: number;
  readonly percentOfTotal: number;
  readonly x0: number;
  readonly x1: number;
  readonly matched: boolean;
  readonly selected: boolean;
}

/** Serializable snapshot of {@link FlameGraphWidget} view state. */
export interface FlameGraphSnapshot {
  readonly totalDurationMs: number;
  readonly maxDepth: number;
  readonly zoomedFrameId: string | null;
  readonly selectedFrameId: string | null;
  readonly searchQuery: string;
}

/** Change reason emitted on {@link FlameGraphWidget}. */
export type FlameGraphChangeReason = "samples" | "zoom" | "select" | "search";

/** Event payload emitted when flamegraph state changes. */
export interface FlameGraphChangeEvent {
  readonly reason: FlameGraphChangeReason;
  readonly snapshot: FlameGraphSnapshot;
}

/** Configuration options for {@link FlameGraphWidget}. */
export interface FlameGraphWidgetOptions extends UIWidgetOptions {
  readonly rowHeight?: number;
  readonly onChange?: (event: FlameGraphChangeEvent) => void;
}

interface InternalFrame {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly depth: number;
  readonly startMs: number;
  readonly durationMs: number;
  readonly selfMs: number;
  readonly selfIntervals: readonly TimeInterval[];
  readonly index: number;
  /** Index after the last descendant in the depth-first frame list. */
  subtreeEnd: number;
}

type TimeInterval = readonly [start: number, end: number];

function sampleInterval(sample: FlameGraphSample): TimeInterval {
  const start = Math.max(
    0,
    requireFinite("FlameGraphWidget", "startMs", sample.startMs),
  );
  const duration = Math.max(
    0,
    requireFinite("FlameGraphWidget", "durationMs", sample.durationMs),
  );
  return [start, requireFinite("FlameGraphWidget", "endMs", start + duration)];
}

function selfIntervals(
  [start, end]: TimeInterval,
  children: readonly FlameGraphSample[],
): TimeInterval[] {
  const result: TimeInterval[] = [];
  let cursor = start;
  const covered = children.map(sampleInterval).sort(([a], [b]) => a - b);
  for (const [from, to] of covered) {
    const clippedStart = Math.max(cursor, from);
    const clippedEnd = Math.min(end, to);
    if (clippedEnd <= clippedStart) continue;
    if (cursor < clippedStart) result.push([cursor, clippedStart]);
    cursor = clippedEnd;
  }
  if (cursor < end) result.push([cursor, end]);
  return result;
}

function unionDuration(intervals: TimeInterval[]): number {
  intervals.sort(([a], [b]) => a - b);
  let end = 0;
  let duration = 0;
  for (const [start, nextEnd] of intervals) {
    if (nextEnd > end) {
      duration += nextEnd - Math.max(end, start);
      end = nextEnd;
    }
  }
  return duration;
}

/**
 * Retained-mode profiler flamegraph widget for visualizing render passes,
 * physics steps, and scripting frame budgets.
 */
export class FlameGraphWidget extends UIWidget {
  readonly #rowHeight: number;
  readonly #listeners = new Set<(event: FlameGraphChangeEvent) => void>();
  #frames: InternalFrame[] = [];
  #byId = new Map<string, InternalFrame>();
  #minStartMs = 0;
  #totalDurationMs = 0;
  #maxDepth = 0;
  #zoomedFrameId: string | null = null;
  #selectedFrameId: string | null = null;
  #searchQuery = "";

  constructor(options: FlameGraphWidgetOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: "Profiler Flame Graph",
      },
    });
    this.#rowHeight = resolveRowHeight(
      "FlameGraphWidget",
      options.rowHeight ?? 20,
    );
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }
    this.addSubscription(() => {
      this.#listeners.clear();
    });
  }

  /** Pixel height of a flame graph row. */
  get rowHeight(): number {
    return this.#rowHeight;
  }

  /** Elapsed time between the earliest start and latest end, in milliseconds. */
  get totalDurationMs(): number {
    return this.#totalDurationMs;
  }

  /** Maximum zero-based nesting depth in the loaded profile. */
  get maxDepth(): number {
    return this.#maxDepth;
  }

  /** Currently zoomed frame ID, or `null` for the full profile view. */
  get zoomedFrameId(): string | null {
    return this.#zoomedFrameId;
  }

  /** Currently selected frame ID, or `null`. */
  get selectedFrameId(): string | null {
    return this.#selectedFrameId;
  }

  /** Active case-insensitive search query. */
  get searchQuery(): string {
    return this.#searchQuery;
  }

  /** Subscribes to flamegraph updates. */
  subscribe(listener: (event: FlameGraphChangeEvent) => void): Unsubscribe {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Replaces the profiler sample tree and recomputes self/total spans. */
  setRootSamples(samples: readonly FlameGraphSample[]): void {
    const frames: InternalFrame[] = [];
    const byId = new Map<string, InternalFrame>();
    const active = new Set<FlameGraphSample>();
    const pending: Array<{
      node: FlameGraphSample;
      depth: number;
      exit?: InternalFrame;
    }> = [];
    let maxDepth = 0;
    let minStart = Infinity;
    let maxEnd = 0;
    for (let i = samples.length - 1; i >= 0; i--)
      pending.push({ node: samples[i], depth: 0 });
    while (pending.length > 0) {
      const { node, depth, exit } = pending.pop()!;
      if (exit) {
        active.delete(node);
        exit.subtreeEnd = frames.length;
        continue;
      }
      if (active.has(node))
        throw new RangeError("Flame graph samples contain a cycle");
      if (
        typeof node.id !== "string" ||
        typeof node.name !== "string" ||
        typeof node.category !== "string"
      ) {
        throw new TypeError(
          "Flame graph samples require string IDs, names and categories",
        );
      }
      if (byId.has(node.id))
        throw new RangeError(`Duplicate flame graph sample ID "${node.id}"`);
      const interval = sampleInterval(node);
      const [startMs, endMs] = interval;
      minStart = Math.min(minStart, startMs);
      maxEnd = Math.max(maxEnd, endMs);
      maxDepth = Math.max(maxDepth, depth);
      const children = node.children ?? [];
      const intervals = selfIntervals(interval, children);
      const frame: InternalFrame = {
        id: node.id,
        name: node.name,
        category: node.category,
        depth,
        startMs,
        durationMs: endMs - startMs,
        selfMs: intervals.reduce((time, [from, to]) => time + (to - from), 0),
        selfIntervals: intervals,
        index: frames.length,
        subtreeEnd: frames.length + 1,
      };
      frames.push(frame);
      byId.set(frame.id, frame);
      if (children.length > 0) {
        active.add(node);
        pending.push({ node, depth, exit: frame });
        for (let i = children.length - 1; i >= 0; i--) {
          pending.push({ node: children[i], depth: depth + 1 });
        }
      }
    }

    this.#frames = frames;
    this.#byId = byId;
    this.#maxDepth = maxDepth;
    this.#zoomedFrameId = null;
    this.#selectedFrameId = null;
    this.#minStartMs = frames.length ? minStart : 0;
    this.#totalDurationMs = frames.length ? maxEnd - minStart : 0;
    this.#emit("samples");
  }

  /** Zooms onto `frameId`: only the frame and its descendants stay visible. */
  zoomTo(frameId: string): void {
    if (!this.#byId.has(frameId) || this.#zoomedFrameId === frameId) return;
    this.#zoomedFrameId = frameId;
    this.#emit("zoom");
  }

  /** Resets zoom back to the full profile window. */
  resetZoom(): void {
    if (this.#zoomedFrameId === null) return;
    this.#zoomedFrameId = null;
    this.#emit("zoom");
  }

  /** Selects a frame by ID for inspection. */
  selectFrame(frameId: string | null): void {
    if (frameId !== null && !this.#byId.has(frameId)) return;
    if (this.#selectedFrameId === frameId) return;
    this.#selectedFrameId = frameId;
    this.#emit("select");
  }

  /** Highlights frames whose name or category matches `query` (case-insensitive). */
  setSearchQuery(query: string): void {
    const next = query.trim().toLowerCase();
    if (this.#searchQuery === next) return;
    this.#searchQuery = next;
    this.#emit("search");
  }

  /** Computes visible frames mapped onto normalized `[0, 1]` X intervals in the active zoom window. */
  getVisibleFrames(): readonly FlameGraphFrame[] {
    if (this.#frames.length === 0 || this.#totalDurationMs <= 0) return [];
    const zoomed =
      this.#zoomedFrameId === null
        ? undefined
        : this.#byId.get(this.#zoomedFrameId);
    const viewStart = zoomed ? zoomed.startMs : this.#minStartMs;
    const viewDuration = zoomed ? zoomed.durationMs : this.#totalDurationMs;
    if (viewDuration <= 0) return [];
    const viewEnd = viewStart + viewDuration;

    const result: FlameGraphFrame[] = [];
    const visible = zoomed
      ? this.#frames.slice(zoomed.index, zoomed.subtreeEnd)
      : this.#frames;
    for (const f of visible) {
      const endMs = f.startMs + f.durationMs;
      if (endMs <= viewStart || f.startMs >= viewEnd) continue;
      const x0 = Math.max(0, (f.startMs - viewStart) / viewDuration);
      const x1 = Math.min(1, (endMs - viewStart) / viewDuration);
      const matched = this.#matches(f);
      result.push({
        id: f.id,
        name: f.name,
        category: f.category,
        depth: f.depth,
        startMs: f.startMs,
        durationMs: f.durationMs,
        selfMs: f.selfMs,
        percentOfTotal: (f.durationMs / this.#totalDurationMs) * 100,
        x0,
        x1,
        matched,
        selected: this.#selectedFrameId === f.id,
      });
    }
    return result;
  }

  /** Returns elapsed self-time per category, counting simultaneous spans once per category. */
  getCategoryBreakdown(): ReadonlyMap<string, number> {
    const byCategory = new Map<string, TimeInterval[]>();
    for (const frame of this.#frames) {
      let intervals = byCategory.get(frame.category);
      if (!intervals) byCategory.set(frame.category, (intervals = []));
      for (const interval of frame.selfIntervals) intervals.push(interval);
    }
    return new Map(
      Array.from(byCategory, ([category, intervals]) => [
        category,
        unionDuration(intervals),
      ]),
    );
  }

  /** Returns the percentage of elapsed duration spent in matching frames' self intervals. */
  getMatchedPercent(): number {
    if (this.#totalDurationMs <= 0 || this.#searchQuery.length === 0) return 0;
    const matched: TimeInterval[] = [];
    for (const frame of this.#frames) {
      if (this.#matches(frame)) {
        for (const interval of frame.selfIntervals) matched.push(interval);
      }
    }
    return Math.min(
      100,
      (unionDuration(matched) / this.#totalDurationMs) * 100,
    );
  }

  /** Returns an immutable snapshot of the profiler view state. */
  getSnapshot(): FlameGraphSnapshot {
    return {
      totalDurationMs: this.#totalDurationMs,
      maxDepth: this.#maxDepth,
      zoomedFrameId: this.#zoomedFrameId,
      selectedFrameId: this.#selectedFrameId,
      searchQuery: this.#searchQuery,
    };
  }

  public override measureIntrinsic(out: Vector2): void {
    const rows = Math.max(3, this.#maxDepth + 1);
    out.set(420, rows * this.#rowHeight + 24);
  }

  #matches(frame: InternalFrame): boolean {
    return (
      this.#searchQuery !== "" &&
      (frame.name.toLowerCase().includes(this.#searchQuery) ||
        frame.category.toLowerCase().includes(this.#searchQuery))
    );
  }

  #emit(reason: FlameGraphChangeReason): void {
    this.notifyContentChange();
    const event: FlameGraphChangeEvent = {
      reason,
      snapshot: this.getSnapshot(),
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
