// oxlint-disable-next-line typescript/triple-slash-reference -- Declaration-only ambient shims must accompany direct source consumers; no runtime import exists.
/// <reference path="./vendor.d.ts" />
/** RFC0008. Verified harfbuzzjs@0.4.13 README/hb.js/hbjs.js APIs:
 * hb.js factory instantiateWasm -> Emscripten Module; hbjs(Module), createBlob,
 * createFace/createFont/setScale, createBuffer/addText (UTF16), setDirection,
 * setScript/setLanguage/guessSegmentProperties, shape(CSV), json g/cl/ax/ay/dx/dy,
 * destroy. v1 auto-initializes wasm and lacks this explicit lifecycle seam. */
import { Path } from "@fourjs/geometry";
import {
  geometryFromGlyphPaths,
  type TypefaceGeometryOptions,
} from "../typeface.js";
import { FourError } from "@fourjs/core";
import createModule from "harfbuzzjs/hb.js";
import wrap from "harfbuzzjs/hbjs.js";
import { segmentTextByFontCoverage } from "../font-coverage-segment.js";
import {
  DEFAULT_MAXIMUM_FONT_BYTES,
  resolveShapeFontIds,
  validateFontBytes,
  validateShapingDirection,
  type ShapedGlyph,
  type ShapedRun,
  type ShapeQuery,
  type ShapingEngine,
} from "../shaping-types.js";
/**
 * Options of {@link HarfBuzzShapingEngine}. `wasm` is the HarfBuzz module,
 * which the application loads. `maximumFontBytes` limits the size of one font
 * file.
 */
