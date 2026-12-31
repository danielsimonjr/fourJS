import type { ColorRGB } from "./color.js";

const palettes = {
  rainbow: [0x0000ff, 0x00ffff, 0x00ff00, 0xffff00, 0xff0000],
  cooltowarm: [0x3c4ec2, 0x9bbcff, 0xdcdcdc, 0xf6a385, 0xb40426],
  blackbody: [0, 0x780000, 0xe63200, 0xffff00, 0xffffff],
  grayscale: [0, 0x404040, 0x7f7f80, 0xbfbfbf, 0xffffff],
};

/** A normalized location and packed 24-bit linear RGB color. */
export type ScalarColorStop = readonly [position: number, rgb: number];

/** A registered scalar palette name or an authored series of normalized color stops. */
export type ScalarColorPalette = string | readonly ScalarColorStop[];
const named = new Map<string, readonly ScalarColorStop[]>(
  Object.entries(palettes).map(([name, colors]) => [
    name,
    colors.map((rgb, i) => [[0, 0.2, 0.5, 0.8, 1][i], rgb] as const),
  ]),
);

/** Validates and captures authored stops before publishing a palette or replacing a live table. */
function captureStops(
  stops: readonly ScalarColorStop[],
): readonly ScalarColorStop[] {
  if (
    stops[0]?.[0] !== 0 ||
    stops[stops.length - 1]?.[0] !== 1 ||
    stops.some(
      ([p, rgb], i) =>
        !Number.isFinite(p) ||
        (i > 0 && p <= stops[i - 1][0]) ||
        !Number.isInteger(rgb) ||
        rgb < 0 ||
        rgb > 0xffffff,
    )
  )
    throw new RangeError(
      "Color stops must increase from zero to one and contain 24-bit RGB values.",
    );
  return stops.map(([position, rgb]) => [position, rgb] as const);
}

/** Maps scalar measurements to sampled colors for vertex coloring or a legend. */
export class ScalarColorMap {
  private colors!: Float64Array;
  private stops!: readonly ScalarColorStop[];
  private min = 0;
  private max = 1;
  /** Number of intervals between the inclusive lookup endpoints. */
  get intervals(): number {
    return this.colors.length / 3 - 1;
  }
  constructor(palette: ScalarColorPalette = "rainbow", intervals = 32) {
    this.setPalette(palette, intervals);
  }
  /** Validate and snapshot supplied or registered stops without sharing the live palette. */
  static paletteStops(
    palette: ScalarColorPalette,
  ): ScalarColorStop[] | undefined {
    if (typeof palette !== "string") return [...captureStops(palette)];
    return named.get(palette)?.map(([t, rgb]) => [t, rgb] as const);
  }
  /** Registers or replaces a named palette for subsequent table configurations. */
  static registerPalette(
    name: string,
    stops: readonly ScalarColorStop[],
  ): void {
    named.set(name, captureStops(stops));
  }
  /** Rebuilds this table while retaining its scalar range. Unknown palette names select rainbow. */
  setPalette(palette: ScalarColorPalette = "rainbow", intervals = 32): this {
    if (!Number.isSafeInteger(intervals) || intervals < 1)
      throw new RangeError("Expected a positive interval count.");
    const stops =
      typeof palette === "string"
        ? (named.get(palette) ?? named.get("rainbow")!)
        : captureStops(palette);
    const colors = new Float64Array((intervals + 1) * 3);
    let segment = 0;
    for (let i = 0; i <= intervals; i++) {
      const t = i / intervals;
      while (t > stops[segment + 1][0]) segment++;
      const [start, a] = stops[segment],
        [end, b] = stops[segment + 1];
      const weight = (t - start) / (end - start);
      for (let c = 0; c < 3; c++) {
        const shift = 16 - 8 * c,
          low = (a >>> shift) & 255,
          high = (b >>> shift) & 255;
        colors[i * 3 + c] = (low + (high - low) * weight) / 255;
      }
    }
    this.colors = colors;
    this.stops = stops;
    return this;
  }
  /** Copies the palette, interval count and domain. Either table can be reconfigured independently. */
  copy(source: ScalarColorMap): this {
    this.colors = source.colors;
    this.stops = source.stops;
    this.min = source.min;
    this.max = source.max;
    return this;
  }
  /** Sets only the lower end of the clamped domain. */
  setMin(min: number): this {
    return this.setRange(min, this.max);
  }
  /** Sets only the upper end of the clamped domain. */
  setMax(max: number): this {
    return this.setRange(this.min, max);
  }
  /** Sets the clamped scalar domain. */
  setRange(min: number, max: number): this {
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max)
      throw new RangeError("Expected a finite increasing range.");
    this.min = min;
    this.max = max;
    return this;
  }
  /** Writes the nearest table entry into a caller-owned linear RGB tuple. */
  sample(value: number, out: ColorRGB): ColorRGB {
    if (Number.isNaN(value)) throw new RangeError("Cannot map NaN.");
    const v = Math.min(this.max, Math.max(this.min, value));
    const span = this.max - this.min;
    const t = Number.isFinite(span)
      ? (v - this.min) / span
      : (v * 0.5 - this.min * 0.5) / (this.max * 0.5 - this.min * 0.5);
    const i = Math.round(t * this.intervals) * 3;
    out[0] = this.colors[i];
    out[1] = this.colors[i + 1];
    out[2] = this.colors[i + 2];
    return out;
  }
  /** Returns an opaque RGBA8 legend with the maximum at the top. */
  legend(): Uint8Array {
    const rgba = new Uint8Array((this.intervals + 1) * 4);
    for (let row = 0; row <= this.intervals; row++) {
      const i = (this.intervals - row) * 3;
      for (let c = 0; c < 3; c++)
        rgba[row * 4 + c] = Math.round(255 * this.colors[i + c]);
      rgba[row * 4 + 3] = 255;
    }
    return rgba;
  }
  /** Writes r187 canvas rows into ImageData-compatible storage. A fresh strip starts zero-filled. */
  writeCanvasLegend(out?: Uint8ClampedArray): Uint8ClampedArray {
    const count = this.intervals;
    if (out && out.length !== count * 4)
      throw new RangeError("Expected four bytes per canvas legend row.");
    out ??= new Uint8ClampedArray(count * 4);
    const step = 1 / count;
    let segment = this.stops.length - 2;
    // Lut.updateCanvas excludes the maximum and steps downward by repeated subtraction.
    // For certain counts rounding skips the final row, which keeps its previous pixels.
    for (let row = 0, t = 1 - step; row < count && t >= 0; row++, t -= step) {
      while (segment > 0 && t < this.stops[segment][0]) segment--;
      const [low, a] = this.stops[segment],
        [high, b] = this.stops[segment + 1];
      const weight = (t - low) / (high - low);
      for (let c = 0; c < 3; c++) {
        const shift = 16 - 8 * c,
          start = ((a >>> shift) & 255) / 255,
          end = ((b >>> shift) & 255) / 255;
        out[4 * row + c] = Math.round((start + (end - start) * weight) * 255);
      }
      out[4 * row + 3] = 255;
    }
    return out;
  }
}
