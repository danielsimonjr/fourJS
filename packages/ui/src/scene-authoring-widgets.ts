/**
 * Scene-authoring and layout widgets for `@fourjs/ui`:
 * - {@link VectorInput}: multi-component numeric tuple control with linked uniform scaling and keyboard navigation
 * - {@link CurveEditorWidget}: interactive 2D piecewise-linear, step, and cubic Hermite curve editor
 * - {@link SplitPane}: resizable horizontal/vertical 2-pane divider with minimum bounds and collapsing
 */

import type { SceneKeyEvent } from "@fourjs/input";

import { requireFinite, requireNonNegative, resolveValue } from "./numbers.js";
import {
  UIWidget,
  type UIWidgetOptions,
  type WidgetAccessibilityValue,
} from "./widget.js";

/** Marks a key as used, so that no ancestor and no browser default acts on it. */
function consume(event: SceneKeyEvent): void {
  event.stopPropagation();
  event.preventDefault();
}

/** Construction options for {@link VectorInput}. */
export interface VectorInputOptions extends UIWidgetOptions {
  /** Initial component tuple (2D, 3D, or 4D). Default `[0, 0, 0]`. */
  value?: readonly number[];
  /** Display labels for each component. Defaults to `["X", "Y", "Z", "W"]` slice. */
  labels?: readonly string[];
  /** Minimum allowed value per component. Default `-Infinity`. */
  min?: number;
  /** Maximum allowed value per component. Default `+Infinity`. */
  max?: number;
  /** Step increment (`0` for continuous). Default `0`. */
  step?: number;
  /** Fixed decimal places for {@link VectorInput.formattedComponents}. Default `2`. */
  precision?: number;
  /** Optional unit suffix appended to formatted values. Default `""`. */
  unit?: string;
  /** Pointer scrub multiplier. Default `1`. */
  scrubSensitivity?: number;
  /** When true, editing one component proportionally scales all components. Default `false`. */
  linked?: boolean;
}

const DEFAULT_COMPONENT_LABELS = ["X", "Y", "Z", "W"] as const;

interface VectorScrub {
  index: number;
  position: number;
}

/**
 * Multi-component numeric tuple input for 3D transforms (position, rotation,
 * scale), UVs, and RGBA vectors.
 */
export class VectorInput extends UIWidget {
  readonly labels: readonly string[];
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly precision: number;
  readonly unit: string;
  readonly scrubSensitivity: number;
  linked: boolean;
  readonly #initial: readonly number[];
  #values: number[];
  #activeIndex = 0;
  #scrub: VectorScrub | undefined;

  constructor(options: VectorInputOptions = {}) {
    super({
      focusable: true,
      role: options.accessibility?.role ?? "group",
      ...options,
    });
    const raw = options.value ?? [0, 0, 0];
    if (raw.length === 0) {
      throw new RangeError(
        "VectorInput: value must contain at least one component.",
      );
    }
    const min = options.min ?? Number.NEGATIVE_INFINITY;
    const max = options.max ?? Number.POSITIVE_INFINITY;
    if (Number.isNaN(min) || Number.isNaN(max) || min > max) {
      throw new RangeError("VectorInput: min must be <= max.");
    }
    const step = requireNonNegative("VectorInput", "step", options.step ?? 0);
    const precision = options.precision ?? 2;
    if (!Number.isInteger(precision) || precision < 0 || precision > 12) {
      throw new RangeError(
        "VectorInput: precision must be an integer in [0, 12].",
      );
    }
    const scrubSensitivity = requireFinite(
      "VectorInput",
      "scrubSensitivity",
      options.scrubSensitivity ?? 1,
    );
    if (scrubSensitivity <= 0) {
      throw new RangeError("VectorInput: scrubSensitivity must be positive.");
    }
    const labels =
      options.labels ??
      raw.map((_, i) => DEFAULT_COMPONENT_LABELS[i] ?? `C${String(i)}`);
    if (labels.length !== raw.length) {
      throw new RangeError(
        "VectorInput: labels length must match value length.",
      );
    }

    this.labels = [...labels];
    this.min = min;
    this.max = max;
    this.step = step;
    this.precision = precision;
    this.unit = options.unit ?? "";
    this.scrubSensitivity = scrubSensitivity;
    this.linked = options.linked ?? false;
    this.#values = raw.map((v) =>
      resolveValue(requireFinite("VectorInput", "value", v), min, max, step),
    );
    this.#initial = [...this.#values];

    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Number of scalar components in this vector. */
  get dimensions(): number {
    return this.#values.length;
  }

