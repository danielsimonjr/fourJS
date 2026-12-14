/** Types for the ESM build of the OpenType parser.
 *
 * Do not re-export from `opentype.js`: `@types/opentype.js` starts with
 * `/// <reference lib="dom" />`, which pulls DOM into a NodeNext package that
 * also loads `types/wasm` and then fails TypeDoc / `skipLibCheck: false`
 * (`TS6200` on `BufferSource` / `WebAssembly.Module`, reported at the
 * `parse` import in `opentype.ts`).
 */
declare module "opentype.js/dist/opentype.mjs" {
  export interface OpenTypeFont {
    unitsPerEm: number;
    ascender: number;
    descender: number;
    glyphs: {
      length: number;
      get(index: number): {
        unicodes: number[];
        advanceWidth?: number;
        path: { commands: import("./opentype.js").OpenTypePathCommand[] };
      };
    };
    charToGlyphIndex(char: string): number;
    tables: {
      head: {
        xMin: number;
        yMin: number;
        xMax: number;
        yMax: number;
      };
      post: { underlineThickness?: unknown };
    };
  }
  export function parse(buffer: ArrayBuffer): OpenTypeFont;
}
