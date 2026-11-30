import type { ColorRGB } from "./color.js";

const palettes = {
  rainbow: [0x0000ff, 0x00ffff, 0x00ff00, 0xffff00, 0xff0000],
  cooltowarm: [0x3c4ec2, 0x9bbcff, 0xdcdcdc, 0xf6a385, 0xb40426],
  blackbody: [0, 0x780000, 0xe63200, 0xffff00, 0xffffff],
  grayscale: [0, 0x404040, 0x7f7f80, 0xbfbfbf, 0xffffff],
};

/** A normalized location and packed 24-bit linear RGB color. */
export type ScalarColorStop = readonly [position: number, rgb: number];

/** Maps scalar measurements to sampled colors for vertex coloring or a legend. */
export class ScalarColorMap {
  private readonly colors: Float64Array;
  private min = 0;
  private max = 1;
  constructor(
    palette: keyof typeof palettes | readonly ScalarColorStop[] = "rainbow",
    readonly intervals = 32,
  ) {
    if (!Number.isSafeInteger(intervals) || intervals < 1)
      throw new RangeError("Expected a positive interval count.");
    const stops: readonly ScalarColorStop[] =
      typeof palette === "string"
        ? palettes[palette].map(
            (rgb, i) => [[0, 0.2, 0.5, 0.8, 1][i], rgb] as const,
          )
        : palette;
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
    this.colors = new Float64Array((intervals + 1) * 3);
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
        this.colors[i * 3 + c] = (low + (high - low) * weight) / 255;
      }
    }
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
}
