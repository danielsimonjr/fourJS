/**
 * Pure TypeScript built-in WGSL & GLSL shader language service for
 * `@fourjs/ui/editor`: live syntax diagnostics, outline symbols, folding
 * ranges, indentation-aware formatting, hover documentation, and completions
 * without external worker processes.
 */

import {
  getDefaultMarkerService,
  type IMarkerData,
  type MarkerService,
} from "../model/markers.js";
import { Range, type IPosition, type IRange } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import { MarkerSeverity, type EditorDisposable } from "../model/uri-events.js";
import { FoldingRangeKind, type FoldingRange } from "./folding-indent.js";
import type { FormattingOptions, TextEdit } from "./language-config.js";
import type { LanguageRegistry } from "./language-registry.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import {
  CompletionItemInsertTextRule,
  CompletionItemKind,
  SymbolKind,
  type CompletionItem,
  type DocumentSymbol,
} from "./provider-types.js";

/** Shader dialect supported by {@link analyzeShaderText} and {@link registerShaderLanguageFeatures}. */
export type ShaderDialect = "wgsl" | "glsl";

/** Structural analysis snapshot returned by {@link analyzeShaderText}. */
export interface ShaderAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
}

/** Options accepted by {@link registerShaderLanguageFeatures}. */
export interface ShaderLanguageFeaturesOptions {
  /** Marker service for live diagnostics; defaults to the global marker service. */
  readonly markerService?: MarkerService;
  /** Marker owner string; defaults to `"shader-service"`. */
  readonly owner?: string;
}

/** Disposable registration handle returned by {@link registerShaderLanguageFeatures}. */
export interface ShaderLanguageFeaturesHandle extends EditorDisposable {
  /** Attaches live syntax diagnostics to a text model and returns a detach handle. */
  attachModel(model: ITextModel): EditorDisposable;
}

const MAX_NESTING_DEPTH = 64;

const WGSL_ATTRIBUTES: Readonly<Record<string, string>> = {
  align: "Specifies explicit byte alignment for a struct member.",
  binding: "Binds a resource variable to a bind group slot index.",
  builtin: "Maps a parameter or struct member to a WGSL built-in value.",
  compute: "Marks a compute shader entry point.",
  const: "Marks a compile-time constant evaluation.",
  diagnostic: "Controls diagnostic severity for a scope or statement.",
  fragment: "Marks a fragment shader entry point.",
  group: "Assigns a resource variable to a bind group index.",
  id: "Assigns a numeric pipeline override constant identifier.",
  interpolate:
    "Controls fragment input interpolation (flat, perspective, linear).",
  invariant: "Guarantees invariant position output across shaders.",
  location: "Assigns a user-defined vertex/fragment interface location.",
  must_use: "Warns if a function return value is discarded.",
  size: "Specifies explicit byte size for a struct member.",
  vertex: "Marks a vertex shader entry point.",
  workgroup_size:
    "Declares the local workgroup dimensions `(x, y, z)` for `@compute`.",
};

