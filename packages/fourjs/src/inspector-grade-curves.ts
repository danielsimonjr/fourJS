import type { ColorRGB } from "@fourjs/math";
import { ParameterInspector } from "./inspector-parameters.js";

import { mountCurveCanvas } from "./inspector-curve-canvas.js";
const channels = ["rgb", "red", "green", "blue"] as const;
export type InspectorCurveChannel = (typeof channels)[number];
/** Normalized input and output for a grading curve. Points are sorted by increasing input. */
export interface InspectorCurvePoint {
  readonly x: number;
  readonly y: number;
}
/** Optional master (rgb) and individual channel mappings. Missing and empty curves are identity. */
export type InspectorGradeCurves = Partial<
  Record<InspectorCurveChannel, readonly InspectorCurvePoint[]>
>;
export type EditableGradeCurves = Record<
  InspectorCurveChannel,
  { x: number; y: number }[]
>;

export function copyGradeCurves(
  input: InspectorGradeCurves = {},
): EditableGradeCurves {
  for (const channel of Object.keys(input))
    if (!channels.some((name) => name === channel))
      throw new RangeError("Unknown grade curve channel: " + channel);
  function points(channel: InspectorCurveChannel) {
    const source = input[channel];
    if (!source?.length)
      return [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ];
    let previous = -1;
    return source.map(({ x, y }) => {
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !(x >= 0 && x <= 1 && y >= 0 && y <= 1 && x > previous)
      )
        throw new RangeError(
          "Grade curve points must be normalized and have strictly increasing inputs.",
        );
      previous = x;
      return { x, y };
    });
  }
  return {
    rgb: points("rgb"),
    red: points("red"),
    green: points("green"),
    blue: points("blue"),
  };
}

// r187 uses endpoint secants and the mean of neighboring secants at each interior knot.
// Precompute the cubic coefficients once per edit, outside the size³ LUT traversal.
function compileCurve(points: readonly InspectorCurvePoint[]) {
  const slopes = points
    .slice(1)
    .map((p, i) => (p.y - points[i].y) / (p.x - points[i].x));
  const segments = slopes.map((slope, i) => {
    const p = points[i],
      next = points[i + 1],
      h = next.x - p.x,
      dy = next.y - p.y;
    const start = h * (i === 0 ? slope : (slopes[i - 1] + slope) / 2);
    const end =
      h * (i + 1 === slopes.length ? slope : (slope + slopes[i + 1]) / 2);
    return {
      x: p.x,
      y: p.y,
      h,
      start,
      quadratic: 3 * dy - 2 * start - end,
      cubic: start + end - 2 * dy,
    };
  });
  return (value: number) => {
    if (value <= points[0].x) return points[0].y;
    const last = points[points.length - 1];
    if (value >= last.x) return last.y;
    // Upper knot belongs to the segment on its left, including r187's near-zero span case.
    let lo = 0,
      hi = segments.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (points[mid + 1].x < value) lo = mid + 1;
      else hi = mid;
    }
    const s = segments[lo];
    if (s.h <= 1e-5) return s.y;
    const t = (value - s.x) / s.h;
    return Math.max(
      0,
      Math.min(1, s.y + t * (s.start + t * (s.quadratic + t * s.cubic))),
    );
  };
}
export function gradeCurveTransform(curves: EditableGradeCurves) {
  const master = compileCurve(curves.rgb),
    rgb = [
      compileCurve(curves.red),
      compileCurve(curves.green),
      compileCurve(curves.blue),
    ];
  return (color: ColorRGB) => {
    for (let i = 0; i < 3; i++) color[i] = rgb[i](master(color[i]));
  };
}

// A point's numeric input and output are editable independently. Rebuild only when the channel
// or point count changes so sliders retain their active listeners throughout a drag.
export function addGradeCurveControls(
  panel: ParameterInspector,
  curves: EditableGradeCurves,
  channel: InspectorCurveChannel,
  select: (channel: InspectorCurveChannel) => void,
  write: (points: EditableGradeCurves[InspectorCurveChannel]) => void,
) {
  panel.addChoice(
    "Curve channel",
    new Map([
      ["Master RGB", "rgb"],
      ["Red", "red"],
      ["Green", "green"],
      ["Blue", "blue"],
    ] as const),
    () => channel,
    select,
  );
  panel.addCustom((host) => {
    let points = curves[channel];
    let fields: ParameterInspector;
    const update = (next: typeof points) => {
      write(next);
      const resized = next.length !== points.length;
      points = next;
      if (resized) buildFields();
      else fields.refresh();
      plot?.draw();
    };
    const plot = mountCurveCanvas(
      host,
      channel,
      () => points,
      compileCurve,
      update,
    );
    function buildFields() {
      fields?.dispose();
      fields = new ParameterInspector(host, "Control points");
      const range = { min: 0, max: 1, step: 0.001 };
      points.forEach((_, i) => {
        fields.addNumber(
          "Input " + (i + 1),
          () => points[i].x,
          (x) => {
            if (x > (points[i - 1]?.x ?? -1) && x < (points[i + 1]?.x ?? 2))
              update(points.map((p, j) => (i === j ? { ...p, x } : p)));
          },
          range,
        );
        fields.addNumber(
          "Output " + (i + 1),
          () => points[i].y,
          (y) => update(points.map((p, j) => (i === j ? { ...p, y } : p))),
          range,
        );
        if (i > 0 && i < points.length - 1)
          fields.addAction("Remove point " + (i + 1), () =>
            update(points.filter((_, j) => i !== j)),
          );
      });
      fields.addAction("Add point", () => {
        const boundaries = [0, ...points.map((p) => p.x), 1];
        let widest = 0;
        for (let i = 1; i < boundaries.length - 1; i++)
          if (
            boundaries[i + 1] - boundaries[i] >
            boundaries[widest + 1] - boundaries[widest]
          )
            widest = i;
        const x = (boundaries[widest] + boundaries[widest + 1]) / 2;
        update([
          ...points.slice(0, widest),
          { x, y: compileCurve(points)(x) },
          ...points.slice(widest),
        ]);
      });
    }
    buildFields();
    return () => {
      plot?.dispose();
      fields.dispose();
    };
  });
}
