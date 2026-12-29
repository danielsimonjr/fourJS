import { Path } from "@fourjs/geometry";
import {
  geometryFromGlyphPaths,
  type TypefaceGeometryOptions,
} from "./typeface.js";
import type { OpenTypePathCommand } from "./sfnt/outline.js";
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
import { readSfntFontFromTables } from "./sfnt/font.js";
import { readGdefClasses } from "./sfnt/gdef.js";
import { applyGpos } from "./sfnt/gpos.js";
import { applyGsub } from "./sfnt/gsub.js";
import { assignForms, assignFormsBmp } from "./sfnt/joining.js";
import { applyKern } from "./sfnt/kern.js";
import {
  readLayout,
  type LayoutGlyph,
  type LayoutLookup,
} from "./sfnt/layout.js";
import { WorkBudget } from "./sfnt/work-budget.js";

interface LayoutPlan {
  script: string;
  language: string | undefined;
  cost: number;
  substitutions: LayoutLookup[];
  positions: LayoutLookup[];
  hasGposKern: boolean;
}

function openFont(bytes: Uint8Array) {
  const tables = readTableDirectory(bytes);
  const font = readSfntFontFromTables(tables, bytes.byteLength);
  if (font.unitsPerEm < 16 || font.unitsPerEm > 16384)
    throw new Error("Invalid em size");
  return {
    font,
    tables,
    outlines: new Map<number, OpenTypePathCommand[]>(),
    plan: undefined as LayoutPlan | undefined,
    gdef: readGdefClasses(tables),
    glyphCount: (tables.get("maxp") as DataView).getUint16(4),
  };
}
type Face = ReturnType<typeof openFont>;

const latinScriptRe = /\p{Script=Latin}/u;
const greekScriptRe = /\p{Script=Greek}/u;
const cyrillicScriptRe = /\p{Script=Cyrillic}/u;
const arabicScriptRe = /\p{Script=Arabic}/u;

function scriptFor(text: string): string {
  const len = text.length;
  for (let i = 0; i < len; i += 1) {
    const c = text.charCodeAt(i);
    if (c < 0x80) {
      if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) return "latn";
      continue;
    }
    // The rest of the block also contains Common and unassigned characters.
    if ((c >= 0x0391 && c <= 0x03a1) || (c >= 0x03a3 && c <= 0x03ce))
      return "grek";
    if ((c >= 0x0400 && c <= 0x0481) || (c >= 0x048a && c <= 0x04ff))
      return "cyrl";
    if (c >= 0x0620 && c <= 0x064a && c !== 0x0640) return "arab";
    // Fallback to exact Unicode Script property regex for extended / astral code points.
    const cp = text.codePointAt(i)!;
    const scalar = String.fromCodePoint(cp);
    if (cp > 0xffff) i += 1;
    if (latinScriptRe.test(scalar)) return "latn";
    if (greekScriptRe.test(scalar)) return "grek";
    if (cyrillicScriptRe.test(scalar)) return "cyrl";
    if (arabicScriptRe.test(scalar)) return "arab";
  }
  return "DFLT";
}

function isAsciiString(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0x7f) return false;
  }
  return true;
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