const SHARED_BUILTIN_DOCS: Readonly<Record<string, string>> = {
  abs: "`abs(x)` — Component-wise absolute value.",
  acos: "`acos(x)` — Arc cosine in radians.",
  asin: "`asin(x)` — Arc sine in radians.",
  atan: "`atan(y)` / `atan(y, x)` — Arc tangent in radians.",
  ceil: "`ceil(x)` — Rounds each component up to the nearest integer.",
  clamp: "`clamp(x, minVal, maxVal)` — Constrains `x` to `[minVal, maxVal]`.",
  cos: "`cos(x)` — Cosine of angle in radians.",
  cross: "`cross(a, b)` — 3D vector cross product.",
  degrees: "`degrees(radians)` — Converts radians to degrees.",
  distance: "`distance(a, b)` — Euclidean distance between two points.",
  dot: "`dot(a, b)` — Vector dot product.",
  exp: "`exp(x)` — Natural exponential `e^x`.",
  exp2: "`exp2(x)` — Base-2 exponential `2^x`.",
  floor: "`floor(x)` — Rounds each component down to the nearest integer.",
  fract: "`fract(x)` — Fractional part `x - floor(x)`.",
  inverseSqrt: "`inverseSqrt(x)` — Reciprocal square root `1 / sqrt(x)`.",
  length: "`length(v)` — Euclidean length of vector `v`.",
  log: "`log(x)` — Natural logarithm.",
  log2: "`log2(x)` — Base-2 logarithm.",
  max: "`max(a, b)` — Component-wise maximum.",
  min: "`min(a, b)` — Component-wise minimum.",
  mix: "`mix(a, b, t)` — Linear interpolation `a * (1 - t) + b * t`.",
  normalize: "`normalize(v)` — Returns a unit-length vector parallel to `v`.",
  pow: "`pow(x, y)` — Raises `x` to the power `y`.",
  radians: "`radians(degrees)` — Converts degrees to radians.",
  reflect:
    "`reflect(I, N)` — Reflects incident vector `I` across unit normal `N`.",
  refract:
    "`refract(I, N, eta)` — Refracts incident vector `I` with ratio `eta`.",
  round: "`round(x)` — Rounds each component to the nearest integer.",
  sign: "`sign(x)` — Returns `-1`, `0`, or `+1` per component.",
  sin: "`sin(x)` — Sine of angle in radians.",
  smoothstep:
    "`smoothstep(edge0, edge1, x)` — Smooth Hermite interpolation in `[0, 1]`.",
  sqrt: "`sqrt(x)` — Square root.",
  step: "`step(edge, x)` — Returns `0.0` if `x < edge`, else `1.0`.",
  tan: "`tan(x)` — Tangent of angle in radians.",
};

const WGSL_DOCS: Readonly<Record<string, string>> = {
  ...SHARED_BUILTIN_DOCS,
  f16: "16-bit IEEE 754 floating-point scalar.",
  f32: "32-bit IEEE 754 floating-point scalar.",
  i32: "32-bit signed integer scalar.",
  u32: "32-bit unsigned integer scalar.",
  bool: "Boolean scalar (`true` or `false`).",
  vec2f: "2-component `f32` vector (`vec2<f32>`).",
  vec3f: "3-component `f32` vector (`vec3<f32>`).",
  vec4f: "4-component `f32` vector (`vec4<f32>`).",
  mat3x3f: "3×3 `f32` matrix (`mat3x3<f32>`).",
  mat4x4f: "4×4 `f32` matrix (`mat4x4<f32>`).",
  texture_2d: "Sampled 2D texture resource.",
  texture_cube: "Sampled cube map texture resource.",
  sampler: "Filtering texture sampler.",
  textureSample:
    "`textureSample(t, s, coords)` — Samples a texture with implicit derivatives.",
  textureSampleLevel:
    "`textureSampleLevel(t, s, coords, level)` — Samples a texture at an explicit mip level.",
  textureLoad:
    "`textureLoad(t, coords, level)` — Loads a single unfiltered texel.",
  dpdx: "`dpdx(e)` — Partial derivative with respect to window X coordinate.",
  dpdy: "`dpdy(e)` — Partial derivative with respect to window Y coordinate.",
  select:
    "`select(falseVal, trueVal, cond)` — Selects per component based on `cond`.",
  workgroupBarrier:
    "Synchronizes execution and workgroup memory within a compute workgroup.",
  storageBarrier:
    "Synchronizes storage buffer memory accesses within a compute workgroup.",
};

const GLSL_DOCS: Readonly<Record<string, string>> = {
  ...SHARED_BUILTIN_DOCS,
  float: "32-bit floating-point scalar.",
  int: "32-bit signed integer scalar.",
  uint: "32-bit unsigned integer scalar.",
  bool: "Boolean scalar (`true` or `false`).",
  vec2: "2-component floating-point vector.",
  vec3: "3-component floating-point vector.",
  vec4: "4-component floating-point vector.",
  mat3: "3×3 floating-point matrix.",
  mat4: "4×4 floating-point matrix.",
  sampler2D: "2D texture sampler.",
  samplerCube: "Cube map texture sampler.",
  texture:
    "`texture(sampler, coord)` — Samples a texture with implicit derivatives.",
  textureLod:
    "`textureLod(sampler, coord, lod)` — Samples a texture at an explicit mip level.",
  texelFetch:
    "`texelFetch(sampler, P, lod)` — Fetches an unfiltered texel by integer coordinates.",
  dFdx: "`dFdx(p)` — Partial derivative with respect to window X coordinate.",
  dFdy: "`dFdy(p)` — Partial derivative with respect to window Y coordinate.",
  gl_Position: "Built-in vertex shader clip-space output position (`vec4`).",
  gl_FragCoord: "Built-in fragment window-relative coordinates (`vec4`).",
  gl_FrontFacing:
    "Built-in boolean indicating whether the fragment belongs to a front-facing primitive.",
};

