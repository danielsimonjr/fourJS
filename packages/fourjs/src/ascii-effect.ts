import { linearToSrgb } from "@fourjs/math";
import type { Renderer, RenderTarget } from "@fourjs/render";
import { readTarget } from "./render-target-export.js";

/** Character and presentation controls for an ASCII rendering of a color attachment. */
export interface AsciiEffectOptions {
  /** Characters ordered from light to dark. Unicode code points are supported. */
  readonly characters?: string;
  /** Fraction of the source width sampled into columns, in (0, 1]. Default 0.15. */
  readonly resolution?: number;
  /** Sample alternating image rows like r187, or average the full character area (default). */
  readonly sampling?: "area" | "scanline";
  /** Reverse the brightness ramp. */
  readonly invert?: boolean;
  /** Output format. Defaults to HTML for colored cells and plain text otherwise. */
  readonly format?: "text" | "html";
  /** Style HTML cells with their source color. */
  readonly color?: boolean;
  /** Give each colored cell its source opacity. */
  readonly alpha?: boolean;
  /** Use the cell color for its background as well. */
  readonly block?: boolean;
  /** Adjust HTML letter spacing for this character-density preset. Default low. */
  readonly stringResolution?: "low" | "medium" | "high";
  /** HTML font size multiplier. Default 1. */
  readonly scale?: number;
}

// CSS pixel adjustments for the five integer scales of each r187 text-density preset.
const letterSpacing = {
  low: [-1, -2.1, -2.1, -3.1, -4.15],
  medium: [0, -1, -1.04, -2.1, -2.1],
  high: [0, 0, -1, -1, -1],
} as const;

/** Renders bottom-row-first native readback as top-down text or colored HTML.
 * Each character averages a two-to-one pixel footprint, accounting for source alpha.
 */
export async function renderTargetToAscii(
  renderer: Pick<Renderer, "readPixels">,
  target: RenderTarget,
  options: AsciiEffectOptions = {},
): Promise<string> {
  const characters = Array.from(options.characters ?? " .:-=+*#%@");
  const resolution = options.resolution ?? 0.15,
    scale = options.scale ?? 1;
  const html = (options.format ?? (options.color ? "html" : "text")) === "html";
  if (
    !characters.length ||
    !(resolution > 0 && resolution <= 1) ||
    !(scale > 0 && Number.isFinite(scale))
  )
    throw new RangeError("Invalid ASCII effect options.");
  const { width, height, colorSpace, data } = await readTarget(
    renderer,
    target,
  );
  const columns = Math.max(1, Math.floor(width * resolution));
  const scaledHeight = Math.max(1, Math.floor(height * resolution));
  const rows = Math.ceil(scaledHeight / 2);
  const divisor = data instanceof Uint8Array ? 255 : 1;
  const toByte = (sum: number, weight: number) => {
    const value = sum / weight || 0;
    return Math.round(
      255 *
        Math.min(
          1,
          Math.max(0, colorSpace === "linear" ? linearToSrgb(value) : value),
        ),
    );
  };
  const lines: string[] = [];
  for (let y = 0; y < rows; y++) {
    let line = "";
    const scanline = options.sampling === "scanline";
    const gridHeight = scanline ? scaledHeight : rows;
    const row = scanline ? y * 2 : y;
    const bottom = height - Math.floor(((row + 1) * height) / gridHeight),
      top = height - Math.floor((row * height) / gridHeight);
    for (let x = 0; x < columns; x++) {
      const left = Math.floor((x * width) / columns),
        right = Math.floor(((x + 1) * width) / columns);
      let red = 0,
        green = 0,
        blue = 0,
        weight = 0;
      for (let sy = bottom; sy < top; sy++) {
        for (let sx = left; sx < right; sx++) {
          const i = (sy * width + sx) * 4;
          const alpha = Math.min(1, Math.max(0, data[i + 3] / divisor));
          if (!(alpha > 0)) continue;
          weight += alpha;
          red += (alpha * data[i]) / divisor;
          green += (alpha * data[i + 1]) / divisor;
          blue += (alpha * data[i + 2]) / divisor;
        }
      }
      const r = toByte(red, weight),
        g = toByte(green, weight),
        b = toByte(blue, weight);
      const brightness = weight ? (0.3 * r + 0.59 * g + 0.11 * b) / 255 : 1;
      const index = Math.round((1 - brightness) * (characters.length - 1));
      let glyph =
        characters[options.invert ? characters.length - 1 - index : index];
      if (html)
        glyph = glyph
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
      if (html && options.color) {
        const rgb = `rgb(${r},${g},${b})`;
        const opacity = weight / ((right - left) * (top - bottom));
        line += `<span style="color:${rgb};${options.block ? `background-color:${rgb};` : ""}${options.alpha ? `opacity:${opacity};` : ""}">${glyph}</span>`;
      } else line += glyph;
    }
    lines.push(line);
  }
  const text = lines.join("\n");
  if (!html) return text;
  const spacing =
    letterSpacing[options.stringResolution ?? "low"][scale - 1] ?? 0;
  const size = (scale * 2) / resolution;
  return `<pre style="margin:0;width:${width}px;height:${height}px;overflow:hidden;font:${size}px/1 'courier new',monospace;letter-spacing:${spacing}px">${text}</pre>`;
}
