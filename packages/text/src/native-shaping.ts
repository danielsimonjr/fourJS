import { FourError } from "@fourjs/core";
import { segmentTextByFontCoverage } from "./font-coverage-segment.js";
import { graphemeClusterBounds } from "./grapheme-cluster.js";
import {
  resolveShapeFontIds,
  validateFontBytes,
  validateShapingDirection,
  type ShapedGlyph,
  type ShapedRun,
  type ShapeQuery,
  type ShapingEngine,
} from "./shaping-types.js";
import { readTableDirectory } from "./sfnt/directory.js";
import { readSfntFont } from "./sfnt/font.js";
import { readGdefClasses } from "./sfnt/gdef.js";
import { applyGpos } from "./sfnt/gpos.js";
import { applyGsub } from "./sfnt/gsub.js";
import { assignForms } from "./sfnt/joining.js";
import { applyKern } from "./sfnt/kern.js";
import { readLayout, type LayoutGlyph } from "./sfnt/layout.js";
import { WorkBudget } from "./sfnt/work-budget.js";

function openFont(bytes: Uint8Array) {
  const tables = readTableDirectory(bytes);
  const font = readSfntFont(bytes);
  if (font.unitsPerEm < 16 || font.unitsPerEm > 16384)
    throw new Error("Invalid em size");
  return {
    font,
    tables,
    gdef: readGdefClasses(tables),
    glyphCount: (tables.get("maxp") as DataView).getUint16(4),
  };
}
type Face = ReturnType<typeof openFont>;

function scriptFor(text: string) {
  for (const scalar of text) {
    if (/\p{Script=Latin}/u.test(scalar)) return "latn";
    if (/\p{Script=Greek}/u.test(scalar)) return "grek";
    if (/\p{Script=Cyrillic}/u.test(scalar)) return "cyrl";
    if (/\p{Script=Arabic}/u.test(scalar)) return "arab";
  }
  return "DFLT";
}

const languages = new Map(
  Object.entries({
    ar: "ARA ",
    fa: "FAR ",
    ur: "URD ",
    el: "ELL ",
    en: "ENG ",
    ru: "RUS ",
    bg: "BGR ",
    sr: "SRB ",
    tr: "TRK ",
    az: "AZE ",
    de: "DEU ",
    fr: "FRA ",
  }),
);

function selectFeatures(query: ShapeQuery) {
  const features = new Set([
    "ccmp",
    "locl",
    "rlig",
    "liga",
    "clig",
    "calt",
    "kern",
    "mark",
    "mkmk",
    "isol",
    "init",
    "medi",
    "fina",
    "curs",
  ]);
  for (const [tag, value] of Object.entries(query.features ?? {})) {
    if (
      !/^[A-Za-z0-9]{4}$/.test(tag) ||
      !Number.isSafeInteger(value) ||
      value < 0
    )
      throw new RangeError("Invalid feature");
    if (value) features.add(tag);
    else features.delete(tag);
  }
  return features;
}

// Outside the SFNT glyph range. Keep join controls in the run for cluster
// mapping and replace them with zero-width spaces after positioning.
const CONTROL = 65536;

function mapGlyphs(
  text: string,
  script: string,
  cmap: ReadonlyMap<number, number>,
) {
  const glyphs: LayoutGlyph[] = [];
  const scalars: string[] = [];
  for (const { start, end } of graphemeClusterBounds(text)) {
    const cluster = text.slice(start, end);
    const composed = cluster.normalize("NFC");
    const covered = (value: string) =>
      Array.from(value).every((c) => cmap.has(c.codePointAt(0) as number));
    let normalized = composed;
    if (!covered(composed)) {
      const decomposed = cluster.normalize("NFD");
      normalized = cluster.includes("\u200c")
        ? cluster
        : covered(decomposed)
          ? decomposed
          : cluster;
    }
    let offset = start;
    for (const scalar of normalized) {
      const id =
        scalar === "\u200d" || scalar === "\u200c"
          ? CONTROL
          : (cmap.get(scalar.codePointAt(0) as number) ?? 0);
      glyphs.push({
        id,
        cluster: scalar === "\u200c" ? offset : start,
        advance: 0,
        x: 0,
        y: 0,
      });
      scalars.push(scalar);
      offset += scalar.length;
    }
  }
  if (script === "arab") assignForms(glyphs, scalars);
  return glyphs;
}