const WGSL_KEYWORDS = [
  "alias",
  "break",
  "case",
  "const",
  "continue",
  "default",
  "discard",
  "else",
  "fn",
  "for",
  "if",
  "let",
  "loop",
  "override",
  "return",
  "struct",
  "switch",
  "var",
  "while",
] as const;

const GLSL_KEYWORDS = [
  "attribute",
  "break",
  "const",
  "continue",
  "discard",
  "do",
  "else",
  "flat",
  "for",
  "highp",
  "if",
  "in",
  "inout",
  "layout",
  "lowp",
  "mediump",
  "out",
  "precision",
  "return",
  "smooth",
  "struct",
  "uniform",
  "varying",
  "void",
  "while",
] as const;

const GLSL_SKIP_CALLS = /* @__PURE__ */ new Set([
  "if",
  "for",
  "while",
  "switch",
  "return",
  "layout",
]);

function makeRange(
  startLine: number,
  startColumn: number,
  endLine: number,
  endColumn: number,
): IRange {
  return {
    startLineNumber: startLine,
    startColumn,
    endLineNumber: endLine,
    endColumn,
  };
}

interface BraceFrame {
  readonly ch: "(" | "[" | "{";
  readonly line: number;
  readonly col: number;
}

function matchingOpen(close: ")" | "]" | "}"): "(" | "[" | "{" {
  if (close === ")") return "(";
  if (close === "]") return "[";
  return "{";
}

/** GLSL versions without a profile suffix: GLSL ES 1.00 and desktop GLSL. */
const GLSL_VERSIONS: ReadonlySet<string> = new Set(
  "100 110 120 130 140 150 330 400 410 420 430 440 450 460".split(" "),
);
/** GLSL ES versions that require the `es` suffix. */
const GLSL_ES_VERSIONS: ReadonlySet<string> = new Set(["300", "310", "320"]);

/** Whether `arg` is a `#version` argument that a GLSL or GLSL ES compiler accepts. */
function isGlslVersion(arg: string): boolean {
  const match = /^(\d+)(?:\s+(es|core|compatibility))?$/.exec(arg);
  if (!match) return false;
  const [, version, profile] = match;
  if (profile === "es") return GLSL_ES_VERSIONS.has(version);
  return (
    GLSL_VERSIONS.has(version) &&
    // Profiles were added in desktop GLSL 1.50.
    (profile === undefined || Number(version) >= 150)
  );
}

/**
 * Replaces every comment character with a space, so that columns stay valid.
 * WGSL block comments nest. GLSL block comments do not.
 */
function maskComments(
  lines: readonly string[],
  dialect: ShaderDialect,
): string[] {
  let depth = 0;
  return lines.map((line) => {
    let masked = "";
    for (let i = 0; i < line.length; i++) {
      const pair = line.slice(i, i + 2);
      if (depth === 0 && pair === "//")
        return masked + " ".repeat(line.length - i);
      if (pair === "/*" && (depth === 0 || dialect === "wgsl")) {
        depth++;
        masked += "  ";
        i++;
      } else if (pair === "*/" && depth > 0) {
        depth--;
        masked += "  ";
        i++;
      } else masked += depth > 0 ? " " : line[i];
    }
    return masked;
  });
}

function findMatchingBraceEndLine(
  lines: readonly string[],
  startLineIndex: number,
): number {
  let depth = 0;
  let seenOpen = false;
  for (let i = startLineIndex; i < lines.length; i++) {
    const line = lines[i];
    for (let j = 0; j < line.length; j++) {
      if (line[j] === "{") {
        depth++;
        seenOpen = true;
      } else if (line[j] === "}") {
        depth--;
        if (seenOpen && depth <= 0) return i + 1;
      }
    }
  }
  return startLineIndex + 1;
}

