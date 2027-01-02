import { copyGradeCurves } from "../../../../../inspector-grade-curves.js";
import type {
  EditableGradeCurves,
  InspectorCurveChannel,
  InspectorGradeCurves,
} from "../../../../../inspector-grade-stages.js";
import { evaluateSpline } from "./LUTMath.js";
import {
  bindGradeCanvasInput,
  type GradeCanvasInput,
  type GradeCanvasKey,
} from "./GradeCanvasInput.js";

interface CurveCanvasLike extends GradeCanvasInput {
  width: number;
  height: number;
  className: string;
  getContext(kind: "2d"): {
    clearRect(x: number, y: number, w: number, h: number): void;
    beginPath(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    stroke(): void;
    strokeStyle: string;
    lineWidth: number;
  } | null;
}

type CurveCanvas = typeof globalThis extends {
  HTMLCanvasElement: { prototype: infer Canvas };
}
  ? Canvas
  : CurveCanvasLike;
const clampUnit = (value: number) => Math.min(1, Math.max(0, value));

interface CurveDocumentLike {
  createElement(tag: string): unknown;
}

/** Configuration options for {@link CurveEditor}. */
export interface CurveEditorOptions {
  width?: number;
  height?: number;
  document?: CurveDocumentLike;
  onChange?: (curves: EditableGradeCurves) => void;
}

const CHANNEL_COLORS: Record<InspectorCurveChannel, string> = {
  rgb: "#e6edf3",
  red: "#ff5c5c",
  green: "#4cd964",
  blue: "#4da3ff",
};

/** Interactive master/per-channel spline curve editor backed by native grade curve validation. */
export class CurveEditor {
  channel: InspectorCurveChannel = "rgb";
  #curves: EditableGradeCurves = copyGradeCurves();
  readonly domElement: CurveCanvas | null;
  private readonly disconnect?: () => void;
  private selected = -1;
  onChange: CurveEditorOptions["onChange"];

  constructor(options: CurveEditorOptions = {}) {
    this.onChange = options.onChange;
    const width = options.width ?? 220;
    const height = options.height ?? 140;
    const globalDoc = (globalThis as { document?: CurveDocumentLike }).document;
    const doc = options.document ?? globalDoc ?? null;
    if (doc) {
      const canvas = doc.createElement("canvas") as CurveCanvasLike;
      canvas.width = width;
      canvas.height = height;
      canvas.className = "lut3d-curve";
      this.domElement = canvas;
      this.disconnect = bindGradeCanvasInput(
        canvas,
        "Color grading curve",
        (x, y, start) => this.editPoint(clampUnit(x), clampUnit(1 - y), start),
        (event) => this.editKey(event),
      );
    } else {
      this.domElement = null;
    }
    this.render();
  }

  /** Selects the active curve channel (`rgb`, `red`, `green`, or `blue`). */
  setChannel(channel: InspectorCurveChannel): void {
    this.channel = channel;
    this.selected = -1;
    this.render();
  }

  /** Replaces and validates the curve control points via native `copyGradeCurves`. */
  setCurves(curves: InspectorGradeCurves): void {
    this.#curves = copyGradeCurves(curves);
    this.selected = -1;
    this.render();
  }

  /** Returns a defensive copy of all channel curves. */
  getCurves(): EditableGradeCurves {
    return copyGradeCurves(this.#curves);
  }

  /** Emits the current curve set to the registered `onChange` listener. */
  notifyChange(): void {
    this.onChange?.(this.getCurves());
  }

  private editPoint(x: number, y: number, start: boolean): void {
    const points = this.#curves[this.channel];
    // Only the canvas handlers call this method, so the canvas exists.
    const { width, height } = this.domElement!;
    if (start) {
      let distance = 10;
      this.selected = -1;
      for (const [index, point] of points.entries()) {
        const next = Math.hypot((x - point.x) * width, (y - point.y) * height);
        if (point.x === x) {
          this.selected = index;
          break;
        }
        if (next < distance) {
          this.selected = index;
          distance = next;
        }
      }
      if (this.selected < 0) {
        const index = points.findIndex((point) => x < point.x);
        this.selected = index < 0 ? points.length : index;
        points.splice(this.selected, 0, { x, y });
      }
    }
    const point = points[this.selected];
    if (!point) return;
    const before = points[this.selected - 1];
    const after = points[this.selected + 1];
    if (
      (before || point.x !== 0) &&
      (after || point.x !== 1) &&
      (!before || x > before.x) &&
      (!after || x < after.x)
    )
      point.x = x;
    point.y = y;
    this.render();
    this.notifyChange();
  }

  private editKey(event: GradeCanvasKey): void {
    const points = this.#curves[this.channel];
    if (this.selected < 0) this.selected = 0;
    const point = points[this.selected];
    if (!point) return;
    const step = event.shiftKey ? 0.1 : 0.02;
    if (event.key === "ArrowUp")
      this.editPoint(point.x, clampUnit(point.y + step), false);
    else if (event.key === "ArrowDown")
      this.editPoint(point.x, clampUnit(point.y - step), false);
    else if (event.key === "ArrowLeft")
      this.editPoint(clampUnit(point.x - step), point.y, false);
    else if (event.key === "ArrowRight")
      this.editPoint(clampUnit(point.x + step), point.y, false);
    else if (
      (event.key === "Delete" || event.key === "Backspace") &&
      this.selected > 0 &&
      this.selected < points.length - 1
    ) {
      points.splice(this.selected, 1);
      this.selected--;
      this.render();
      this.notifyChange();
    } else return;
    event.preventDefault();
  }

  /** Removes canvas input handlers. */
  dispose(): void {
    this.disconnect?.();
    this.onChange = undefined;
  }

  /** Renders the active channel spline onto the editor canvas when a 2D context is available. */
  render(): void {
    const ctx = this.domElement?.getContext("2d");
    if (!ctx || !this.domElement) return;
    const { width, height } = this.domElement;
    ctx.clearRect(0, 0, width, height);
    const points = this.#curves[this.channel];
    ctx.beginPath();
    const steps = 32;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const v = evaluateSpline(points, u);
      const x = u * width;
      const y = (1 - v) * height;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = CHANNEL_COLORS[this.channel];
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