const defaults: ReadonlySet<string> = new Set([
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
function selectFeatures(query: ShapeQuery) {
  if (!query.features) return defaults;
  const features = new Set(defaults);
  for (const [tag, value] of Object.entries(query.features)) {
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

// Printable ASCII plus NFC-stable single-scalar Greek, Cyrillic and Arabic
// letters verified independent under UAX #29 grapheme segmentation.
function isFastSingleScalar(c: number): boolean {
  return (
    (c >= 0x20 && c <= 0x7e) ||
    (c >= 0x0386 && c <= 0x03ce && c !== 0x0387) ||
    (c >= 0x0400 && c <= 0x0481) ||
    (c >= 0x048a && c <= 0x04ff) ||
    (c >= 0x0620 && c <= 0x064a)
  );
}

function mapGlyphs(
  text: string,
  script: string,
  cmap: ReadonlyMap<number, number>,
): { glyphs: LayoutGlyph[]; hasControl: boolean } {
  const len = text.length;
  const glyphs: LayoutGlyph[] = [];
  // Fast path: every code unit is a single NFC-stable scalar and (if non-ASCII)
  // directly covered by cmap so NFD decomposition cannot improve coverage.
  let fast = true;
  for (let i = 0; i < len; i += 1) {
    const code = text.charCodeAt(i);
    if (!isFastSingleScalar(code)) {
      fast = false;
      break;
    }
    const id = cmap.get(code);
    if (id === undefined && code > 0x7e) {
      fast = false;
      break;
    }
    glyphs.push({
      id: id ?? 0,
      cluster: i,
      advance: 0,
      x: 0,
      y: 0,
    });
  }
  if (fast) {
    if (script === "arab" && len > 0) assignFormsBmp(glyphs, text);
    return { glyphs, hasControl: false };
  }
  glyphs.length = 0;
  let hasControl = false;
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
    // In Arabic the shadda attaches to the base before the vowel mark.
    // NFC puts it after the vowels by combining class. Reorder only within
    // contiguous runs of these marks, preserving CGJ and other boundaries.
    if (script === "arab" && normalized.includes("\u0651")) {
      normalized = normalized.replace(/[\u064b-\u0651]+/gu, (marks) => {
        const vowels = marks.replaceAll("\u0651", "");
        return "\u0651".repeat(marks.length - vowels.length) + vowels;
      });
    }
    let offset = start;
    for (const scalar of normalized) {
      const isControl = scalar === "\u200d" || scalar === "\u200c";
      if (isControl) hasControl = true;
      const id = isControl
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
  return { glyphs, hasControl };
}

// Cache one default plan per face. Charge the same work on hits so previous
// queries never determine whether a request is accepted.
function planFor(
  face: Face,
  script: string,
  language: string | undefined,
  features: ReadonlySet<string>,
  budget: WorkBudget,
) {
  const cached = face.plan;
  if (
    features === defaults &&
    cached?.script === script &&
    cached.language === language
  ) {
    budget.spend(cached.cost);
    return cached;
  }
  const sub = face.tables.get("GSUB"),
    pos = face.tables.get("GPOS");
  const before = budget.remaining;
  const substitutions = sub
    ? readLayout(sub, script, features, budget, 7, language)
    : [];
  const positions = pos
    ? readLayout(pos, script, features, budget, 9, language)
    : [];
  const plan: LayoutPlan = {
    script,
    language,
    substitutions,
    positions,
    hasGposKern: positions.some((l) => l.features.includes("kern")),
    cost: before - budget.remaining,
  };
  if (features === defaults && plan.cost <= 65536) face.plan = plan;
  return plan;
}

function resolveLanguageTag(lang: string | undefined): string | undefined {
  if (!lang) return undefined;
  const direct = languages.get(lang);
  if (direct !== undefined) return direct;
  const dash = lang.indexOf("-");
  const base =
    dash < 0 ? lang.toLowerCase() : lang.slice(0, dash).toLowerCase();
  return languages.get(base);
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
  const language = resolveLanguageTag(query.language);
  const { glyphs, hasControl } = mapGlyphs(text, script, font.characters);
  const kern = tables.get("kern");
  const {
    substitutions,
    positions: lookups,
    hasGposKern,
  } = planFor(face, script, language, features, budget);
  applyGsub(glyphs, substitutions, gdef, budget, glyphCount);
  const gdefGlyphs = gdef?.glyphs;
  for (let i = 0; i < glyphs.length; i += 1) {
    const g = glyphs[i];
    g.advance =
      g.id === CONTROL || (gdefGlyphs !== undefined && gdefGlyphs[g.id] === 3)
        ? 0
        : font.advanceWidth(g.id);
  }
  applyGpos(glyphs, lookups, gdef, budget, query.direction === "rtl");
  if (kern && features.has("kern") && !hasGposKern)
    applyKern(glyphs, kern, budget);
  if (hasControl) {
    const spaceId = font.characters.get(32) ?? 0;
    for (let i = 0; i < glyphs.length; i += 1) {
      const g = glyphs[i];
      if (g.id === CONTROL) {
        g.id = spaceId;
        g.advance = g.x = g.y = 0;
      }
    }
  }
  return glyphs;
}

/** Horizontal Latin, Greek, Cyrillic and Arabic shaping in TypeScript (§56, RFC 0008). */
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
    const multiFont = query.fontIds !== undefined && query.fontIds.length > 0;
    let singleFace: Face | undefined;
    let ids: readonly string[] | undefined;
    if (multiFont) {
      ids = resolveShapeFontIds(query);
      for (let i = 0; i < ids.length; i += 1) this.#face(ids[i]);
    } else {
      singleFace = this.#face(query.fontId);
    }
    validateShapingDirection(query.direction);
    if (query.script !== undefined && !isAsciiString(query.script))
      throw new RangeError("Script and language tags must be ASCII");
    if (query.language !== undefined && !isAsciiString(query.language))
      throw new RangeError("Script and language tags must be ASCII");
    const features = selectFeatures(query);
    const { text } = query;
    const glyphs: ShapedGlyph[] = [];
    // All segments share one limit, including repeated switches between fonts.
    const budget = new WorkBudget(text.length * 16);
    try {
      if (!multiFont || ids!.length === 1) {
        const face = singleFace ?? this.#face(query.fontId);
        const upem = face.font.unitsPerEm;
        const placed = position(face, text, query, features, budget);
        for (let i = 0; i < placed.length; i += 1) {
          const g = placed[i];
          glyphs.push(
            Object.freeze({
              glyphId: g.id,
              cluster: g.cluster,
              advanceX:
                g.advance === 0
                  ? 0
                  : Math.round((g.advance * 1000) / upem) || 0,
              advanceY: 0,
              offsetX: g.x === 0 ? 0 : Math.round((g.x * 1000) / upem) || 0,
              offsetY: g.y === 0 ? 0 : Math.round((g.y * 1000) / upem) || 0,
            }),
          );
        }
      } else {
        const segments = segmentTextByFontCoverage(text, ids!, (id, cp) =>
          this.#face(id).font.characters.has(cp),
        );
        for (let s = 0; s < segments.length; s += 1) {
          const { fontId, start, end } = segments[s];
          const face = this.#face(fontId);
          const upem = face.font.unitsPerEm;
          const placed = position(
            face,
            text.slice(start, end),
            query,
            features,
            budget,
          );
          for (let i = 0; i < placed.length; i += 1) {
            const g = placed[i];
            glyphs.push(
              Object.freeze({
                glyphId: g.id,
                cluster: start + g.cluster,
                advanceX:
                  g.advance === 0
                    ? 0
                    : Math.round((g.advance * 1000) / upem) || 0,
                advanceY: 0,
                offsetX: g.x === 0 ? 0 : Math.round((g.x * 1000) / upem) || 0,
                offsetY: g.y === 0 ? 0 : Math.round((g.y * 1000) / upem) || 0,
                fontId,
              }),
            );
          }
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

  /** Place native quadratic or cubic contours in horizontal scene coordinates. */
  paths(query: ShapeQuery, size = 1): Path[] {
    if (!(size > 0 && Number.isFinite(size)))
      throw new RangeError("Font size must be positive and finite.");
    const paths: Path[] = [];
    const budget = new WorkBudget(query.text.length * 16);
    for (const run of this.shape(query)) {
      const rtl = run.direction === "rtl";
      let pen = rtl ? run.glyphs.reduce((sum, g) => sum + g.advanceX, 0) : 0;
      for (const g of run.glyphs) {
        const { font, outlines } = this.#face(g.fontId ?? query.fontId);
        let commands = outlines.get(g.glyphId);
        if (!commands) {
          commands = font.outline(g.glyphId);
          outlines.set(g.glyphId, commands);
        }
        budget.spend(commands.length);
        if (rtl) pen -= g.advanceX;
        if (commands.length) {
          const path = new Path();
          const x = (v: number) =>
            size * ((pen + g.offsetX) / 1000 + v / font.unitsPerEm);
          const y = (v: number) =>
            size * (g.offsetY / 1000 + v / font.unitsPerEm);
          for (const c of commands) {
            switch (c.type) {
              case "M":
                path.moveTo(x(c.x), y(c.y));
                break;
              case "L":
                path.lineTo(x(c.x), y(c.y));
                break;
              case "Q":
                path.quadraticCurveTo(x(c.x1), y(c.y1), x(c.x), y(c.y));
                break;
              case "C":
                path.cubicCurveTo(
                  x(c.x1),
                  y(c.y1),
                  x(c.x2),
                  y(c.y2),
                  x(c.x),
                  y(c.y),
                );
                break;
              case "Z":
                path.close();
                break;
            }
          }
          paths.push(path);
        }
        if (!rtl) pen += g.advanceX;
      }
    }
    return paths;
  }

  /** Build a flat or extruded mesh from the positioned run. */
  geometry(
    query: ShapeQuery,
    options: Pick<TypefaceGeometryOptions, "size" | "depth" | "tolerance"> = {},
  ) {
    return geometryFromGlyphPaths(this.paths(query, options.size), options);
  }

  dispose() {
    this.#fonts.clear();
    this.#disposed = true;
  }
}