function makeSymbol(
  name: string,
  detail: string,
  kind: SymbolKind,
  lineNumber: number,
  nameCol: number,
  endLineNumber: number,
  endColumn: number,
): DocumentSymbol {
  return {
    name,
    detail,
    kind,
    tags: [],
    range: makeRange(lineNumber, 1, endLineNumber, Math.max(1, endColumn)),
    selectionRange: makeRange(
      lineNumber,
      nameCol,
      lineNumber,
      nameCol + name.length,
    ),
  };
}

function collectWgslSymbols(lines: readonly string[]): DocumentSymbol[] {
  const symbols: DocumentSymbol[] = [];
  const fnRe = /^\s*fn\s+([A-Za-z_]\w*)\b/;
  const structRe = /^\s*struct\s+([A-Za-z_]\w*)\b/;
  const varRe = /^\s*var(?:<([^>]+)>)?\s+([A-Za-z_]\w*)\b/;
  const constRe = /^\s*(const|override)\s+([A-Za-z_]\w*)\b/;
  const aliasRe = /^\s*alias\s+([A-Za-z_]\w*)\b/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;
    let m: RegExpExecArray | null;
    if ((m = fnRe.exec(line))) {
      const endLine = findMatchingBraceEndLine(lines, i);
      symbols.push(
        makeSymbol(
          m[1],
          "fn",
          SymbolKind.Function,
          lineNum,
          line.indexOf(m[1]) + 1,
          endLine,
          (lines[endLine - 1]?.length ?? 0) + 1,
        ),
      );
    } else if ((m = structRe.exec(line))) {
      const endLine = findMatchingBraceEndLine(lines, i);
      symbols.push(
        makeSymbol(
          m[1],
          "struct",
          SymbolKind.Struct,
          lineNum,
          line.indexOf(m[1]) + 1,
          endLine,
          (lines[endLine - 1]?.length ?? 0) + 1,
        ),
      );
    } else if ((m = varRe.exec(line))) {
      symbols.push(
        makeSymbol(
          m[2],
          m[1] ? `var<${m[1]}>` : "var",
          SymbolKind.Variable,
          lineNum,
          line.indexOf(m[2]) + 1,
          lineNum,
          line.length + 1,
        ),
      );
    } else if ((m = constRe.exec(line))) {
      symbols.push(
        makeSymbol(
          m[2],
          m[1],
          SymbolKind.Constant,
          lineNum,
          line.indexOf(m[2]) + 1,
          lineNum,
          line.length + 1,
        ),
      );
    } else if ((m = aliasRe.exec(line))) {
      symbols.push(
        makeSymbol(
          m[1],
          "alias",
          SymbolKind.TypeParameter,
          lineNum,
          line.indexOf(m[1]) + 1,
          lineNum,
          line.length + 1,
        ),
      );
    }
  }
  return symbols;
}

