/** An outline segment in font units. Q and C carry one and two control points respectively. */
export type OpenTypePathCommand =
  | { type: "M"; x: number; y: number }
  | { type: "L"; x: number; y: number }
  | {
      type: "C";
      x: number;
      y: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | { type: "Q"; x: number; y: number; x1: number; y1: number }
  | { type: "Z" };

/** Decodes glyph outlines on request, in font units. */
export interface GlyphOutlines {
  outline(glyph: number): OpenTypePathCommand[];
}