  /** Index of the currently keyboard-focused component. */
  get activeIndex(): number {
    return this.#activeIndex;
  }

  /** Copy of the current numeric tuple. */
  get value(): number[] {
    return [...this.#values];
  }

  /** Formatted display strings for each component with optional unit suffix. */
  get formattedComponents(): string[] {
    return this.#values.map((v) => `${v.toFixed(this.precision)}${this.unit}`);
  }

  /** Replaces every component at once and emits `uivaluechange` if modified. */
  setValue(next: readonly number[]): void {
    if (next.length !== this.#values.length) {
      throw new RangeError("VectorInput: tuple length mismatch.");
    }
    const resolved = next.map((v) =>
      resolveValue(
        requireFinite("VectorInput", "value", v),
        this.min,
        this.max,
        this.step,
      ),
    );
    this.#commit(resolved);
  }

  /**
   * Updates a single component. When {@link linked} is true, it scales every
   * component by the same factor, and the bounds of all components limit that
   * factor. Each result then snaps to `step`.
   */
  setComponent(index: number, nextValue: number): void {
    this.#setComponent(index, nextValue, this.step);
  }

  #setComponent(
    index: number,
    nextValue: number,
    step: number,
    scrubbing = false,
  ): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.#values.length) {
      throw new RangeError("VectorInput: component index out of range.");
    }
    const target = resolveValue(
      requireFinite("VectorInput", "value", nextValue),
      this.min,
      this.max,
      step,
    );
    const updated = [...this.#values];
    if (this.linked) {
      const old = this.#values[index];
      if (Math.abs(old) > 1e-9) {
        let factor = target / old;
        for (const v of this.#values) {
          if (v === 0) continue;
          const a = this.min / v;
          const b = this.max / v;
          factor = clampRange(factor, Math.min(a, b), Math.max(a, b));
        }
        for (let i = 0; i < updated.length; i++) {
          updated[i] = resolveValue(
            this.#values[i] * factor,
            this.min,
            this.max,
            step,
          );
        }
      } else if (this.#values.every((value) => value === 0)) {
        updated.fill(target);
      } else {
        updated[index] = target;
      }
    } else {
      updated[index] = target;
    }
    this.#commit(
      updated,
      scrubbing
        ? {
            index,
            position:
              updated[index] === target
                ? clampRange(nextValue, this.min, this.max)
                : updated[index],
          }
        : undefined,
    );
  }

  /** Scrubs a component by a pointer delta in logical pixels. */
  scrubComponent(index: number, deltaPixels: number): void {
    requireFinite("VectorInput", "deltaPixels", deltaPixels);
    if (this.disabled || !this.enabled || this.disposed) return;
    const unitStep = this.step > 0 ? this.step : 0.1;
    const position =
      this.#scrub?.index === index ? this.#scrub.position : this.#values[index];
    this.#setComponent(
      index,
      position + deltaPixels * unitStep * this.scrubSensitivity,
      this.step,
      true,
    );
  }

  /** Restores all components to their initial construction values. */
  reset(): void {
    this.#commit([...this.#initial]);
  }

  #commit(next: number[], scrub?: VectorScrub): void {
    this.#scrub = scrub;
    let changedIndex = -1;
    for (let i = 0; i < next.length; i++) {
      if (next[i] !== this.#values[i]) {
        changedIndex = i;
        break;
      }
    }
    if (changedIndex < 0) return;
    const previous = this.#values[changedIndex];
    this.#values = next;
    this.notifyContentChange();
    if (this.listenerCount("uivaluechange") > 0) {
      this.emit("uivaluechange", {
        widget: this,
        previous,
        current: next[changedIndex],
      });
    }
  }

  #handleKey(event: SceneKeyEvent): void {
    if (event.modifiers.ctrl || event.modifiers.meta) return;
    // A key of a child control bubbles up to this widget.
    if (event.target !== this) return;
    if (this.disabled || !this.enabled || this.disposed) return;
    const base = this.step > 0 ? this.step : 0.1;
    const { shift, alt } = event.modifiers;
    const mult = shift ? 10 : alt ? 0.1 : 1;
    const delta = base * mult;
    // Alt moves on a grid that is ten times finer.
    const step = alt && !shift ? this.step * 0.1 : this.step;
    if (event.key === "ArrowLeft") {
      this.#activeIndex =
        (this.#activeIndex - 1 + this.#values.length) % this.#values.length;
      consume(event);
      this.notifyContentChange();
      return;
    }
    if (event.key === "ArrowRight") {
      this.#activeIndex = (this.#activeIndex + 1) % this.#values.length;
      consume(event);
      this.notifyContentChange();
      return;
    }
    if (event.key === "ArrowUp") {
      this.#setComponent(
        this.#activeIndex,
        this.#values[this.#activeIndex] + delta,
        step,
      );
      consume(event);
      return;
    }
    if (event.key === "ArrowDown") {
      this.#setComponent(
        this.#activeIndex,
        this.#values[this.#activeIndex] - delta,
        step,
      );
      consume(event);
      return;
    }
    if (event.key === "Home" && Number.isFinite(this.min)) {
      this.setComponent(this.#activeIndex, this.min);
      consume(event);
      return;
    }
    if (event.key === "End" && Number.isFinite(this.max)) {
      this.setComponent(this.#activeIndex, this.max);
      consume(event);
    }
  }
}

