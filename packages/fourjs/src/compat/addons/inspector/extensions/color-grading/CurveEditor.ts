import { copyGradeCurves } from "../../../../../inspector-grade-curves.js";
import type {
  EditableGradeCurves,
  InspectorCurveChannel,
  InspectorGradeCurves,
} from "../../../../../inspector-grade-stages.js";
import { evaluateSpline } from "./LUTMath.js";

interface CurveCanvasLike {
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
  readonly domElement: CurveCanvasLike | null;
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
    } else {
      this.domElement = null;
    }
    this.render();
  }

  /** Selects the active curve channel (`rgb`, `red`, `green`, or `blue`). */
  setChannel(channel: InspectorCurveChannel): void {
    this.channel = channel;
    this.render();
  }

  /** Replaces and validates the curve control points via native `copyGradeCurves`. */
  setCurves(curves: InspectorGradeCurves): void {
    this.#curves = copyGradeCurves(curves);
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
