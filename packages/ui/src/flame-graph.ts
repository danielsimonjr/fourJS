/**
 * Deterministic hierarchical frame-timing profiler flamegraph widget for
 * `@fourjs/ui`: flattens nested render/physics/script spans, computes self vs.
 * total time, supports subtree zoom, search highlighting, and per-category
 * self-time breakdown.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { Vector2 } from "@fourjs/math";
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
  /** Index after the last descendant in the depth-first frame list. */
  subtreeEnd: number;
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
    this.#rowHeight = Math.max(12, Math.floor(options.rowHeight ?? 20));
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }
    this.addSubscription(() => {
      this.#listeners.clear();
    });
  }

  /** Total span duration across all root samples in milliseconds. */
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
    this.#frames = [];
    this.#byId = new Map();
    this.#maxDepth = 0;
    this.#zoomedFrameId = null;
    this.#selectedFrameId = null;

    let minStart = Number.POSITIVE_INFINITY;
    let maxEnd = Number.NEGATIVE_INFINITY;

    const visit = (node: FlameGraphSample, depth: number): void => {
      const startMs = Math.max(0, node.startMs);
      const durationMs = Math.max(0, node.durationMs);
      if (startMs < minStart) minStart = startMs;
      if (startMs + durationMs > maxEnd) maxEnd = startMs + durationMs;
      if (depth > this.#maxDepth) this.#maxDepth = depth;

      let childTotal = 0;
      const children = node.children ?? [];
      for (const child of children) {
        childTotal += Math.max(0, child.durationMs);
      }
      const selfMs = Math.max(0, durationMs - childTotal);
      const frame: InternalFrame = {
        id: node.id,
        name: node.name,
        category: node.category,
        depth,
        startMs,
        durationMs,
        selfMs,
        subtreeEnd: 0,
      };
      this.#frames.push(frame);
      this.#byId.set(frame.id, frame);
      for (const child of children) {
        visit(child, depth + 1);
      }
      frame.subtreeEnd = this.#frames.length;
    };

    for (const root of samples) {
      visit(root, 0);
    }

    if (this.#frames.length === 0) {
      this.#minStartMs = 0;
      this.#totalDurationMs = 0;
    } else {
      this.#minStartMs = minStart;
      this.#totalDurationMs = Math.max(0, maxEnd - minStart);
    }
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
    const zoomed = this.#zoomedFrameId
      ? (this.#byId.get(this.#zoomedFrameId) ?? null)
      : null;
    const viewStart = zoomed ? zoomed.startMs : this.#minStartMs;
    const viewDuration = zoomed ? zoomed.durationMs : this.#totalDurationMs;
    if (viewDuration <= 0) return [];
    const viewEnd = viewStart + viewDuration;

    const result: FlameGraphFrame[] = [];
    const visible = zoomed
      ? this.#frames.slice(this.#frames.indexOf(zoomed), zoomed.subtreeEnd)
      : this.#frames;
    for (const f of visible) {
      const endMs = f.startMs + f.durationMs;
      if (endMs <= viewStart || f.startMs >= viewEnd) continue;
      const x0 = Math.max(0, (f.startMs - viewStart) / viewDuration);
      const x1 = Math.min(1, (endMs - viewStart) / viewDuration);
      const matched =
        this.#searchQuery.length > 0 &&
        (f.name.toLowerCase().includes(this.#searchQuery) ||
          f.category.toLowerCase().includes(this.#searchQuery));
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

  /** Returns the total self-time in milliseconds summed per category across all frames. */
  getCategoryBreakdown(): ReadonlyMap<string, number> {
    const totals = new Map<string, number>();
    for (const f of this.#frames) {
      totals.set(f.category, (totals.get(f.category) ?? 0) + f.selfMs);
    }
    return totals;
  }

  /** Returns the percentage of total duration accounted for by frames matching {@link searchQuery}. */
  getMatchedPercent(): number {
    if (this.#totalDurationMs <= 0 || this.#searchQuery.length === 0) return 0;
    let matchedSelf = 0;
    for (const f of this.#frames) {
      if (
        f.name.toLowerCase().includes(this.#searchQuery) ||
        f.category.toLowerCase().includes(this.#searchQuery)
      ) {
        matchedSelf += f.selfMs;
      }
    }
    return (matchedSelf / this.#totalDurationMs) * 100;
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