function collectGlslSymbols(lines: readonly string[]): DocumentSymbol[] {
  const symbols: DocumentSymbol[] = [];
  const defineRe = /^\s*#\s*define\s+([A-Za-z_]\w*)\b/;
  const structRe = /^\s*struct\s+([A-Za-z_]\w*)\b/;
  const qualVarRe =
    /^\s*(?:layout\s*\([^)]*\)\s*)?(uniform|in|out|attribute|varying)\s+(?:(?:highp|mediump|lowp)\s+)?([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\b/;
  const fnRe =
    /^\s*(?:(?:highp|mediump|lowp)\s+)?([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*\(/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;
    let m: RegExpExecArray | null;
    if ((m = defineRe.exec(line))) {
      symbols.push(
        makeSymbol(
          m[1],
          "#define",
          SymbolKind.Constant,
          lineNum,
          line.indexOf(m[1]) + 1,
          lineNum,
          line.length + 1,
        ),
      );
    } else if ((m = structRe.exec(line))) {
      const endLine = findMatchingBraceEndLine(lines, i);
      symbols.push(
        makeSymbol(
          m[1],
          "struct",
          SymbolKind.Struct,
          lineNum,
          line.indexOf(m[1]) + 1,
          endLine,
          (lines[endLine - 1]?.length ?? 0) + 1,
        ),
      );
    } else if ((m = qualVarRe.exec(line))) {
      symbols.push(
        makeSymbol(
          m[3],
          `${m[1]} ${m[2]}`,
          SymbolKind.Variable,
          lineNum,
          line.indexOf(m[3]) + 1,
          lineNum,
          line.length + 1,
        ),
      );
    } else if ((m = fnRe.exec(line))) {
      if (GLSL_SKIP_CALLS.has(m[1]) || GLSL_SKIP_CALLS.has(m[2])) continue;
      if (!line.includes("{") && line.trimEnd().endsWith(";")) continue;
      const endLine = findMatchingBraceEndLine(lines, i);
      symbols.push(
        makeSymbol(
          m[2],
          `${m[1]} ${m[2]}()`,
          SymbolKind.Function,
          lineNum,
          line.indexOf(m[2]) + 1,
          endLine,
          (lines[endLine - 1]?.length ?? 0) + 1,
        ),
      );
    }
  }
  return symbols;
}

/**
 * Parses a WGSL or GLSL shader source string and returns syntax diagnostics,
 * outline symbols, and multi-line folding ranges.
 */
export function analyzeShaderText(
  text: string,
  dialect: ShaderDialect,
): ShaderAnalysisResult {
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const diagnostics: IMarkerData[] = [];
  const foldingRanges: FoldingRange[] = [];
  const stack: BraceFrame[] = [];
  const code = maskComments(lines, dialect);
  let commentDepth = 0;
  let blockCommentStartLine = 1;
  let depthOverflowReported = false;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const lineNum = lineIdx + 1;

    if (dialect === "glsl") {
      const versionMatch = /^\s*#\s*version\b(.*)$/.exec(code[lineIdx]);
      if (versionMatch) {
        const arg = versionMatch[1].trim();
        if (!isGlslVersion(arg)) {
          diagnostics.push({
            severity: MarkerSeverity.Error,
            message: `Invalid GLSL #version directive: '${arg}'.`,
            startLineNumber: lineNum,
            startColumn: 1,
            endLineNumber: lineNum,
            endColumn: Math.max(2, line.length + 1),
          });
        }
      }
    }

    for (let col = 0; col < line.length; col++) {
      const ch = line[col];
      const next = line[col + 1];

      if (commentDepth > 0) {
        if (dialect === "wgsl" && ch === "/" && next === "*") {
          commentDepth++;
          col++;
        } else if (ch === "*" && next === "/") {
          commentDepth--;
          if (commentDepth === 0 && lineNum > blockCommentStartLine) {
            foldingRanges.push({
              start: blockCommentStartLine,
              end: lineNum,
              kind: FoldingRangeKind.Comment,
            });
          }
          col++;
        }
        continue;
      }

      if (ch === "/" && next === "/") break;
      if (ch === "/" && next === "*") {
        commentDepth = 1;
        blockCommentStartLine = lineNum;
        col++;
        continue;
      }

      if (dialect === "wgsl" && ch === "@") {
        const attrMatch = /^@([A-Za-z_]\w*)/.exec(line.slice(col));
        if (attrMatch) {
          const attrName = attrMatch[1];
          if (!Object.hasOwn(WGSL_ATTRIBUTES, attrName)) {
            diagnostics.push({
              severity: MarkerSeverity.Warning,
              message: `Unknown WGSL attribute '@${attrName}'.`,
              startLineNumber: lineNum,
              startColumn: col + 1,
              endLineNumber: lineNum,
              endColumn: col + 1 + attrMatch[0].length,
            });
          }
          col += attrMatch[0].length - 1;
          continue;
        }
      }

      if (ch === "(" || ch === "[" || ch === "{") {
        if (stack.length >= MAX_NESTING_DEPTH) {
          if (!depthOverflowReported) {
            depthOverflowReported = true;
            diagnostics.push({
              severity: MarkerSeverity.Error,
              message: `Nesting depth exceeds maximum of ${MAX_NESTING_DEPTH}.`,
              startLineNumber: lineNum,
              startColumn: col + 1,
              endLineNumber: lineNum,
              endColumn: col + 2,
            });
          }
        }
        stack.push({ ch, line: lineNum, col: col + 1 });
      } else if (ch === ")" || ch === "]" || ch === "}") {
        const expected = matchingOpen(ch);
        const top = stack[stack.length - 1];
        if (!top || top.ch !== expected) {
          diagnostics.push({
            severity: MarkerSeverity.Error,
            message: `Mismatched delimiter '${ch}'.`,
            startLineNumber: lineNum,
            startColumn: col + 1,
            endLineNumber: lineNum,
            endColumn: col + 2,
          });
          if (top && ch === "}") {
            // Unwind inner unclosed parentheses/brackets on block close.
            while (stack.length > 0 && stack[stack.length - 1].ch !== "{") {
              stack.pop();
            }
            if (stack.length > 0 && stack[stack.length - 1].ch === "{") {
              stack.pop();
            }
          }
        } else {
          const popped = stack.pop()!;
          if (popped.ch === "{" && lineNum > popped.line) {
            foldingRanges.push({
              start: popped.line,
              end: lineNum,
            });
          }
        }
      }
    }
  }

  if (commentDepth > 0) {
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: "Unclosed block comment '/*'.",
      startLineNumber: blockCommentStartLine,
      startColumn: 1,
      endLineNumber: lines.length,
      endColumn: Math.max(2, (lines[lines.length - 1]?.length ?? 0) + 1),
    });
  }

  for (const unclosed of stack) {
    diagnostics.push({
      severity: MarkerSeverity.Error,
      message: `Unclosed delimiter '${unclosed.ch}'.`,
      startLineNumber: unclosed.line,
      startColumn: unclosed.col,
      endLineNumber: unclosed.line,
      endColumn: unclosed.col + 1,
    });
  }

  const symbols =
    dialect === "wgsl" ? collectWgslSymbols(code) : collectGlslSymbols(code);
  return { diagnostics, symbols, foldingRanges };
}