/** Interpolation mode for a curve segment starting at a control point. */
export type CurvePointMode = "linear" | "smooth" | "step";

/** Single keyframe control point on a {@link CurveEditorWidget}. */
export interface CurveControlPoint {
  x: number;
  y: number;
  mode: CurvePointMode;
  inTangent: number;
  outTangent: number;
}

/** Input descriptor for initializing or adding a curve control point. */
export interface CurveControlPointInit {
  x: number;
  y: number;
  mode?: CurvePointMode;
  inTangent?: number;
  outTangent?: number;
}

/** Construction options for {@link CurveEditorWidget}. */
export interface CurveEditorWidgetOptions extends UIWidgetOptions {
  /** Horizontal `[min, max]` domain. Default `[0, 1]`. */
  domainX?: readonly [number, number];
  /** Vertical `[min, max]` domain. Default `[0, 1]`. */
  domainY?: readonly [number, number];
  /** Initial control points (at least 2). Defaults to `(0,0) -> (1,1)`. */
  points?: readonly CurveControlPointInit[];
}

function clampRange(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

/**
 * Interactive 2D curve editor widget for animation easing, particle envelopes,
 * and color-grading curves.
 */
export class CurveEditorWidget extends UIWidget {
  readonly domainX: readonly [number, number];
  readonly domainY: readonly [number, number];
  #points: CurveControlPoint[];
  #selectedIndex = 0;
  #version = 0;

  constructor(options: CurveEditorWidgetOptions = {}) {
    super({
      focusable: true,
      role: options.accessibility?.role ?? "application",
      ...options,
    });
    const dx = options.domainX ?? [0, 1];
    const dy = options.domainY ?? [0, 1];
    if (dx[0] >= dx[1] || !Number.isFinite(dx[0]) || !Number.isFinite(dx[1])) {
      throw new RangeError(
        "CurveEditorWidget: domainX must satisfy min < max.",
      );
    }
    if (dy[0] >= dy[1] || !Number.isFinite(dy[0]) || !Number.isFinite(dy[1])) {
      throw new RangeError(
        "CurveEditorWidget: domainY must satisfy min < max.",
      );
    }
    this.domainX = [dx[0], dx[1]];
    this.domainY = [dy[0], dy[1]];
    const raw = options.points ?? [
      { x: dx[0], y: dy[0], mode: "linear" },
      { x: dx[1], y: dy[1], mode: "linear" },
    ];
    if (raw.length < 2) {
      throw new RangeError(
        "CurveEditorWidget: at least two points are required.",
      );
    }
    this.#points = raw
      .map((p) => ({
        x: clampRange(
          requireFinite("CurveEditorWidget", "x", p.x),
          dx[0],
          dx[1],
        ),
        y: clampRange(
          requireFinite("CurveEditorWidget", "y", p.y),
          dy[0],
          dy[1],
        ),
        mode: p.mode ?? "linear",
        inTangent: requireFinite(
          "CurveEditorWidget",
          "inTangent",
          p.inTangent ?? 0,
        ),
        outTangent: requireFinite(
          "CurveEditorWidget",
          "outTangent",
          p.outTangent ?? 0,
        ),
      }))
      .sort((a, b) => a.x - b.x);
    this.#points[0].x = dx[0];
    this.#points[this.#points.length - 1].x = dx[1];

    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Ordered snapshot of control points. */
  get points(): CurveControlPoint[] {
    return this.#points.map((p) => ({ ...p }));
  }

  /** Index of the currently selected control point. */
  get selectedIndex(): number {
    return this.#selectedIndex;
  }

  /** Selects a control point by index. */
  selectPoint(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.#points.length) {
      throw new RangeError("CurveEditorWidget: point index out of range.");
    }
    this.#selectedIndex = index;
    this.notifyContentChange();
  }

  /** Inserts a control point in sorted X order and selects it. */
  addPoint(init: CurveControlPointInit): number {
    const point: CurveControlPoint = {
      x: clampRange(
        requireFinite("CurveEditorWidget", "x", init.x),
        this.domainX[0],
        this.domainX[1],
      ),
      y: clampRange(
        requireFinite("CurveEditorWidget", "y", init.y),
        this.domainY[0],
        this.domainY[1],
      ),
      mode: init.mode ?? "linear",
      inTangent: requireFinite(
        "CurveEditorWidget",
        "inTangent",
        init.inTangent ?? 0,
      ),
      outTangent: requireFinite(
        "CurveEditorWidget",
        "outTangent",
        init.outTangent ?? 0,
      ),
    };
    let insertAt = this.#points.length;
    for (let i = 0; i < this.#points.length; i++) {
      if (point.x < this.#points[i].x) {
        insertAt = i;
        break;
      }
    }
    this.#points.splice(insertAt, 0, point);
    this.#selectedIndex = insertAt;
    this.#emitChange();
    return insertAt;
  }

  /** Removes an interior control point (endpoints stay pinned when only 2 remain). */
  removePoint(index: number): boolean {
    if (
      !Number.isInteger(index) ||
      this.#points.length <= 2 ||
      index <= 0 ||
      index >= this.#points.length - 1
    ) {
      return false;
    }
    this.#points.splice(index, 1);
    // Keep the same point selected when an earlier one goes away.
    if (index < this.#selectedIndex) this.#selectedIndex--;
    this.#emitChange();
    return true;
  }

  /** Moves a control point while keeping X order and pinning the first/last X endpoints. */
  movePoint(index: number, x: number, y: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.#points.length) {
      throw new RangeError("CurveEditorWidget: point index out of range.");
    }
    const nextY = clampRange(
      requireFinite("CurveEditorWidget", "y", y),
      this.domainY[0],
      this.domainY[1],
    );
    const pt = this.#points[index];
    let nextX = pt.x;
    if (index === 0) {
      nextX = this.domainX[0];
    } else if (index === this.#points.length - 1) {
      nextX = this.domainX[1];
    } else if (x !== pt.x) {
      const before = this.#points[index - 1].x;
      const after = this.#points[index + 1].x;
      const gap = Math.min(
        (this.domainX[1] - this.domainX[0]) * 1e-4,
        (after - before) / 2,
      );
      nextX = clampRange(
        requireFinite("CurveEditorWidget", "x", x),
        before + gap,
        after - gap,
      );
    }
    if (nextX === pt.x && nextY === pt.y) return;
    pt.x = nextX;
    pt.y = nextY;
    this.#emitChange();
  }

  /** Updates the interpolation mode of the segment starting at `index`. */
  setPointMode(index: number, mode: CurvePointMode): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.#points.length) {
      throw new RangeError("CurveEditorWidget: point index out of range.");
    }
    if (this.#points[index].mode === mode) return;
    this.#points[index].mode = mode;
    this.#emitChange();
  }

  /** Evaluates the curve at horizontal coordinate `x`. */
  evaluate(x: number): number {
    const pts = this.#points;
    if (x <= pts[0].x) return pts[0].y;
    const last = pts[pts.length - 1];
    if (x >= last.x) return last.y;
    let i = 0;
    // At a key, the segment that starts there applies.
    while (pts[i + 1].x <= x) i++;
    const a = pts[i];
    const b = pts[i + 1];
    if (a.mode === "step") return a.y;
    const dx = b.x - a.x;
    if (dx === 0) return b.y;
    const t = (x - a.x) / dx;
    if (a.mode === "linear") {
      return a.y + (b.y - a.y) * t;
    }
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    return clampRange(
      h00 * a.y + h10 * dx * a.outTangent + h01 * b.y + h11 * dx * b.inTangent,
      this.domainY[0],
      this.domainY[1],
    );
  }

  /** Samples `segments + 1` evenly spaced `[x, y]` points across `domainX`. */
  sample(segments: number): [number, number][] {
    if (!Number.isInteger(segments) || segments < 1) {
      throw new RangeError(
        "CurveEditorWidget: segments must be a positive integer.",
      );
    }
    const out: [number, number][] = [];
    const span = this.domainX[1] - this.domainX[0];
    for (let i = 0; i < segments; i++) {
      const x = this.domainX[0] + (span * i) / segments;
      out.push([x, this.evaluate(x)]);
    }
    out.push([this.domainX[1], this.evaluate(this.domainX[1])]);
    return out;
  }

  #emitChange(): void {
    const previous = this.#version;
    this.#version += 1;
    this.notifyContentChange();
    if (this.listenerCount("uivaluechange") > 0) {
      this.emit("uivaluechange", {
        widget: this,
        previous,
        current: this.#version,
      });
    }
  }

  #handleKey(event: SceneKeyEvent): void {
    if (event.modifiers.ctrl || event.modifiers.meta) return;
    // A key of a child control bubbles up to this widget.
    if (event.target !== this) return;
    if (this.disabled || !this.enabled || this.disposed) return;
    const pt = this.#points[this.#selectedIndex];
    const { shift, alt } = event.modifiers;
    const mult = shift ? 0.1 : alt ? 0.005 : 0.02;
    const stepX = (this.domainX[1] - this.domainX[0]) * mult;
    const stepY = (this.domainY[1] - this.domainY[0]) * mult;
    if (event.key === "[" || event.key === "PageDown") {
      this.selectPoint(
        (this.#selectedIndex - 1 + this.#points.length) % this.#points.length,
      );
      consume(event);
      return;
    }
    if (event.key === "]" || event.key === "PageUp") {
      this.selectPoint((this.#selectedIndex + 1) % this.#points.length);
      consume(event);
      return;
    }
    if (event.key === "ArrowLeft") {
      this.movePoint(this.#selectedIndex, pt.x - stepX, pt.y);
      consume(event);
      return;
    }
    if (event.key === "ArrowRight") {
      this.movePoint(this.#selectedIndex, pt.x + stepX, pt.y);
      consume(event);
      return;
    }
    if (event.key === "ArrowUp") {
      this.movePoint(this.#selectedIndex, pt.x, pt.y + stepY);
      consume(event);
      return;
    }
    if (event.key === "ArrowDown") {
      this.movePoint(this.#selectedIndex, pt.x, pt.y - stepY);
      consume(event);
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      this.removePoint(this.#selectedIndex);
      consume(event);
    }
  }
}

/** Orientation of a {@link SplitPane} divider. */
export type SplitOrientation = "horizontal" | "vertical";

/** Collapse state for a {@link SplitPane}. */
export type SplitCollapseState = "none" | "first" | "second";

/** Pixel rectangle produced by {@link SplitPane.computePanes}. */
export interface SplitPaneRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Resolved layout rectangles for both panes and the divider gutter. */
export interface SplitPaneLayout {
  readonly first: SplitPaneRect;
  readonly gutter: SplitPaneRect;
  readonly second: SplitPaneRect;
}

/** Construction options for {@link SplitPane}. */
export interface SplitPaneOptions extends UIWidgetOptions {
  /** Split axis (`"horizontal"` = left/right, `"vertical"` = top/bottom). Default `"horizontal"`. */
  orientation?: SplitOrientation;
  /** Initial split fraction in `[0, 1]`. Default `0.5`. */
  ratio?: number;
  /** Minimum logical pixel size of the first pane. Default `0`. */
  minFirst?: number;
  /** Minimum logical pixel size of the second pane. Default `0`. */
  minSecond?: number;
  /** Divider thickness in logical pixels. Default `6`. */
  gutterSize?: number;
  /** Whether panes may collapse to zero size. Default `true`. */
  collapsible?: boolean;
}

/**
 * Resizable 2-pane splitter widget with minimum size constraints, pane
 * collapsing, pointer divider dragging, and WAI-ARIA separator keyboard control.
 */
export class SplitPane extends UIWidget {
  readonly orientation: SplitOrientation;
  readonly minFirst: number;
  readonly minSecond: number;
  readonly gutterSize: number;
  readonly collapsible: boolean;
  #ratio: number;
  #collapsed: SplitCollapseState = "none";

  constructor(options: SplitPaneOptions = {}) {
    super({
      focusable: true,
      role: options.accessibility?.role ?? "separator",
      ...options,
    });
    const ratio = requireFinite("SplitPane", "ratio", options.ratio ?? 0.5);
    if (ratio < 0 || ratio > 1) {
      throw new RangeError("SplitPane: ratio must be in [0, 1].");
    }
    this.orientation = options.orientation ?? "horizontal";
    this.minFirst = requireNonNegative(
      "SplitPane",
      "minFirst",
      options.minFirst ?? 0,
    );
    this.minSecond = requireNonNegative(
      "SplitPane",
      "minSecond",
      options.minSecond ?? 0,
    );
    this.gutterSize = requireNonNegative(
      "SplitPane",
      "gutterSize",
      options.gutterSize ?? 6,
    );
    this.collapsible = options.collapsible ?? true;
    this.#ratio = ratio;

    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Split fraction in `[0, 1]`. */
  get ratio(): number {
    return this.#ratio;
  }

  set ratio(next: number) {
    const clamped = clampRange(requireFinite("SplitPane", "ratio", next), 0, 1);
    if (clamped === this.#ratio && this.#collapsed === "none") return;
    const previous = this.#ratio;
    this.#ratio = clamped;
    this.#collapsed = "none";
    this.notifyContentChange();
    if (clamped !== previous && this.listenerCount("uivaluechange") > 0) {
      this.emit("uivaluechange", {
        widget: this,
        previous,
        current: clamped,
      });
    }
  }

  /** The size of the first pane in percent, and the axis of the divider line. */
  override get accessibilityValue(): WidgetAccessibilityValue {
    return {
      min: 0,
      max: 100,
      now: this.#dividerPercent(),
      // A left/right split has a vertical divider.
      orientation:
        this.orientation === "horizontal" ? "vertical" : "horizontal",
    };
  }

  /** Updates the divider announcement when its measured position changes. */
  override setMeasuredSize(width: number, height: number): void {
    const previous = this.#dividerPercent();
    super.setMeasuredSize(width, height);
    if (this.#dividerPercent() !== previous) this.notifyAccessibility();
  }

  #measuredAvailable(): number {
    const size =
      this.orientation === "horizontal"
        ? this.measuredWidth
        : this.measuredHeight;
    return Math.max(0, size - this.gutterSize);
  }

  #dividerPercent(): number {
    return Math.round(this.#shownRatio(this.#measuredAvailable()) * 100);
  }

  #shownRatio(available: number, round = true): number {
    if (available > 0) return this.#firstPaneSize(available, round) / available;
    if (this.#collapsed === "first") return 0;
    if (this.#collapsed === "second") return 1;
    return this.#ratio;
  }

  #clampFirstSize(size: number, available: number): number {
    const min = Math.min(this.minFirst, available);
    return clampRange(size, min, Math.max(min, available - this.minSecond));
  }

  #firstPaneSize(available: number, round = true): number {
    if (this.#collapsed === "first") return 0;
    if (this.#collapsed === "second") return available;
    const size = available * this.#ratio;
    return this.#clampFirstSize(round ? Math.round(size) : size, available);
  }

  #adjustRatio(amount: number, available: number): void {
    const next = this.#shownRatio(available, false) + amount;
    this.ratio =
      available > 0
        ? this.#clampFirstSize(next * available, available) / available
        : next;
  }

  /** Which pane is currently collapsed (`"none"`, `"first"`, or `"second"`). */
  get collapsed(): SplitCollapseState {
    return this.#collapsed;
  }

  /** Toggles collapsing a pane (no-op when {@link collapsible} is false). */
  toggleCollapse(pane: "first" | "second"): void {
    if (!this.collapsible) return;
    this.#collapsed = this.#collapsed === pane ? "none" : pane;
    this.notifyContentChange();
  }

  /**
   * Adjusts the split ratio by a pointer drag delta along the split axis. The
   * drag starts at the position that {@link computePanes} shows. A drag away
   * from a collapsed pane opens it.
   */
  dragBy(deltaPixels: number, totalSize: number): void {
    requireFinite("SplitPane", "deltaPixels", deltaPixels);
    requireFinite("SplitPane", "totalSize", totalSize);
    if (this.disabled || !this.enabled || this.disposed) return;
    if (
      deltaPixels === 0 ||
      (this.#collapsed === "first" && deltaPixels < 0) ||
      (this.#collapsed === "second" && deltaPixels > 0)
    )
      return;
    const available = Math.max(1, totalSize - this.gutterSize);
    this.#adjustRatio(deltaPixels / available, available);
  }

  /** Computes pixel rectangles for the first pane, divider gutter, and second pane. */
  computePanes(width: number, height: number): SplitPaneLayout {
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    ) {
      throw new RangeError(
        "SplitPane: width and height must be positive finite numbers.",
      );
    }
    const horizontal = this.orientation === "horizontal";
    const total = horizontal ? width : height;
    const gutter = Math.min(this.gutterSize, total);
    const available = Math.max(0, total - gutter);
    const firstSize = this.#firstPaneSize(available);
    const secondSize = Math.max(0, available - firstSize);
    if (horizontal) {
      return {
        first: { x: 0, y: 0, width: firstSize, height },
        gutter: { x: firstSize, y: 0, width: gutter, height },
        second: { x: firstSize + gutter, y: 0, width: secondSize, height },
      };
    }
    return {
      first: { x: 0, y: 0, width, height: firstSize },
      gutter: { x: 0, y: firstSize, width, height: gutter },
      second: { x: 0, y: firstSize + gutter, width, height: secondSize },
    };
  }

  #handleKey(event: SceneKeyEvent): void {
    if (event.modifiers.ctrl || event.modifiers.meta) return;
    // A key of a child control bubbles up to this widget.
    if (event.target !== this) return;
    if (this.disabled || !this.enabled || this.disposed) return;
    const step = event.modifiers.shift ? 0.1 : 0.02;
    const decKey = this.orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";
    const incKey =
      this.orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
    if (event.key === decKey) {
      if (this.#collapsed !== "first") {
        this.#adjustRatio(-step, this.#measuredAvailable());
      }
      consume(event);
      return;
    }
    if (event.key === incKey) {
      if (this.#collapsed !== "second") {
        this.#adjustRatio(step, this.#measuredAvailable());
      }
      consume(event);
      return;
    }
    if (event.key === "Home") {
      this.ratio = 0;
      consume(event);
      return;
    }
    if (event.key === "End") {
      this.ratio = 1;
      consume(event);
      return;
    }
    if (event.key === "Enter" && this.collapsible) {
      this.toggleCollapse("first");
      consume(event);
    }
  }
}
