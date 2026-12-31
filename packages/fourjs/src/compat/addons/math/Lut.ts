import { ScalarColorMap, type ScalarColorStop } from "@fourjs/math";
import { Color } from "../../basic.js";
import { createCanvasElement } from "../../../canvas-element.js";

type LutCanvas = typeof globalThis extends {
  HTMLCanvasElement: { prototype: infer Canvas };
}
  ? Canvas
  : LegendCanvas;
interface LegendImage {
  data: Uint8ClampedArray;
}
interface LegendCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    getImageData(x: number, y: number, w: number, h: number): LegendImage;
    putImageData(image: LegendImage, x: number, y: number): void;
  } | null;
}

/** Mutable application palettes, independent of the native registry. */
export const ColorMapKeywords: Record<string, ScalarColorStop[]> =
  /* @__PURE__ */ (() => {
    const maps = Object.create(null) as Record<string, ScalarColorStop[]>;
    for (const key of ["rainbow", "cooltowarm", "blackbody", "grayscale"])
      maps[key] = ScalarColorMap.paletteStops(key)!;
    return maps;
  })();

/** Inclusive linear RGB lookup table with a vertical canvas legend. */
export class Lut {
  readonly isLut = true;
  lut: Color[] = [];
  map: ScalarColorStop[] = [];
  n = 0;
  minV = 0;
  maxV = 1;
  #source!: ScalarColorMap;
  constructor(colormap = "rainbow", numberOfColors = 32) {
    this.setColorMap(colormap, numberOfColors);
  }
  set(value: Lut) {
    return this.copy(value);
  }
  setMin(min: number) {
    this.minV = min;
    return this;
  }
  setMax(max: number) {
    this.maxV = max;
    return this;
  }
  setColorMap(name = "rainbow", numberOfColors = 32) {
    if (
      !Number.isSafeInteger(numberOfColors) ||
      numberOfColors < 1 ||
      numberOfColors > 65536
    )
      throw new RangeError("Expected 1 to 65536 color intervals.");
    const stops = ColorMapKeywords[name] ?? ColorMapKeywords.rainbow;
    const source = new ScalarColorMap(stops, numberOfColors);
    const colors = Array.from(
      { length: numberOfColors + 1 },
      (_, i) => new Color(...source.sample(i / numberOfColors, [0, 0, 0])),
    );
    this.#source = source;
    this.map = stops;
    this.n = numberOfColors;
    this.lut = colors;
    return this;
  }
  copy(source: Lut) {
    this.#source = source.#source;
    this.lut = source.lut;
    this.map = source.map;
    this.n = source.n;
    this.minV = source.minV;
    this.maxV = source.maxV;
    return this;
  }
  /** Clamp the measurement and select the nearest precomputed entry. */
  getColor(value: number) {
    const { minV, maxV } = this;
    if (!(minV < maxV) || ![minV, maxV, value].every(Number.isFinite))
      throw new RangeError("Expected a finite scalar and increasing domain.");
    const clamped = Math.min(maxV, Math.max(minV, value));
    const span = maxV - minV;
    const t = Number.isFinite(span)
      ? (clamped - minV) / span
      : (clamped / 2 - minV / 2) / (maxV / 2 - minV / 2);
    return this.lut[Math.round(t * this.n)];
  }
  /** Validate before replacing the named palette for later lookups. */
  addColorMap(name: string, stops: readonly ScalarColorStop[]) {
    ColorMapKeywords[name] = ScalarColorMap.paletteStops(stops)!;
    return this;
  }
  createCanvas(): LutCanvas {
    const canvas = createCanvasElement() as unknown as LegendCanvas;
    canvas.width = 1;
    canvas.height = this.n;
    return this.updateCanvas(canvas);
  }
  updateCanvas<T extends LegendCanvas>(canvas: T): T {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("A 2D context is required for the legend.");
    const image = ctx.getImageData(0, 0, 1, this.n);
    this.#source.writeCanvasLegend(image.data);
    ctx.putImageData(image, 0, 0);
    return canvas;
  }
}