/**
 * Formats WGSL or GLSL shader source with deterministic indentation while
 * preserving comments and keeping preprocessor directives flush-left. Pass
 * `"wgsl"` as `dialect` for source with nested block comments.
 */
export function formatShaderText(
  text: string,
  options: FormattingOptions = { tabSize: 2, insertSpaces: true },
  dialect: ShaderDialect = "glsl",
): string {
  const indentUnit = options.insertSpaces
    ? " ".repeat(Math.max(1, options.tabSize))
    : "\t";
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const code = maskComments(lines, dialect);
  const output: string[] = [];
  let depth = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const source = code[i].trimStart();
    if (trimmed.length === 0) {
      output.push("");
      continue;
    }
    if (source.startsWith("#")) {
      output.push(trimmed);
      continue;
    }

    const leadingCloses = /^}*/.exec(source)![0].length;
    output.push(
      indentUnit.repeat(Math.max(0, depth - leadingCloses)) + trimmed,
    );

    for (const ch of source) {
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
    }
    depth = Math.max(0, depth);
  }
  return output.join("\n");
}

function wordRangeAt(
  model: ITextModel,
  position: IPosition,
): { word: string; range: IRange; prefixChar: string } {
  const line = model.getLineContent(position.lineNumber);
  const idx = Math.max(0, Math.min(line.length, position.column - 1));
  let start = idx;
  while (start > 0 && /\w/.test(line[start - 1])) start--;
  let end = idx;
  while (end < line.length && /\w/.test(line[end])) end++;
  return {
    word: line.slice(start, end),
    range: makeRange(
      position.lineNumber,
      start + 1,
      position.lineNumber,
      end + 1,
    ),
    prefixChar: start > 0 ? line[start - 1] : "",
  };
}

function buildCompletions(
  model: ITextModel,
  position: IPosition,
  dialect: ShaderDialect,
): CompletionItem[] {
  const { range, prefixChar } = wordRangeAt(model, position);
  if (dialect === "wgsl" && prefixChar === "@") {
    return Object.entries(WGSL_ATTRIBUTES).map(([label, doc]) => ({
      label,
      kind: CompletionItemKind.Keyword,
      detail: `@${label}`,
      documentation: { value: doc },
      insertText: label,
      range,
    }));
  }

  const items: CompletionItem[] = [];
  const seen = new Set<string>();
  const keywords = dialect === "wgsl" ? WGSL_KEYWORDS : GLSL_KEYWORDS;
  for (const kw of keywords) {
    seen.add(kw);
    items.push({
      label: kw,
      kind: CompletionItemKind.Keyword,
      insertText: kw,
      range,
    });
  }

  const docs = dialect === "wgsl" ? WGSL_DOCS : GLSL_DOCS;
  for (const [name, doc] of Object.entries(docs)) {
    if (seen.has(name)) continue;
    seen.add(name);
    const isFn = doc.startsWith("`");
    items.push({
      label: name,
      kind: isFn ? CompletionItemKind.Function : CompletionItemKind.Struct,
      documentation: { value: doc },
      insertText: isFn ? `${name}($1)` : name,
      insertTextRules: isFn
        ? CompletionItemInsertTextRule.InsertAsSnippet
        : CompletionItemInsertTextRule.None,
      range,
    });
  }

  const analysis = analyzeShaderText(model.getValue(), dialect);
  for (const sym of analysis.symbols) {
    if (seen.has(sym.name)) continue;
    seen.add(sym.name);
    items.push({
      label: sym.name,
      kind:
        sym.kind === SymbolKind.Function
          ? CompletionItemKind.Function
          : sym.kind === SymbolKind.Struct
            ? CompletionItemKind.Struct
            : CompletionItemKind.Variable,
      detail: sym.detail,
      insertText: sym.name,
      range,
    });
  }
  return items;
}