export interface HarfBuzzShapingEngineOptions {
  readonly wasm: BufferSource | WebAssembly.Module;
  readonly maximumFontBytes?: number;
}
type API = ReturnType<typeof wrap>;
type RecordFont = {
  blob: ReturnType<API["createBlob"]>;
  face: ReturnType<API["createFace"]>;
  font: ReturnType<API["createFont"]>;
};
/** Optional engine; application owns wasm loading and atlas rasterization. */
export class HarfBuzzShapingEngine implements ShapingEngine {
  readonly name = "fourJS:harfbuzz";
  readonly version = "harfbuzzjs@0.4.13";
  #fonts = new Map<string, RecordFont>();
  #next = 0;
  #disposed = false;
  private constructor(
    private hb: API,
    private limit: number,
  ) {}
  static async create(
    options: HarfBuzzShapingEngineOptions,
  ): Promise<HarfBuzzShapingEngine> {
    const limit = options.maximumFontBytes ?? DEFAULT_MAXIMUM_FONT_BYTES;
    validateFontBytes(new Uint8Array(), limit);
    try {
      const compiled =
        options.wasm instanceof WebAssembly.Module
          ? options.wasm
          : await WebAssembly.compile(options.wasm);
      const module = await createModule({
        instantiateWasm(imports, success) {
          const instance = new WebAssembly.Instance(compiled, imports);
          success(instance);
          return instance.exports;
        },
      });
      return new HarfBuzzShapingEngine(wrap(module), limit);
    } catch (cause) {
      throw new FourError(
        "UNTRUSTED_INPUT_REJECTED",
        "HarfBuzz initialization failed",
        { cause },
      );
    }
  }
  #check(id?: string): void {
    if (this.#disposed || (id !== undefined && !this.#fonts.has(id)))
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Disposed shaper or unknown font",
      );
  }
  addFont(bytes: Uint8Array, options?: { maximumFontBytes?: number }): string {
    this.#check();
    validateFontBytes(bytes, options?.maximumFontBytes ?? this.limit);
    let blob: RecordFont["blob"] | undefined,
      face: RecordFont["face"] | undefined,
      font: RecordFont["font"] | undefined;
    try {
      // HarfBuzz accepts garbage as an empty face. Validate SFNT bounds first.
      const view = new DataView(
          bytes.buffer,
          bytes.byteOffset,
          bytes.byteLength,
        ),
        signature = view.getUint32(0),
        tables = view.getUint16(4);
      if (
        (signature !== 0x10000 && signature !== 0x4f54544f) ||
        !tables ||
        12 + tables * 16 > bytes.length
      )
        throw new Error("Expected SFNT font");
      for (let i = 0; i < tables; i++) {
        const offset = view.getUint32(20 + i * 16),
          length = view.getUint32(24 + i * 16);
        if (offset > bytes.length || length > bytes.length - offset)
          throw new Error("Font table exceeds bounds");
      }
      blob = this.hb.createBlob(bytes);
      face = this.hb.createFace(blob, 0);
      font = this.hb.createFont(face);
      font.setScale(1000, 1000);
      const id = `harfbuzz-font-${++this.#next}`;
      this.#fonts.set(id, { blob, face, font });
      return id;
    } catch (cause) {
      font?.destroy();
      face?.destroy();
      blob?.destroy();
      throw new FourError("UNTRUSTED_INPUT_REJECTED", "Invalid OpenType font", {
        cause,
      });
    }
  }
  removeFont(id: string): void {
    this.#check(id);
    const r = this.#fontRecord(id);
    r.font.destroy();
    r.face.destroy();
    r.blob.destroy();
    this.#fonts.delete(id);
  }
  #featureString(query: ShapeQuery): string {
    return Object.entries(query.features ?? {})
      .map(([tag, value]) => {
        if (
          !/^[A-Za-z0-9]{4}$/.test(tag) ||
          !Number.isSafeInteger(value) ||
          value < 0
        )
          throw new RangeError("Invalid feature");
        return `${tag}=${value}`;
      })
      .join(",");
  }

  #fontRecord(fontId: string): RecordFont {
    const record = this.#fonts.get(fontId);
    if (!record) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Unknown HarfBuzz font id",
        {
          context: { fontId },
        },
      );
    }
    return record;
  }

  #glyphIdForCodePoint(fontId: string, codePoint: number): number {
    const font = this.#fontRecord(fontId).font;
    const text = String.fromCodePoint(codePoint);
    let buffer: ReturnType<API["createBuffer"]> | undefined;
    try {
      buffer = this.hb.createBuffer();
      buffer.addText(text);
      buffer.guessSegmentProperties();
      this.hb.shape(font, buffer, "");
      const output = buffer.json();
      return output.length ? (output[0]?.g ?? 0) : 0;
    } finally {
      buffer?.destroy();
    }
  }

  #hasCodePointCoverage(fontId: string, codePoint: number): boolean {
    return this.#glyphIdForCodePoint(fontId, codePoint) !== 0;
  }

  #shapeSingleFont(query: ShapeQuery, stampFontId?: string): ShapedGlyph[] {
    let buffer: ReturnType<API["createBuffer"]> | undefined;
    try {
      // hbjs copies a tag into wasm memory before it finds a character that
      // is not ASCII, and then never frees the copy.
      for (const tag of [query.script, query.language]) {
        if (tag !== undefined && /[^\p{ASCII}]/u.test(tag))
          throw new RangeError("Script and language tags must be ASCII");
      }
      buffer = this.hb.createBuffer();
      buffer.addText(query.text);
      const direction = query.direction ?? "ltr";
      buffer.setDirection(direction);
      if (query.script) buffer.setScript(query.script);
      if (query.language) buffer.setLanguage(query.language);
      buffer.guessSegmentProperties();
      this.hb.shape(
        this.#fontRecord(query.fontId).font,
        buffer,
        this.#featureString(query),
      );
      const output = buffer.json();
      if (direction === "rtl") output.reverse();
      return output.map((g) => {
        const glyph = {
          glyphId: g.g,
          cluster: g.cl,
          advanceX: g.ax,
          advanceY: g.ay,
          offsetX: g.dx,
          offsetY: g.dy,
        };
        return stampFontId === undefined
          ? Object.freeze(glyph)
          : Object.freeze({ ...glyph, fontId: stampFontId });
      });
    } catch (cause) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "HarfBuzz shaping failed",
        { cause },
      );
    } finally {
      buffer?.destroy();
    }
  }

  shape(query: ShapeQuery): readonly ShapedRun[] {
    const fontIds = resolveShapeFontIds(query);
    for (const id of fontIds) this.#check(id);
    validateShapingDirection(query.direction);
    const direction = query.direction ?? "ltr";
    if (fontIds.length === 1) {
      const glyphs = this.#shapeSingleFont(query);
      return Object.freeze([
        Object.freeze({
          glyphs: Object.freeze(glyphs),
          direction,
          script: query.script ?? "Zyyy",
        }),
      ]);
    }
    const segments = segmentTextByFontCoverage(
      query.text,
      fontIds,
      (fontId, codePoint) => this.#hasCodePointCoverage(fontId, codePoint),
    );
    const glyphs: ShapedGlyph[] = [];
    for (const segment of segments) {
      const slice = query.text.slice(segment.start, segment.end);
      if (!slice) continue;
      const shaped = this.#shapeSingleFont(
        { ...query, text: slice, fontId: segment.fontId },
        segment.fontId,
      );
      for (const glyph of shaped) {
        glyphs.push(
          Object.freeze({
            ...glyph,
            cluster: segment.start + glyph.cluster,
          }),
        );
      }
    }
    return Object.freeze([
      Object.freeze({
        glyphs: Object.freeze(glyphs),
        direction,
        script: query.script ?? "Zyyy",
      }),
    ]);
  }
  /** Extracts positioned native outlines from one horizontal line of shaped OpenType text.
   * Size is the em height in scene units. Empty glyphs still advance the pen.
   */
  paths(query: ShapeQuery, size = 1): Path[] {
    if (!Number.isFinite(size) || size <= 0)
      throw new RangeError("Font size must be positive and finite.");
    const runs = this.shape(query);
    const scale = size / 1000;
    const paths: Path[] = [];
    let pen = 0;
    for (const run of runs) {
      const width = run.glyphs.reduce((sum, g) => sum + g.advanceX, 0);
      let cursor = pen + (run.direction === "rtl" ? width : 0);
      for (const g of run.glyphs) {
        if (run.direction === "rtl") cursor -= g.advanceX;
        const commands = this.#fontRecord(
          g.fontId ?? query.fontId,
        ).font.glyphToJson(g.glyphId);
        if (commands.length) {
          const path = new Path();
          const x = (value: number) => (cursor + g.offsetX + value) * scale;
          const y = (value: number) => (g.offsetY + value) * scale;
          for (const { type, values: v } of commands) {
            if (type === "M") path.moveTo(x(v[0]), y(v[1]));
            else if (type === "L") path.lineTo(x(v[0]), y(v[1]));
            else if (type === "Q")
              path.quadraticCurveTo(x(v[0]), y(v[1]), x(v[2]), y(v[3]));
            else if (type === "C")
              path.cubicCurveTo(
                x(v[0]),
                y(v[1]),
                x(v[2]),
                y(v[3]),
                x(v[4]),
                y(v[5]),
              );
            else path.close();
          }
          paths.push(path);
        }
        if (run.direction !== "rtl") cursor += g.advanceX;
      }
      pen += width;
    }
    return paths;
  }
  /** Builds flat or extruded geometry from the active font's shaped glyph outlines. */
  geometry(
    query: ShapeQuery,
    options: Pick<TypefaceGeometryOptions, "size" | "depth" | "tolerance"> = {},
  ) {
    return geometryFromGlyphPaths(this.paths(query, options.size), options);
  }
  dispose(): void {
    if (this.#disposed) return;
    for (const id of this.#fonts.keys()) this.removeFont(id);
    this.#disposed = true;
  }
}
