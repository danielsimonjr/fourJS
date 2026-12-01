import type { PathCommand } from "opentype.js";
import { parse } from "opentype.js/dist/opentype.mjs";
import { validateFontBytes } from "./shaping.js";
import { TypefaceFont } from "./typeface.js";

/** Controls contour winding and the encoded byte limit for OpenType typefaces. */
export interface OpenTypeTypefaceOptions {
  readonly reversed?: boolean;
  readonly maximumFontBytes?: number;
}

type PointCommand = Exclude<PathCommand, { type: "Z" }>;

function outline(
  commands: readonly PathCommand[],
  scale: number,
  reversed: boolean,
): string {
  const tokens: string[] = [];
  const emit = (op: string, ...coords: number[]) => {
    tokens.push(op, ...coords.map((v) => String(Math.round(v * scale))));
  };
  const segment = (cmd: PointCommand, end: PointCommand) => {
    if (cmd.type === "C") {
      if (reversed) emit("b", end.x, end.y, cmd.x2, cmd.y2, cmd.x1, cmd.y1);
      else emit("b", end.x, end.y, cmd.x1, cmd.y1, cmd.x2, cmd.y2);
    } else if (cmd.type === "Q") emit("q", end.x, end.y, cmd.x1, cmd.y1);
    else emit(cmd.type.toLowerCase(), end.x, end.y);
  };
  if (!reversed) {
    for (const cmd of commands) if (cmd.type !== "Z") segment(cmd, cmd);
  } else {
    let contour: PointCommand[] = [];
    const flush = () => {
      if (!contour.length) return;
      const last = contour[contour.length - 1];
      emit("m", last.x, last.y);
      for (let i = contour.length - 1; i > 0; i--)
        segment(contour[i], contour[i - 1]);
      contour = [];
    };
    for (const cmd of commands) {
      if (cmd.type === "M") flush();
      if (cmd.type !== "Z") contour.push(cmd);
    }
    flush();
  }
  return tokens.join(" ");
}

/** Converts Unicode-mapped OpenType glyphs to a native typeface with r187 TTFLoader metrics and winding. */
export function parseOpenTypeTypeface(
  bytes: Uint8Array | ArrayBuffer,
  options: OpenTypeTypefaceOptions = {},
): TypefaceFont {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  validateFontBytes(view, options.maximumFontBytes);
  const font = parse(new Uint8Array(view).buffer);
  const scale = 100000 / (font.unitsPerEm * 72);
  const glyphs: Record<string, { ha: number; o: string }> = Object.create(
    null,
  ) as Record<string, { ha: number; o: string }>;
  for (let index = 0; index < font.glyphs.length; index++) {
    const glyph = font.glyphs.get(index);
    if (!glyph.unicodes.length) continue;
    const entry = {
      ha: Math.round((glyph.advanceWidth ?? 0) * scale),
      o: outline(glyph.path.commands, scale, options.reversed ?? false),
    };
    for (const unicode of glyph.unicodes)
      glyphs[String.fromCodePoint(unicode)] = entry;
  }
  return new TypefaceFont({
    resolution: 1000,
    ascender: Math.round(font.ascender * scale),
    boundingBox: font.tables.head,
    underlineThickness: font.tables.post.underlineThickness as unknown,
    glyphs,
  });
}
