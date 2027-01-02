import { parseCubeLut, sampleCubeLut } from "@fourjs/assets";
import { hsvToRGB, rgbToHSV, type ColorRGB } from "@fourjs/math";
import { gradeCube } from "../../../../../inspector-grade-export.js";
import {
  copyGradeCurves,
  gradeCurveTransform,
} from "../../../../../inspector-grade-curves.js";
import {
  INSPECTOR_GRADE_PRESETS,
  presetStages,
} from "../../../../../inspector-grade-presets.js";
import type {
  InspectorCurvePoint,
  InspectorGradeCurves,
  InspectorGradeStage,
} from "../../../../../inspector-grade-stages.js";

/** RGB and master offsets for a lift/gamma/gain/offset wheel. */
export interface ColorWheelParams {
  r: number;
  g: number;
  b: number;
  master: number;
}

/** Full parameter bag accepted by {@link applyColorTransform} and {@link generate3DLUTData}. */
export interface ColorGradingParams {
  temperature: number;
  tint: number;
  exposure: number;
  brightness: number;
  contrast: number;
  pivot: number;
  hue: number;
  saturation: number;
  vibrance: number;
  lift: ColorWheelParams;
  gamma: ColorWheelParams;
  gain: ColorWheelParams;
  offset: ColorWheelParams;
  curves: InspectorGradeCurves;
  weight: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function wheelDefault(): ColorWheelParams {
  return { r: 0, g: 0, b: 0, master: 0 };
}

/** Creates the default identity color grading parameter record. */
export function createDefaultParams(): ColorGradingParams {
  return {
    temperature: 0,
    tint: 0,
    exposure: 0,
    brightness: 0,
    contrast: 1,
    pivot: 0.5,
    hue: 0,
    saturation: 1,
    vibrance: 0,
    lift: wheelDefault(),
    gamma: wheelDefault(),
    gain: wheelDefault(),
    offset: wheelDefault(),
    curves: copyGradeCurves(),
    weight: 1,
  };
}

function stagesToPresetParams(
  stages: readonly InspectorGradeStage[],
): ColorGradingParams {
  const params = createDefaultParams();
  for (const stage of stages) {
    const p = stage.params ?? {};
    if (stage.kind === "whiteBalance") {
      params.temperature = p.temperature ?? 0;
      params.tint = p.tint ?? 0;
    } else if (stage.kind === "exposure") {
      params.exposure = p.exposure ?? 0;
    } else if (stage.kind === "brightness") {
      params.brightness = p.brightness ?? 0;
    } else if (stage.kind === "contrast") {
      params.contrast = p.contrast ?? 1;
      params.pivot = p.pivot ?? 0.5;
    } else if (stage.kind === "hue") {
      params.hue = p.hue ?? 0;
    } else if (stage.kind === "saturation") {
      params.saturation = p.saturation ?? 1;
    } else if (stage.kind === "vibrance") {
      params.vibrance = p.vibrance ?? 0;
    } else if (stage.kind === "curves" && stage.curves) {
      params.curves = copyGradeCurves(stage.curves);
    } else if (
      stage.kind === "lift" ||
      stage.kind === "gamma" ||
      stage.kind === "gain" ||
      stage.kind === "offset"
    ) {
      params[stage.kind] = {
        r: p.red ?? 0,
        g: p.green ?? 0,
        b: p.blue ?? 0,
        master: p.master ?? 0,
      };
    }
  }
  return params;
}

/** Built-in color grading presets backed by native fourJS inspector presets. */
export const LUT_PRESETS: Readonly<Record<string, ColorGradingParams>> =
  Object.freeze(
    Object.fromEntries(
      INSPECTOR_GRADE_PRESETS.map((name) => [
        name,
        stagesToPresetParams(presetStages(name)),
      ]),
    ),
  );

/** Converts an RGB triple in [0, 1] to HSV [h, s, v] via `@fourjs/math`. */
export function rgbToHsv(
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const out: ColorRGB = [r, g, b];
  rgbToHSV(out, out);
  return [out[0], out[1], out[2]];
}

/** Converts an HSV triple to RGB [r, g, b] via `@fourjs/math`. */
export function hsvToRgb(
  h: number,
  s: number,
  v: number,
): [number, number, number] {
  const out: ColorRGB = [h, s, v];
  hsvToRGB(out, out);
  return [out[0], out[1], out[2]];
}

/** Evaluates a piecewise cubic Hermite grading curve at normalized input `x`. */
export function evaluateSpline(
  points: readonly InspectorCurvePoint[],
  x: number,
): number {
  if (!points || points.length === 0) return clamp01(x);
  if (points.length === 1) return clamp01(points[0].y);
  const transform = gradeCurveTransform(copyGradeCurves({ rgb: points }));
  const rgb: ColorRGB = [clamp01(x), 0, 0];
  transform(rgb);
  return rgb[0];
}

function applyWheel(
  c: ColorRGB,
  kind: "lift" | "gamma" | "gain" | "offset",
  wheel: ColorWheelParams,
): void {
  const weights: [number, number, number] = [
    wheel.r + wheel.master,
    wheel.g + wheel.master,
    wheel.b + wheel.master,
  ];
  for (let i = 0; i < 3; i++) {
    const w = weights[i];
    if (w === 0) continue;
    if (kind === "lift") c[i] += w * (1 - clamp01(c[i]));
    else if (kind === "gamma") c[i] = c[i] > 0 ? c[i] ** (2 ** -w) : c[i];
    else if (kind === "gain") c[i] *= Math.max(0, 1 + w);
    else c[i] += w;
  }
}

/** Applies the full color grading parameter stack to an RGB triple. */
export function applyColorTransform(
  color: readonly [number, number, number] | Float32Array,
  params: Partial<ColorGradingParams> = {},
): [number, number, number] {
  const p = { ...createDefaultParams(), ...params };
  const input: ColorRGB = [color[0] ?? 0, color[1] ?? 0, color[2] ?? 0];
  const c: ColorRGB = [...input];
  const weight = clamp01(p.weight);
  if (weight === 0) return input;

  if (p.temperature !== 0 || p.tint !== 0) {
    c[0] += p.temperature / 1000;
    c[1] -= p.tint / 1000;
    c[2] -= p.temperature / 1000;
  }
  if (p.exposure !== 0) {
    const factor = 2 ** p.exposure;
    c[0] *= factor;
    c[1] *= factor;
    c[2] *= factor;
  }
  if (p.brightness !== 0) {
    c[0] += p.brightness;
    c[1] += p.brightness;
    c[2] += p.brightness;
  }
  if (p.contrast !== 1) {
    const bias = p.pivot * (1 - p.contrast);
    c[0] = c[0] * p.contrast + bias;
    c[1] = c[1] * p.contrast + bias;
    c[2] = c[2] * p.contrast + bias;
  }

  applyWheel(c, "lift", p.lift);
  applyWheel(c, "gamma", p.gamma);
  applyWheel(c, "gain", p.gain);
  applyWheel(c, "offset", p.offset);

  if (p.curves) {
    gradeCurveTransform(copyGradeCurves(p.curves))(c);
  }

  if (p.hue !== 0 || p.saturation !== 1 || p.vibrance !== 0) {
    for (let i = 0; i < 3; i++) c[i] = Math.max(0, c[i]);
    rgbToHSV(c, c);
    const v = c[2];
    if (p.hue !== 0) c[0] += p.hue / 360;
    if (p.saturation !== 1) c[1] *= p.saturation;
    if (p.vibrance !== 0) {
      c[1] += (p.vibrance > 0 ? 1 - c[1] : c[1]) * p.vibrance * 0.5;
    }
    hsvToRGB(c, c);
    if (p.hue !== 0 && v > 1) {
      c[0] *= v;
      c[1] *= v;
      c[2] *= v;
    }
  }

  return [
    input[0] + weight * (clamp01(c[0]) - input[0]),
    input[1] + weight * (clamp01(c[1]) - input[1]),
    input[2] + weight * (clamp01(c[2]) - input[2]),
  ];
}

/** Generates a packed RGB `Float32Array` 3D LUT of resolution `size^3`. */
export function generate3DLUTData(
  size = 16,
  paramsOrTransform:
    | Partial<ColorGradingParams>
    | ((rgb: [number, number, number]) => [number, number, number]) = {},
): Float32Array {
  if (!Number.isInteger(size) || size < 2 || size > 64) {
    throw new RangeError(
      "Color grading LUT resolution must be an integer from 2 to 64.",
    );
  }
  const n = size;
  const out = new Float32Array(n * n * n * 3);
  const scale = 1 / (n - 1);
  const fn =
    typeof paramsOrTransform === "function"
      ? paramsOrTransform
      : (rgb: [number, number, number]) =>
          applyColorTransform(rgb, paramsOrTransform);
  let offset = 0;
  for (let b = 0; b < n; b++) {
    for (let g = 0; g < n; g++) {
      for (let r = 0; r < n; r++) {
        const mapped = fn([r * scale, g * scale, b * scale]);
        out[offset++] = clamp01(mapped[0]);
        out[offset++] = clamp01(mapped[1]);
        out[offset++] = clamp01(mapped[2]);
      }
    }
  }
  return out;
}

/** Trilinearly samples a packed RGB 3D LUT via `@fourjs/assets`. */
export function sample3DLUT(
  data: Float32Array,
  size: number,
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const out = new Float32Array(3);
  sampleCubeLut(
    {
      title: "",
      size,
      domainMin: [0, 0, 0],
      domainMax: [1, 1, 1],
      rgb: data,
    },
    [r, g, b],
    out,
  );
  return [out[0], out[1], out[2]];
}

/** Exports a packed RGB 3D LUT to Adobe `.cube` text via native `gradeCube`. */
export function exportCubeFormat(
  data: Float32Array,
  size: number,
  title = "fourJS Color Grade",
): string {
  return gradeCube({ size, rgb: data }, title);
}

/** Parses an Adobe `.cube` LUT string via native `@fourjs/assets`. */
export function parseCubeFormat(text: string): {
  title: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  data: Float32Array;
} {
  const parsed = parseCubeLut(text);
  return {
    title: parsed.title ?? "",
    size: parsed.size,
    domainMin: [parsed.domainMin[0], parsed.domainMin[1], parsed.domainMin[2]],
    domainMax: [parsed.domainMax[0], parsed.domainMax[1], parsed.domainMax[2]],
    data: parsed.rgb,
  };
}

interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    createImageData(width: number, height: number): { data: Uint8ClampedArray };
    putImageData(
      image: { data: Uint8ClampedArray },
      x: number,
      y: number,
    ): void;
  } | null;
}

