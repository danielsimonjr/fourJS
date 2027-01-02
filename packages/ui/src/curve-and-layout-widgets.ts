/**
 * Gradient, curve, and split-layout studio widgets for `@fourjs/ui`:
 * - {@link ColorRampEditor}: multi-stop RGBA color gradient editor with linear, smoothstep, and step interpolation
 * - {@link CurveSplineEditor}: piecewise cubic Hermite / linear / step 2D curve editor for animation & grading
 * - {@link ResizableSplitView}: keyboard-accessible resizable two-pane layout splitter with collapse support
 */

import type { SceneKeyEvent } from "@fourjs/input";
import { requireFinite, requireNonNegative } from "./numbers.js";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** RGBA color tuple with channels clamped to `[0, 1]`. */
export type RgbaColor = readonly [number, number, number, number];

/** Interpolation mode used between stops of a {@link ColorRampEditor}. */
export type ColorRampInterpolation = "linear" | "smooth" | "step";

/** Single stop inside a {@link ColorRampEditor}. */
export interface ColorRampStop {
  /** Unique stop identifier. */
  readonly id: string;
  /** Normalized stop position in `[0, 1]`. */
  position: number;
  /** RGBA color tuple in `[0, 1]`. */
  color: [number, number, number, number];
}

/** Initializer for a {@link ColorRampStop}. */
export interface ColorRampStopInit {
  /** Optional explicit stop identifier (auto-generated when omitted). */
  readonly id?: string;
  /** Normalized stop position in `[0, 1]`. */
  readonly position: number;
  /** RGBA color tuple in `[0, 1]`. */
  readonly color: RgbaColor;
}

/** Event payload emitted when stops or interpolation change on a {@link ColorRampEditor}. */
export interface ColorRampChangeEvent {
  /** Sorted snapshot of stops after the edit. */
  readonly stops: readonly ColorRampStop[];
  /** Currently selected stop identifier, if any. */
  readonly selectedStopId: string | null;
  /** Active gradient interpolation mode. */
  readonly interpolation: ColorRampInterpolation;
}

/** Configuration options for {@link ColorRampEditor}. */
export interface ColorRampEditorOptions extends UIWidgetOptions {
  /** Initial gradient stops (defaults to a 2-stop black-to-white ramp). */
  readonly stops?: readonly ColorRampStopInit[];
  /** Interpolation mode (`"linear"`, `"smooth"`, or `"step"`). Default `"linear"`. */
  readonly interpolation?: ColorRampInterpolation;
  /** Coarse keyboard position nudge step. Default `0.05`. */
  readonly step?: number;
  /** Fine (`Shift`) keyboard position nudge step. Default `0.01`. */
  readonly fineStep?: number;
  /** Optional callback invoked whenever stops or interpolation change. */
  readonly onChange?: (event: ColorRampChangeEvent) => void;
}

/** Segment interpolation mode of a {@link CurveSplinePoint}. */
export type CurveSplinePointMode = "linear" | "smooth" | "step";

/** Control point inside a {@link CurveSplineEditor}. */
export interface CurveSplinePoint {
  /** Unique point identifier. */
  readonly id: string;
  /** Horizontal domain coordinate. */
  x: number;
  /** Vertical value coordinate. */
  y: number;
  /** Incoming derivative slope for `"smooth"` Hermite interpolation. */
  inTangent: number;
  /** Outgoing derivative slope for `"smooth"` Hermite interpolation. */
  outTangent: number;
  /** Outgoing segment interpolation mode. */
  mode: CurveSplinePointMode;
}

/** Initializer for a {@link CurveSplinePoint}. */
export interface CurveSplinePointInit {
  /** Optional explicit point identifier. */
  readonly id?: string;
  /** Horizontal domain coordinate. */
  readonly x: number;
  /** Vertical value coordinate. */
  readonly y: number;
  /** Incoming tangent slope. Default `0`. */
  readonly inTangent?: number;
  /** Outgoing tangent slope. Default `0`. */
  readonly outTangent?: number;
  /** Outgoing segment mode. Default `"linear"`. */
  readonly mode?: CurveSplinePointMode;
}

/** Event payload emitted when control points change on a {@link CurveSplineEditor}. */
export interface CurveSplineChangeEvent {
  /** Sorted snapshot of control points after the edit. */
  readonly points: readonly CurveSplinePoint[];
  /** Currently selected point identifier, if any. */
  readonly selectedPointId: string | null;
}