/**
 * Registers built-in WGSL and GLSL completion, hover, outline symbol, folding,
 * formatting, and optional live diagnostic features on {@link registry}.
 */
export function registerShaderLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: ShaderLanguageFeaturesOptions = {},
): ShaderLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "shader-service";
  const disposables: EditorDisposable[] = [];

  for (const dialect of ["wgsl", "glsl"] as const) {
    const docs = dialect === "wgsl" ? WGSL_DOCS : GLSL_DOCS;

    disposables.push(
      registry.registerCompletionItemProvider(dialect, {
        triggerCharacters: dialect === "wgsl" ? ["@"] : ["#"],
        provideCompletionItems(model, position) {
          return {
            suggestions: buildCompletions(model, position, dialect),
          };
        },
      }),
    );

    disposables.push(
      registry.registerHoverProvider(dialect, {
        provideHover(model, position) {
          const { word, range, prefixChar } = wordRangeAt(model, position);
          if (!word) return null;
          if (
            dialect === "wgsl" &&
            prefixChar === "@" &&
            Object.hasOwn(WGSL_ATTRIBUTES, word)
          ) {
            return {
              range,
              contents: [{ value: `**@${word}** — ${WGSL_ATTRIBUTES[word]}` }],
            };
          }
          if (Object.hasOwn(docs, word)) {
            return {
              range,
              contents: [{ value: docs[word] }],
            };
          }
          const analysis = analyzeShaderText(model.getValue(), dialect);
          const local = analysis.symbols.find((s) => s.name === word);
          if (local) {
            return {
              range,
              contents: [
                { value: `**${local.name}** (${local.detail || dialect})` },
              ],
            };
          }
          return null;
        },
      }),
    );

    disposables.push(
      registry.registerDocumentSymbolProvider(dialect, {
        provideDocumentSymbols(model) {
          return analyzeShaderText(model.getValue(), dialect).symbols;
        },
      }),
    );

    disposables.push(
      registry.registerFoldingRangeProvider(dialect, {
        provideFoldingRanges(model) {
          return analyzeShaderText(model.getValue(), dialect).foldingRanges;
        },
      }),
    );

    disposables.push(
      registry.registerDocumentFormattingEditProvider(dialect, {
        provideDocumentFormattingEdits(model, fmtOptions): TextEdit[] {
          const formatted = formatShaderText(
            model.getValue(),
            fmtOptions,
            dialect,
          );
          const lastLine = model.getLineCount();
          const lastCol = model.getLineMaxColumn(lastLine);
          return [
            {
              range: new Range(1, 1, lastLine, lastCol),
              text: formatted,
            },
          ];
        },
      }),
    );
  }

  return {
    attachModel(model: ITextModel): EditorDisposable {
      const sync = () => {
        const lang = model.getLanguageId();
        if (lang !== "wgsl" && lang !== "glsl") {
          markerService.setModelMarkers(model, owner, []);
          return;
        }
        const { diagnostics } = analyzeShaderText(model.getValue(), lang);
        markerService.setModelMarkers(model, owner, diagnostics);
      };
      sync();
      const sub = model.onDidChangeContent(sync);
      const langSub = model.onDidChangeLanguage(sync);
      return {
        dispose() {
          sub.dispose();
          langSub.dispose();
          markerService.setModelMarkers(model, owner, []);
        },
      };
    },
    dispose() {
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