function position(
  face: Face,
  text: string,
  query: ShapeQuery,
  features: ReadonlySet<string>,
  budget: WorkBudget,
) {
  const { tables, font, gdef, glyphCount } = face;
  const script = query.script?.toLowerCase() ?? scriptFor(text);
  const language = languages.get(
    query.language?.toLowerCase().split("-")[0] ?? "",
  );
  const glyphs = mapGlyphs(text, script, font.characters);
  const sub = tables.get("GSUB"),
    pos = tables.get("GPOS"),
    kern = tables.get("kern");
  if (sub)
    applyGsub(
      glyphs,
      readLayout(sub, script, features, budget, 7, language),
      gdef,
      budget,
      glyphCount,
    );
  for (const g of glyphs)
    g.advance =
      g.id === CONTROL || gdef?.glyphClass(g.id) === 3
        ? 0
        : font.advanceWidth(g.id);
  const lookups = pos
    ? readLayout(pos, script, features, budget, 9, language)
    : [];
  applyGpos(glyphs, lookups, gdef, budget, query.direction === "rtl");
  if (
    kern &&
    features.has("kern") &&
    !lookups.some((l) => l.features.includes("kern"))
  )
    applyKern(glyphs, kern, budget);
  for (const g of glyphs) {
    if (g.id === CONTROL) {
      g.id = font.characters.get(32) ?? 0;
      g.advance = g.x = g.y = 0;
    }
  }
  return glyphs;
}

/** Internal four-script candidate for comparison with the optional RFC 0008 adapter. */
export class NativeShapingEngine implements ShapingEngine {
  readonly name = "fourJS:native";
  readonly version = "0.1";
  #fonts = new Map<string, Face>();
  #next = 0;
  #disposed = false;

  addFont(bytes: Uint8Array, options?: { maximumFontBytes?: number }) {
    if (this.#disposed)
      throw new FourError("INVALID_APPLICATION_STATE", "Disposed shaper");
    validateFontBytes(bytes, options?.maximumFontBytes);
    try {
      const face = openFont(new Uint8Array(bytes));
      const id = "native-font-" + String(++this.#next);
      this.#fonts.set(id, face);
      return id;
    } catch (cause) {
      throw new FourError("UNTRUSTED_INPUT_REJECTED", "Invalid OpenType font", {
        cause,
      });
    }
  }

  #face(id: string) {
    const face = this.#fonts.get(id);
    if (!face)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Disposed shaper or unknown font",
      );
    return face;
  }

  removeFont(id: string) {
    this.#face(id);
    this.#fonts.delete(id);
  }

  shape(query: ShapeQuery): readonly ShapedRun[] {
    const ids = resolveShapeFontIds(query);
    for (const id of ids) this.#face(id);
    validateShapingDirection(query.direction);
    for (const tag of [query.script, query.language]) {
      if (tag !== undefined && /[^\p{ASCII}]/u.test(tag))
        throw new RangeError("Script and language tags must be ASCII");
    }
    const features = selectFeatures(query);
    const { text } = query;
    const segments =
      ids.length === 1
        ? [{ fontId: query.fontId, start: 0, end: text.length }]
        : segmentTextByFontCoverage(text, ids, (id, cp) =>
            this.#face(id).font.characters.has(cp),
          );
    const glyphs: ShapedGlyph[] = [];
    // All segments share one limit, including repeated switches between fonts.
    const budget = new WorkBudget(text.length * 16);
    try {
      for (const { fontId, start, end } of segments) {
        const face = this.#face(fontId);
        const scale = (value: number) =>
          Math.round((value * 1000) / face.font.unitsPerEm) || 0;
        for (const g of position(
          face,
          text.slice(start, end),
          query,
          features,
          budget,
        )) {
          glyphs.push(
            Object.freeze({
              glyphId: g.id,
              cluster: start + g.cluster,
              advanceX: scale(g.advance),
              advanceY: 0,
              offsetX: scale(g.x),
              offsetY: scale(g.y),
              ...(ids.length > 1 ? { fontId } : {}),
            }),
          );
        }
      }
    } catch (cause) {
      throw new FourError(
        "UNTRUSTED_INPUT_REJECTED",
        "Invalid OpenType layout",
        { cause },
      );
    }
    return Object.freeze([
      Object.freeze({
        glyphs: Object.freeze(glyphs),
        script: query.script ?? "Zyyy",
        direction: query.direction ?? "ltr",
      }),
    ]);
  }

  dispose() {
    this.#fonts.clear();
    this.#disposed = true;
  }
}