/** Configuration options for {@link CurveSplineEditor}. */
export interface CurveSplineEditorOptions extends UIWidgetOptions {
  /** Initial control points (defaults to a linear `(0, 0) -> (1, 1)` curve). */
  readonly points?: readonly CurveSplinePointInit[];
  /** Minimum horizontal coordinate. Default `0`. */
  readonly minX?: number;
  /** Maximum horizontal coordinate. Default `1`. */
  readonly maxX?: number;
  /** Minimum vertical coordinate. Default `0`. */
  readonly minY?: number;
  /** Maximum vertical coordinate. Default `1`. */
  readonly maxY?: number;
  /** Coarse keyboard nudge step. Default `0.05`. */
  readonly step?: number;
  /** Fine (`Shift`) keyboard nudge step. Default `0.01`. */
  readonly fineStep?: number;
  /** Optional callback invoked whenever control points change. */
  readonly onChange?: (event: CurveSplineChangeEvent) => void;
}

/** Orientation of a {@link ResizableSplitView}. */
export type ResizableSplitViewOrientation = "horizontal" | "vertical";

/** Collapsed pane state of a {@link ResizableSplitView}. */
export type ResizableSplitViewCollapsed = "none" | "primary" | "secondary";

/** Computed layout rectangle in logical UI coordinates. */
export interface ResizableSplitViewRect {
  /** Left coordinate in layout units. */
  readonly x: number;
  /** Top coordinate in layout units. */
  readonly y: number;
  /** Rectangle width in layout units. */
  readonly width: number;
  /** Rectangle height in layout units. */
  readonly height: number;
}

/** Computed primary, splitter, and secondary layout rectangles for a {@link ResizableSplitView}. */
export interface ResizableSplitViewLayoutRects {
  /** Primary pane rectangle. */
  readonly primary: ResizableSplitViewRect;
  /** Draggable splitter bar rectangle. */
  readonly splitter: ResizableSplitViewRect;
  /** Secondary pane rectangle. */
  readonly secondary: ResizableSplitViewRect;
}

/** Event payload emitted when a {@link ResizableSplitView} ratio or collapse state changes. */
export interface ResizableSplitViewResizeEvent {
  /** Current normalized split ratio in `[minRatio, maxRatio]`. */
  readonly ratio: number;
  /** Current collapsed pane state. */
  readonly collapsed: ResizableSplitViewCollapsed;
}

/** Configuration options for {@link ResizableSplitView}. */
export interface ResizableSplitViewOptions extends UIWidgetOptions {
  /** Split axis (`"horizontal"` divides left/right; `"vertical"` divides top/bottom). Default `"horizontal"`. */
  readonly orientation?: ResizableSplitViewOrientation;
  /** Initial split ratio in `[0, 1]`. Default `0.5`. */
  readonly ratio?: number;
  /** Minimum allowed split ratio. Default `0.1`. */
  readonly minRatio?: number;
  /** Maximum allowed split ratio. Default `0.9`. */
  readonly maxRatio?: number;
  /** Thickness of the splitter handle in layout pixels. Default `6`. */
  readonly splitterSize?: number;
  /** Coarse keyboard ratio adjustment step. Default `0.05`. */
  readonly step?: number;
  /** Fine (`Shift`) keyboard ratio adjustment step. Default `0.01`. */
  readonly fineStep?: number;
  /** Optional callback invoked when the ratio or collapsed state changes. */
  readonly onResize?: (event: ResizableSplitViewResizeEvent) => void;
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cloneColor(color: RgbaColor): [number, number, number, number] {
  return [
    clampUnit(color[0]),
    clampUnit(color[1]),
    clampUnit(color[2]),
    clampUnit(color[3]),
  ];
}

class EditorEntryIds {
  readonly #used = new Set<string>();
  #next = 1;

  constructor(
    private readonly prefix: string,
    initial: readonly { readonly id?: string }[],
  ) {
    for (const { id } of initial) {
      if (id !== undefined) this.add(id);
    }
  }