type ExportCanvas = typeof globalThis extends {
  HTMLCanvasElement: { prototype: infer Canvas };
}
  ? Canvas
  : CanvasLike;

interface DocumentLike {
  createElement(tag: string): unknown;
}

/** Renders a 3D LUT into a horizontal blue-slice 2D canvas strip (`size*size` × `size`). */
export function exportLUTCanvas(
  data: Float32Array,
  size: number,
  doc?: DocumentLike,
): ExportCanvas {
  const targetDoc =
    doc ?? (globalThis as { document?: DocumentLike }).document ?? null;
  const width = size * size;
  const height = size;
  const canvas: CanvasLike = targetDoc
    ? (targetDoc.createElement("canvas") as CanvasLike)
    : {
        width,
        height,
        getContext: () => null,
      };
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const image = ctx.createImageData(width, height);
    let src = 0;
    for (let blue = 0; blue < size; blue++) {
      for (let green = 0; green < size; green++) {
        let dst = 4 * (green * width + blue * size);
        for (let red = 0; red < size; red++) {
          image.data[dst++] = Math.round(255 * clamp01(data[src++] ?? 0));
          image.data[dst++] = Math.round(255 * clamp01(data[src++] ?? 0));
          image.data[dst++] = Math.round(255 * clamp01(data[src++] ?? 0));
          image.data[dst++] = 255;
        }
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  return canvas;
}
