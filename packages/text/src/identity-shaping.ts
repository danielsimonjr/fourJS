import { FourError } from "@fourjs/core";
import {
  validateFontBytes,
  validateShapingDirection,
  type ShapeQuery,
  type ShapedGlyph,
  type ShapedRun,
  type ShapingEngine,
} from "./shaping-types.js";
import { registerShapedLayout } from "./text-layout.js";
import { layoutShaped } from "./text-layout-shaped.js";

/** Code-point identity. Advances denote cells; layout uses the atlas's pixel metrics. */
export class IdentityShapingEngine implements ShapingEngine {
  readonly name = "fourJS:identity";
  readonly version = "0.1.0";
  constructor() {
    registerShapedLayout(layoutShaped);
  }
  #fonts = new Set<string>();
  #next = 0;
  #disposed = false;
  #check(id?: string): void {
    if (this.#disposed || (id !== undefined && !this.#fonts.has(id)))
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Disposed shaper or unknown font",
      );
  }
  addFont(bytes: Uint8Array, options?: { maximumFontBytes?: number }): string {
    this.#check();
    validateFontBytes(bytes, options?.maximumFontBytes);
    const id = `identity-font-${++this.#next}`;
    this.#fonts.add(id);
    return id;
  }
  removeFont(id: string): void {
    this.#check(id);
    this.#fonts.delete(id);
  }
  shape(query: ShapeQuery): readonly ShapedRun[] {
    this.#check(query.fontId);
    validateShapingDirection(query.direction);
    const glyphs: ShapedGlyph[] = [];
    let cluster = 0;
    for (const char of query.text) {
      glyphs.push(
        Object.freeze({
          glyphId: char.codePointAt(0)!,
          cluster,
          advanceX: 1000,
          advanceY: 0,
          offsetX: 0,
          offsetY: 0,
        }),
      );
      cluster += char.length;
    }
    return Object.freeze([
      Object.freeze({
        glyphs: Object.freeze(glyphs),
        script: query.script ?? "Zyyy",
        direction: query.direction ?? "ltr",
      }),
    ]);
  }
  dispose(): void {
    this.#fonts.clear();
    this.#disposed = true;
  }
}