  add(id?: string): string {
    if (id === undefined) {
      do {
        id = `${this.prefix}-${this.#next++}`;
      } while (this.#used.has(id));
    } else if (this.#used.has(id)) {
      throw new RangeError(`Duplicate editor entry id "${id}".`);
    }
    this.#used.add(id);
    return id;
  }

  remove(id: string): void {
    this.#used.delete(id);
  }
}

function canHandleKey(widget: UIWidget, event: SceneKeyEvent): boolean {
  return (
    event.target === widget &&
    !event.defaultPrevented &&
    widget.enabled &&
    !widget.disabled &&
    !widget.disposed
  );
}

function snapshotStop(stop: ColorRampStop): ColorRampStop {
  return { ...stop, color: cloneColor(stop.color) };
}

/** Multi-stop RGBA color gradient editor widget with linear, smoothstep, and step sampling. */
export class ColorRampEditor extends UIWidget {
  readonly #stops: ColorRampStop[] = [];
  #interpolation: ColorRampInterpolation;
  #selectedStopId: string | null = null;
  readonly #ids: EditorEntryIds;
  readonly #step: number;
  readonly #fineStep: number;
  readonly #onChange?: (event: ColorRampChangeEvent) => void;

  constructor(options: ColorRampEditorOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "slider",
        label: "Color ramp",
        ...options.accessibility,
      },
    });
    this.#interpolation = options.interpolation ?? "linear";
    this.#step = options.step ?? 0.05;
    this.#fineStep = options.fineStep ?? 0.01;
    this.#onChange = options.onChange;

