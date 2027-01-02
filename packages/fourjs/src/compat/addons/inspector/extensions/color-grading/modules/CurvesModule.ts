import type { ColorRGB } from "@fourjs/math";
import {
  copyGradeCurves,
  gradeCurveTransform,
} from "../../../../../../inspector-grade-curves.js";
import type { InspectorGradeCurves } from "../../../../../../inspector-grade-stages.js";
import { Module } from "./Module.js";

/** Master RGB and per-channel cubic Hermite spline curve grading module. */
export class CurvesModule extends Module {
  constructor(initial: { curves?: InspectorGradeCurves } = {}) {
    const defaults = { curves: copyGradeCurves() };
    super(
      "curves",
      "Curves",
      defaults,
      initial.curves ? { curves: copyGradeCurves(initial.curves) } : {},
    );
  }

  override applyPixel(rgb: [number, number, number]): [number, number, number] {
    const curves = copyGradeCurves(
      this.params.curves as InspectorGradeCurves | undefined,
    );
    const out: ColorRGB = [rgb[0], rgb[1], rgb[2]];
    gradeCurveTransform(curves)(out);
    return [out[0], out[1], out[2]];
  }

  override reset(): void {
    this.params = { curves: copyGradeCurves() };
    this.updateUI();
    this.onParamChange();
  }

  override updateUI(): void {
    super.updateUI();
  }
}
