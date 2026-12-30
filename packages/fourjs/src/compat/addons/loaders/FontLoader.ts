import {
  jsonLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { TypefaceFont, type TypefaceLayoutOptions } from "@fourjs/text";
import { Loader } from "../../file-loader.js";
import { ShapePath, type Shape } from "../../shapes.js";

type Glyph = { ha: number; o?: string };
/** Typeface outlines and font-wide layout metrics, in units of the declared resolution. */
export interface FontData {
  glyphs: Record<string, Glyph>;
  resolution: number;
  ascender: number;
  underlineThickness: number;
  boundingBox: { yMin: number; yMax: number };
  familyName?: string;
}

function inspect(input: unknown) {
  const data = input as FontData | null;
  if (!data?.glyphs || typeof data.glyphs !== "object")
    throw new TypeError("Expected typeface.json glyphs.");
  let total = 0;
  const work = new Map<string, { lines: number; curves: number }>();
  for (const [char, glyph] of Object.entries(data.glyphs)) {
    const outline = glyph?.o ?? "";
    if (typeof outline !== "string")
      throw new TypeError("Expected a glyph outline string.");
    total += outline.length;
    if (work.size >= 65536 || total > 4_194_304 || outline.length > 65536)
      throw new RangeError("Typeface exceeds glyph or outline limit.");
    const lines = outline.match(/[ml]/g)?.length ?? 0,
      curves = outline.match(/[qb]/g)?.length ?? 0;
    work.set(char, { lines, curves });
  }
  return { data, work };
}

/** A native typeface.json font with editable contour generation. */
export class Font extends TypefaceFont {
  readonly type = "Font";
  readonly isFont = true;
  readonly data: FontData;
  readonly #work: Map<string, { lines: number; curves: number }>;
  constructor(input: unknown) {
    const { data, work } = inspect(input);
    super(data);
    this.data = data;
    this.#work = work;
  }

  /** Bound the expanded outline before materializing repeated glyphs or extrusion layers. */
  outlinePoints(text: string, segments: number) {
    if (
      typeof text !== "string" ||
      text.length > 16384 ||
      !Number.isSafeInteger(segments) ||
      segments < 1
    )
      throw new RangeError("Invalid text length or curve subdivisions.");
    let points = 0;
    for (const char of text) {
      if (char === "\n" || char === "\r") continue;
      const glyph = this.#work.get(char) ?? this.#work.get("?");
      if (!glyph) throw new RangeError("Missing typeface glyph: " + char);
      const count = glyph.lines + glyph.curves * segments;
      points += count;
      if (count > 16384 || points > 100000)
        throw new RangeError("Text exceeds outline point limit.");
    }
    return points;
  }

  generateShapes(
    text: string,
    size = 100,
    direction: TypefaceLayoutOptions["direction"] = "ltr",
  ): Shape[] {
    this.outlinePoints(text, 12);
    const shapes: Shape[] = [];
    for (const glyph of this.paths(text, { size, direction })) {
      const path = new ShapePath();
      for (const c of glyph.commands) {
        switch (c.kind) {
          case "move":
            path.moveTo(c.x, c.y);
            break;
          case "line":
            path.lineTo(c.x, c.y);
            break;
          case "quadratic":
            path.quadraticCurveTo(c.controlX, c.controlY, c.x, c.y);
            break;
          case "cubic":
            path.bezierCurveTo(
              c.control1X,
              c.control1Y,
              c.control2X,
              c.control2Y,
              c.x,
              c.y,
            );
            break;
          case "close":
            path.currentPath?.closePath();
            break;
        }
      }
      shapes.push(...path.toShapes());
    }
    return shapes;
  }
}

/** Load typeface.json data through the same manager and transport as other add-ons. */
export class FontLoader extends Loader<Font> {
  parse(input: unknown) {
    return new Font(input);
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    return this.parse(await assets.load(url, jsonLoader, options));
  }
}