    const initial =
      options.stops && options.stops.length >= 2
        ? options.stops
        : [
            { id: "stop-0", position: 0, color: [0, 0, 0, 1] as const },
            { id: "stop-1", position: 1, color: [1, 1, 1, 1] as const },
          ];
    this.#ids = new EditorEntryIds("stop", initial);
    for (const init of initial) {
      this.#stops.push({
        id: init.id ?? this.#ids.add(),
        position: clampUnit(init.position),
        color: cloneColor(init.color),
      });
    }
    this.#sortStops();
    this.#selectedStopId = this.#stops[0]?.id ?? null;
    this.#syncAria();
    this.addSubscription(
      this.on("keydown", (event) => this.handleKeyDown(event)),
    );
  }

  /** Read-only sorted gradient stops. */
  get stops(): readonly ColorRampStop[] {
    return this.#stops.map(snapshotStop);
  }

  /** Currently selected stop identifier. */
  get selectedStopId(): string | null {
    return this.#selectedStopId;
  }

  /** Active interpolation mode between adjacent stops. */
  get interpolation(): ColorRampInterpolation {
    return this.#interpolation;
  }

  set interpolation(value: ColorRampInterpolation) {
    this.#interpolation = value;
    this.#emitChange();
  }

  #sortStops(): void {
    this.#stops.sort((a, b) => a.position - b.position);
  }

  #syncAria(): void {
    const selected = this.#stops.find((s) => s.id === this.#selectedStopId);
    if (selected) {
      this.accessibility = {
        ...this.accessibility,
        description: `Stop ${selected.id} at ${Math.round(selected.position * 100)}%`,
      };
    }
  }

  #emitChange(): void {
    this.#syncAria();
    const payload: ColorRampChangeEvent = {
      stops: this.stops,
      selectedStopId: this.#selectedStopId,
      interpolation: this.#interpolation,
    };
    this.#onChange?.(payload);
  }

  /** Samples the gradient at normalized position `t` in `[0, 1]`. */
  sample(t: number): [number, number, number, number] {
    const pos = clampUnit(t);
    const first = this.#stops[0];
    const last = this.#stops[this.#stops.length - 1];
    if (pos <= first.position) return cloneColor(first.color);
    if (pos >= last.position) return cloneColor(last.color);
    for (let i = 0; i < this.#stops.length - 1; i++) {
      const a = this.#stops[i];
      const b = this.#stops[i + 1];
      if (pos >= a.position && pos < b.position) {
        if (this.#interpolation === "step" || b.position === a.position) {
          return cloneColor(a.color);
        }
        let u = (pos - a.position) / (b.position - a.position);
        if (this.#interpolation === "smooth") {
          u = u * u * (3 - 2 * u);
        }
        return [
          a.color[0] + (b.color[0] - a.color[0]) * u,
          a.color[1] + (b.color[1] - a.color[1]) * u,
          a.color[2] + (b.color[2] - a.color[2]) * u,
          a.color[3] + (b.color[3] - a.color[3]) * u,
        ];
      }
    }
    return cloneColor(last.color);
  }

  /** Adds a stop at `position`. Samples the ramp if no color is given. Rejects duplicate IDs. */
  addStop(position: number, color?: RgbaColor, id?: string): ColorRampStop {
    const pos = clampUnit(position);
    const nextColor = color ? cloneColor(color) : this.sample(pos);
    const stop: ColorRampStop = {
      id: this.#ids.add(id),
      position: pos,
      color: nextColor,
    };
    this.#stops.push(stop);
    this.#sortStops();
    this.#selectedStopId = stop.id;
    const snapshot = snapshotStop(stop);
    this.#emitChange();
    return snapshot;
  }

  /** Removes a stop by identifier while retaining at least two stops. */
  removeStop(id: string): boolean {
    if (this.#stops.length <= 2) return false;
    const idx = this.#stops.findIndex((s) => s.id === id);
    if (idx < 0) return false;
    this.#stops.splice(idx, 1);
    this.#ids.remove(id);
    if (this.#selectedStopId === id) {
      this.#selectedStopId = this.#stops[Math.max(0, idx - 1)].id;
    }
    this.#emitChange();
    return true;
  }

  /** Moves an existing stop to a new clamped `[0, 1]` position. */
  moveStop(id: string, position: number): boolean {
    const stop = this.#stops.find((s) => s.id === id);
    if (!stop) return false;
    stop.position = clampUnit(position);
    this.#sortStops();
    this.#emitChange();
    return true;
  }

  /** Updates the RGBA color of an existing stop. */
  setStopColor(id: string, color: RgbaColor): boolean {
    const stop = this.#stops.find((s) => s.id === id);
    if (!stop) return false;
    stop.color = cloneColor(color);
    this.#emitChange();
    return true;
  }

  /** Selects an existing stop by identifier. */
  selectStop(id: string): boolean {
    if (!this.#stops.some((s) => s.id === id)) return false;
    this.#selectedStopId = id;
    this.#syncAria();
    return true;
  }

  /** Handles keyboard nudging, stop selection cycling, and deletion. */
  handleKeyDown(event: SceneKeyEvent): boolean {
    if (!canHandleKey(this, event)) return false;
    const idx = this.#stops.findIndex((s) => s.id === this.#selectedStopId);
    const current = this.#stops[idx];
    const delta = event.modifiers.shift ? this.#fineStep : this.#step;
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        return this.moveStop(current.id, current.position + delta);
      case "ArrowLeft":
        event.preventDefault();
        return this.moveStop(current.id, current.position - delta);
      case "Home":
        event.preventDefault();
        return this.moveStop(current.id, 0);
      case "End":
        event.preventDefault();
        return this.moveStop(current.id, 1);
      case "PageUp":
        event.preventDefault();
        return this.selectStop(this.#stops[(idx + 1) % this.#stops.length].id);
      case "PageDown":
        event.preventDefault();
        return this.selectStop(
          this.#stops[(idx - 1 + this.#stops.length) % this.#stops.length].id,
        );
      case "Delete":
      case "Backspace":
        event.preventDefault();
        return this.removeStop(current.id);
      default:
        return false;
    }
  }
}

/** Piecewise cubic Hermite / linear / step 2D curve editor widget. */
export class CurveSplineEditor extends UIWidget {
  readonly #points: CurveSplinePoint[] = [];
  readonly #minX: number;
  readonly #maxX: number;
  readonly #minY: number;
  readonly #maxY: number;
  readonly #step: number;
  readonly #fineStep: number;
  #selectedPointId: string | null = null;
  readonly #ids: EditorEntryIds;
  readonly #onChange?: (event: CurveSplineChangeEvent) => void;

  constructor(options: CurveSplineEditorOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "application",
        label: "Curve editor",
        ...options.accessibility,
      },
    });
    this.#minX = options.minX ?? 0;
    this.#maxX = options.maxX ?? 1;
    this.#minY = options.minY ?? 0;
    this.#maxY = options.maxY ?? 1;
    this.#step = options.step ?? 0.05;
    this.#fineStep = options.fineStep ?? 0.01;
    this.#onChange = options.onChange;

    const initial =
      options.points && options.points.length >= 2
        ? options.points
        : [
            {
              id: "pt-0",
              x: this.#minX,
              y: this.#minY,
              mode: "linear" as const,
            },
            {
              id: "pt-1",
              x: this.#maxX,
              y: this.#maxY,
              mode: "linear" as const,
            },
          ];
    this.#ids = new EditorEntryIds("pt", initial);
    for (const init of initial) {
      this.#points.push({
        id: init.id ?? this.#ids.add(),
        x: clampRange(init.x, this.#minX, this.#maxX),
        y: clampRange(init.y, this.#minY, this.#maxY),
        inTangent: requireFinite(
          "CurveSplineEditor",
          "inTangent",
          init.inTangent ?? 0,
        ),
        outTangent: requireFinite(
          "CurveSplineEditor",
          "outTangent",
          init.outTangent ?? 0,
        ),
        mode: init.mode ?? "linear",
      });
    }
    this.#sortPoints();
    this.#selectedPointId = this.#points[0].id;
    this.addSubscription(
      this.on("keydown", (event) => this.handleKeyDown(event)),
    );
  }

  /** Read-only sorted curve control points. */
  get points(): readonly CurveSplinePoint[] {
    return this.#points.map((point) => ({ ...point }));
  }

  /** Currently selected control point identifier. */
  get selectedPointId(): string | null {
    return this.#selectedPointId;
  }

  #sortPoints(): void {
    this.#points.sort((a, b) => a.x - b.x);
  }

  #emitChange(): void {
    this.#onChange?.({
      points: this.points,
      selectedPointId: this.#selectedPointId,
    });
  }

  /** Evaluates the curve at domain coordinate `x`. */
  evaluate(x: number): number {
    const first = this.#points[0];
    const last = this.#points[this.#points.length - 1];
    if (x <= first.x) return first.y;
    if (x >= last.x) return last.y;
    for (let i = 0; i < this.#points.length - 1; i++) {
      const a = this.#points[i];
      const b = this.#points[i + 1];
      if (x >= a.x && x < b.x) {
        const dx = b.x - a.x;
        if (a.mode === "step" || dx <= 0) return a.y;
        const t = (x - a.x) / dx;
        if (a.mode === "linear") {
          return clampRange(a.y + (b.y - a.y) * t, this.#minY, this.#maxY);
        }
        const t2 = t * t;
        const t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1;
        const h10 = t3 - 2 * t2 + t;
        const h01 = -2 * t3 + 3 * t2;
        const h11 = t3 - t2;
        const y =
          h00 * a.y +
          h10 * dx * a.outTangent +
          h01 * b.y +
          h11 * dx * b.inTangent;
        return clampRange(y, this.#minY, this.#maxY);
      }
    }
    return last.y;
  }

  /** Uniformly samples `count` values across `[minX, maxX]` into a `Float32Array`. */
  sampleCurve(count: number): Float32Array {
    const n = Math.max(1, Math.floor(count));
    const out = new Float32Array(n);
    if (n === 1) {
      out[0] = this.evaluate(this.#minX);
      return out;
    }
    const span = this.#maxX - this.#minX;
    for (let i = 0; i < n; i++) {
      out[i] = this.evaluate(this.#minX + (span * i) / (n - 1));
    }
    return out;
  }

  /** Inserts and selects a new control point. Rejects duplicate IDs. */
  addPoint(
    x: number,
    y: number,
    mode: CurveSplinePointMode = "smooth",
    id?: string,
  ): CurveSplinePoint {
    const point: CurveSplinePoint = {
      id: this.#ids.add(id),
      x: clampRange(x, this.#minX, this.#maxX),
      y: clampRange(y, this.#minY, this.#maxY),
      inTangent: 0,
      outTangent: 0,
      mode,
    };
    this.#points.push(point);
    this.#sortPoints();
    this.#selectedPointId = point.id;
    const snapshot = { ...point };
    this.#emitChange();
    return snapshot;
  }

  /** Removes a control point while retaining at least two endpoints. */
  removePoint(id: string): boolean {
    if (this.#points.length <= 2) return false;
    const idx = this.#points.findIndex((p) => p.id === id);
    if (idx < 0) return false;
    this.#points.splice(idx, 1);
    this.#ids.remove(id);
    if (this.#selectedPointId === id) {
      this.#selectedPointId = this.#points[Math.max(0, idx - 1)].id;
    }
    this.#emitChange();
    return true;
  }

  /** Moves an existing control point within the configured domain/range bounds. */
  movePoint(id: string, x: number, y: number): boolean {
    const pt = this.#points.find((p) => p.id === id);
    if (!pt) return false;
    pt.x = clampRange(x, this.#minX, this.#maxX);
    pt.y = clampRange(y, this.#minY, this.#maxY);
    this.#sortPoints();
    this.#emitChange();
    return true;
  }

  /** Changes the outgoing segment interpolation mode for a point. */
  setPointMode(id: string, mode: CurveSplinePointMode): boolean {
    const pt = this.#points.find((p) => p.id === id);
    if (!pt) return false;
    pt.mode = mode;
    this.#emitChange();
    return true;
  }

  /** Sets explicit incoming and outgoing Hermite tangent slopes for a point. */
  setPointTangents(id: string, inTangent: number, outTangent: number): boolean {
    if (!Number.isFinite(inTangent) || !Number.isFinite(outTangent)) {
      return false;
    }
    const pt = this.#points.find((p) => p.id === id);
    if (!pt) return false;
    pt.inTangent = inTangent;
    pt.outTangent = outTangent;
    this.#emitChange();
    return true;
  }

  /** Selects a control point by identifier. */
  selectPoint(id: string): boolean {
    if (!this.#points.some((p) => p.id === id)) return false;
    this.#selectedPointId = id;
    return true;
  }

  /** Handles keyboard nudging, point cycling, domain snapping, and deletion. */
  handleKeyDown(event: SceneKeyEvent): boolean {
    if (!canHandleKey(this, event)) return false;
    const idx = this.#points.findIndex((p) => p.id === this.#selectedPointId);
    const pt = this.#points[idx];
    const delta = event.modifiers.shift ? this.#fineStep : this.#step;
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        return this.movePoint(pt.id, pt.x + delta, pt.y);
      case "ArrowLeft":
        event.preventDefault();
        return this.movePoint(pt.id, pt.x - delta, pt.y);
      case "ArrowUp":
        event.preventDefault();
        return this.movePoint(pt.id, pt.x, pt.y + delta);
      case "ArrowDown":
        event.preventDefault();
        return this.movePoint(pt.id, pt.x, pt.y - delta);
      case "Home":
        event.preventDefault();
        return this.movePoint(pt.id, this.#minX, pt.y);
      case "End":
        event.preventDefault();
        return this.movePoint(pt.id, this.#maxX, pt.y);
      case "PageUp":
        event.preventDefault();
        return this.selectPoint(
          this.#points[(idx + 1) % this.#points.length].id,
        );
      case "PageDown":
        event.preventDefault();
        return this.selectPoint(
          this.#points[(idx - 1 + this.#points.length) % this.#points.length]
            .id,
        );
      case "Delete":
      case "Backspace":
        event.preventDefault();
        return this.removePoint(pt.id);
      default:
        return false;
    }
  }
}

/** Resizable two-pane layout container with keyboard-accessible splitter and pane collapse. */
export class ResizableSplitView extends UIWidget {
  readonly #orientation: ResizableSplitViewOrientation;
  readonly #minRatio: number;
  readonly #maxRatio: number;
  readonly #splitterSize: number;
  readonly #step: number;
  readonly #fineStep: number;
  #ratio: number;
  #collapsed: ResizableSplitViewCollapsed = "none";
  readonly #onResize?: (event: ResizableSplitViewResizeEvent) => void;

  constructor(options: ResizableSplitViewOptions = {}) {
    const orientation = options.orientation ?? "horizontal";
    const name = "ResizableSplitView";
    const minRatio = clampUnit(
      requireFinite(name, "minRatio", options.minRatio ?? 0.1),
    );
    const maxRatio = clampRange(
      requireFinite(name, "maxRatio", options.maxRatio ?? 0.9),
      minRatio,
      1,
    );
    const ratio = clampRange(
      requireFinite(name, "ratio", options.ratio ?? 0.5),
      minRatio,
      maxRatio,
    );
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "separator",
        label: "Split pane",
        ...options.accessibility,
      },
    });
    this.#orientation = orientation;
    this.#minRatio = minRatio;
    this.#maxRatio = maxRatio;
    this.#ratio = ratio;
    this.#splitterSize = Math.max(
      0,
      requireFinite(name, "splitterSize", options.splitterSize ?? 6),
    );
    this.#step = requireFinite(name, "step", options.step ?? 0.05);
    this.#fineStep = requireFinite(name, "fineStep", options.fineStep ?? 0.01);
    this.#onResize = options.onResize;
    this.addSubscription(
      this.on("keydown", (event) => this.handleKeyDown(event)),
    );
  }

  /** Split axis orientation (`"horizontal"` or `"vertical"`). */
  get orientation(): ResizableSplitViewOrientation {
    return this.#orientation;
  }

  /** Current normalized split ratio. */
  get ratio(): number {
    return this.#ratio;
  }

  /** Current collapsed pane state (`"none"`, `"primary"`, or `"secondary"`). */
  get collapsed(): ResizableSplitViewCollapsed {
    return this.#collapsed;
  }

  #emitResize(): void {
    this.accessibility = {
      ...this.accessibility,
      description: `${Math.round(this.#ratio * 100)}% (${this.#collapsed})`,
    };
    this.#onResize?.({
      ratio: this.#ratio,
      collapsed: this.#collapsed,
    });
  }

  /** Sets the clamped split ratio and clears any collapsed state. */
  setRatio(ratio: number): void {
    requireFinite("ResizableSplitView", "ratio", ratio);
    this.#ratio = clampRange(ratio, this.#minRatio, this.#maxRatio);
    this.#collapsed = "none";
    this.#emitResize();
  }

  /** Updates split ratio from a pointer drag coordinate along the primary axis. */
  dragSplitterTo(offset: number, totalSize: number): boolean {
    if (!Number.isFinite(offset) || !Number.isFinite(totalSize)) return false;
    const available = totalSize - this.#splitterSize;
    if (available <= 0) return false;
    const centerOffset = offset - this.#splitterSize / 2;
    this.setRatio(clampRange(centerOffset, 0, available) / available);
    return true;
  }

  /** Toggles collapsing either the `"primary"` or `"secondary"` pane. */
  toggleCollapse(pane: "primary" | "secondary"): void {
    this.#collapsed = this.#collapsed === pane ? "none" : pane;
    this.#emitResize();
  }

  /** Computes exact `{ primary, splitter, secondary }` layout rectangles for the container size. */
  computePaneRects(
    totalWidth: number,
    totalHeight: number,
  ): ResizableSplitViewLayoutRects {
    requireNonNegative("ResizableSplitView", "totalWidth", totalWidth);
    requireNonNegative("ResizableSplitView", "totalHeight", totalHeight);
    const horizontal = this.#orientation === "horizontal";
    const total = horizontal ? totalWidth : totalHeight;
    const splitterSize = Math.min(total, this.#splitterSize);
    const available = total - splitterSize;
    const primarySize =
      this.#collapsed === "primary"
        ? 0
        : this.#collapsed === "secondary"
          ? available
          : available * this.#ratio;
    const secondarySize = Math.max(0, available - primarySize);

    if (horizontal) {
      return {
        primary: { x: 0, y: 0, width: primarySize, height: totalHeight },
        splitter: {
          x: primarySize,
          y: 0,
          width: splitterSize,
          height: totalHeight,
        },
        secondary: {
          x: primarySize + splitterSize,
          y: 0,
          width: secondarySize,
          height: totalHeight,
        },
      };
    }
    return {
      primary: { x: 0, y: 0, width: totalWidth, height: primarySize },
      splitter: {
        x: 0,
        y: primarySize,
        width: totalWidth,
        height: splitterSize,
      },
      secondary: {
        x: 0,
        y: primarySize + splitterSize,
        width: totalWidth,
        height: secondarySize,
      },
    };
  }

  /** Handles keyboard splitter adjustments (`Arrow*`, `Home`, `End`, `Enter`). */
  handleKeyDown(event: SceneKeyEvent): boolean {
    if (!canHandleKey(this, event)) return false;
    const delta = event.modifiers.shift ? this.#fineStep : this.#step;
    const incKey =
      this.#orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
    const decKey = this.#orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";
    if (event.key === incKey) {
      event.preventDefault();
      this.setRatio(this.#ratio + delta);
      return true;
    }
    if (event.key === decKey) {
      event.preventDefault();
      this.setRatio(this.#ratio - delta);
      return true;
    }
    if (event.key === "Home") {
      event.preventDefault();
      this.setRatio(this.#minRatio);
      return true;
    }
    if (event.key === "End") {
      event.preventDefault();
      this.setRatio(this.#maxRatio);
      return true;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      this.toggleCollapse("primary");
      return true;
    }
    return false;
  }
}
