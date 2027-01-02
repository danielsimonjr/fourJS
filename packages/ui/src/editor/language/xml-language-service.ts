/**
 * Pure TypeScript built-in XML / SVG / MaterialX / Collada language service for
 * `@fourjs/ui/editor`: Monarch grammar, language configuration, structural
 * parser with live well-formedness & namespace diagnostics, hierarchical
 * outline symbols, folding ranges, deterministic pretty-printer, matching-tag
 * highlights, synchronized open/close tag rename, hover docs, and context-aware
 * completions without external workers.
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
import type { LanguageConfiguration, TextEdit } from "./language-config.js";
import type { LanguageRegistry } from "./language-registry.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import type { IMonarchLanguage } from "./monarch-tokenizer.js";
import {
  CompletionItemKind,
  DocumentHighlightKind,
  SymbolKind,
  type CompletionItem,
  type DocumentHighlight,
  type DocumentSymbol,
} from "./provider-types.js";

const MAX_NESTING_DEPTH = 64;

const XML_NAMED_ENTITIES = new Set<string>(["amp", "lt", "gt", "quot", "apos"]);

const XML_EXTENSIONS: readonly string[] = [
  ".xml",
  ".svg",
  ".dae",
  ".mtlx",
  ".3mf",
  ".amf",
  ".xhtml",
  ".xsd",
];

const XML_TAG_DOCS: Readonly<Record<string, string>> = {
  materialx:
    'MaterialX root document (`<materialx version="1.38">`) containing shader nodes, nodegraphs, and materials.',
  standard_surface:
    "Autodesk Standard Surface physically based shader node (`standard_surface`).",
  open_pbr_surface:
    "OpenPBR Surface physically based shader node (`open_pbr_surface`).",
  surfacematerial:
    "MaterialX surface material binding a `surfaceshader` and optional `displacementshader`.",
  nodegraph:
    "MaterialX reusable node graph grouping procedural texture and math nodes.",
  input:
    "Typed input port on a MaterialX node (`name`, `type`, `value`, or `nodename`).",
  output: "Typed output port exposed by a MaterialX `nodegraph`.",
  tiledimage:
    "MaterialX tiled 2D texture sampler node (`file`, `uvtiling`, `uvoffset`).",
  svg: "Scalable Vector Graphics root container (`viewBox`, `width`, `height`, `xmlns`).",
  g: "SVG grouping container applying shared transforms and presentation attributes.",
  path: "SVG general vector path defined by the `d` path-data command attribute.",
  rect: "SVG axis-aligned rectangle primitive (`x`, `y`, `width`, `height`, `rx`, `ry`).",
  circle: "SVG circle primitive (`cx`, `cy`, `r`).",
  defs: "SVG reusable definitions container for gradients, clip paths, masks, and symbols.",
  linearGradient:
    "SVG linear color gradient definition (`x1`, `y1`, `x2`, `y2`).",
  COLLADA:
    'COLLADA 3D asset exchange root container (`<COLLADA version="1.4.1">`).',
  asset: "COLLADA document metadata (authoring tool, unit scale, up_axis).",
  library_geometries:
    "COLLADA container for mesh and spline `<geometry>` definitions.",
  library_materials: "COLLADA container for `<material>` definitions.",
  library_visual_scenes: "COLLADA container for `<visual_scene>` scene graphs.",
  geometry: "COLLADA geometry asset containing a `<mesh>` or `<spline>`.",
  mesh: "COLLADA polygon mesh composed of `<source>`, `<vertices>`, and `<triangles>`/`<polylist>`.",
  node: "COLLADA scene-graph transform node holding matrices, geometry instances, or children.",
};

const XML_COMPLETION_TAGS: readonly string[] = Object.keys(XML_TAG_DOCS);

const XML_COMPLETION_ATTRIBUTES: readonly string[] = [
  "id",
  "name",
  "version",
  "xmlns",
  "type",
  "value",
  "nodename",
  "file",
  "viewBox",
  "width",
  "height",
  "d",
  "fill",
  "stroke",
  "transform",
  "url",
];

/** Monarch tokenizer grammar for XML, SVG, MaterialX, and Collada documents. */
export const XML_MONARCH_LANGUAGE: IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".xml",
  ignoreCase: false,
  tokenizer: {
    root: [
      [/<!--/, "comment", "@comment"],
      [/<!\[CDATA\[/, "metatag.cdata", "@cdata"],
      [/<\?[\w:-]+/, "metatag.pi", "@pi"],
      [/<![A-Za-z]+/, "metatag.doctype", "@doctype"],
      [/<\/[\w:-]+\s*>/, "tag"],
      [/<[\w:-]+/, "tag", "@tag"],
      [/&(?:#\d+|#x[0-9a-fA-F]+|[A-Za-z_][\w.-]*);/, "string.escape"],
      [/[^<&]+/, ""],
    ],
    comment: [
      [/-->/, "comment", "@pop"],
      [/[^-]+|-/, "comment"],
    ],
    cdata: [
      [/\]\]>/, "metatag.cdata", "@pop"],
      [/[^\]]+|\](?!\]>)/, "string"],
    ],
    pi: [
      [/\?>/, "metatag.pi", "@pop"],
      [/"[^"]*"/, "attribute.value"],
      [/'[^']*'/, "attribute.value"],
      [/[\w:-]+/, "attribute.name"],
      [/[^?>"'A-Za-z0-9_:-]+/, ""],
    ],
    doctype: [
      [/>/, "metatag.doctype", "@pop"],
      [/"[^"]*"/, "string"],
      [/'[^']*'/, "string"],
      [/[^>"']+/, "metatag.doctype"],
    ],
    tag: [
      [/\/?>/, "tag", "@pop"],
      [/"[^"]*"/, "attribute.value"],
      [/'[^']*'/, "attribute.value"],
      [/[\w:-]+/, "attribute.name"],
      [/=/, "delimiter"],
      [/\s+/, ""],
    ],
  },
};

/** Default editor language configuration for XML documents. */
export const XML_LANGUAGE_CONFIGURATION: LanguageConfiguration = {
  comments: {
    blockComment: ["<!--", "-->"],
  },
  brackets: [
    ["<!--", "-->"],
    ["<", ">"],
  ],
  autoClosingPairs: [
    { open: "<", close: ">" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
  surroundingPairs: [
    { open: "<", close: ">" },
    { open: '"', close: '"' },
    { open: "'", close: "'" },
  ],
};

/** Parsed XML element span recorded by {@link analyzeXmlText}. */
export interface XmlElementRecord {
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly selfClosing: boolean;
  readonly openNameRange: IRange;
  readonly closeNameRange: IRange | null;
  readonly range: IRange;
}

/** Structural analysis result returned by {@link analyzeXmlText}. */
export interface XmlAnalysisResult {
  readonly diagnostics: IMarkerData[];
  readonly symbols: DocumentSymbol[];
  readonly foldingRanges: FoldingRange[];
  readonly elements: XmlElementRecord[];
  readonly namespaces: ReadonlyMap<string, string>;
}

/** Formatting options accepted by {@link formatXmlText}. */
export interface XmlFormatOptions {
  /** Spaces per indent level when `insertSpaces` is true. Defaults to `2`. */
  readonly tabSize?: number;
  /** Use spaces (`true`) or tabs (`false`). Defaults to `true`. */
  readonly insertSpaces?: boolean;
}

/** Options accepted by {@link registerXmlLanguageFeatures}. */
export interface XmlLanguageFeaturesOptions {
  /** Marker service for live diagnostics; defaults to the global marker service. */
  readonly markerService?: MarkerService;
  /** Marker owner string; defaults to `"xml-service"`. */
  readonly owner?: string;
}

/** Disposable handle returned by {@link registerXmlLanguageFeatures}. */
export interface XmlLanguageFeaturesHandle extends EditorDisposable {
  /** Attaches live XML diagnostics to a text model. */
  attachModel(model: ITextModel): EditorDisposable;
}

interface InternalElement {
  readonly name: string;
  readonly attributes: Record<string, string>;
  readonly openStartOffset: number;
  readonly openNameStartOffset: number;
  readonly openNameEndOffset: number;
  readonly selfClosing: boolean;
  readonly scopeNamespaces: ReadonlyMap<string, string>;
  verbatim: boolean;
  hasCdata: boolean;
  contentParts: number;
  closeNameStartOffset: number | null;
  closeNameEndOffset: number | null;
  endOffset: number;
  readonly children: InternalElement[];
}

function buildLineStarts(text: string): number[] {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToPosition(
  lineStarts: readonly number[],
  offset: number,
): { lineNumber: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const lineIndex = Math.max(0, hi);
  return {
    lineNumber: lineIndex + 1,
    column: offset - lineStarts[lineIndex] + 1,
  };
}

function offsetsToRange(
  lineStarts: readonly number[],
  startOffset: number,
  endOffset: number,
): IRange {
  const start = offsetToPosition(lineStarts, startOffset);
  const end = offsetToPosition(lineStarts, Math.max(startOffset, endOffset));
  return {
    startLineNumber: start.lineNumber,
    startColumn: start.column,
    endLineNumber: end.lineNumber,
    endColumn: end.column,
  };
}

function pushDiagnostic(
  diagnostics: IMarkerData[],
  lineStarts: readonly number[],
  startOffset: number,
  endOffset: number,
  message: string,
  severity: MarkerSeverity = MarkerSeverity.Error,
): void {
  const range = offsetsToRange(lineStarts, startOffset, endOffset);
  diagnostics.push({
    severity,
    message,
    startLineNumber: range.startLineNumber,
    startColumn: range.startColumn,
    endLineNumber: range.endLineNumber,
    endColumn: range.endColumn,
    source: "xml",
  });
}

// XML 1.0 NameStartChar and the additional NameChar ranges.
const nameStartChar =
  /[A-Z_:a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}]/u;
const extraNameChar = /[-.0-9\u00B7\u0300-\u036F\u203F-\u2040]/u;
const xmlWhitespace = /[ \t\r\n]/;
const xmlNonWhitespace = /[^ \t\r\n]/;

function scanName(text: string, start: number): number {
  let i = start;
  while (i < text.length) {
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    if (!nameStartChar.test(ch) && (i === start || !extraNameChar.test(ch)))
      break;
    i += ch.length;
  }
  return i;
}

function isXmlCodePoint(codePoint: number): boolean {
  return (
    codePoint === 0x9 ||
    codePoint === 0xa ||
    codePoint === 0xd ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

/** Finds the end of markup, respecting quoted values and the DOCTYPE subset. */
function scanMarkupEnd(
  text: string,
  start: number,
  doctype = false,
  entities?: Set<string>,
): number {
  let quote = "";
  let inSubset = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (doctype && ch === "[") {
      inSubset = true;
    } else if (inSubset && ch === "]") {
      inSubset = false;
    } else if (inSubset && text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end === -1) return -1;
      i = end + 2;
    } else if (inSubset && text.startsWith("<?", i)) {
      const end = text.indexOf("?>", i + 2);
      if (end === -1) return -1;
      i = end + 1;
    } else if (
      inSubset &&
      text.startsWith("<!ENTITY", i) &&
      xmlWhitespace.test(text[i + 8] ?? "")
    ) {
      let name = i + 8;
      while (name < text.length && xmlWhitespace.test(text[name])) name++;
      const nameEnd = scanName(text, name);
      const end = scanMarkupEnd(text, nameEnd);
      if (end === -1) return -1;
      if (nameEnd > name && xmlWhitespace.test(text[nameEnd])) {
        entities?.add(text.slice(name, nameEnd));
      }
      i = end;
    } else if (ch === ">" && !inSubset) {
      return i;
    }
  }
  return -1;
}

function validateEntities(
  text: string,
  startOffset: number,
  endOffset: number,
  lineStarts: readonly number[],
  diagnostics: IMarkerData[],
  entities: ReadonlySet<string>,
): void {
  let i = startOffset;
  while (i < endOffset) {
    const amp = text.indexOf("&", i);
    if (amp === -1 || amp >= endOffset) break;
    const semi = text.indexOf(";", amp + 1);
    const body =
      semi !== -1 && semi < endOffset ? text.slice(amp + 1, semi) : null;
    if (body === null || body.length === 0 || /[\s&<]/.test(body)) {
      pushDiagnostic(
        diagnostics,
        lineStarts,
        amp,
        Math.min(endOffset, amp + 1),
        "Unterminated XML entity reference",
      );
      i = amp + 1;
      continue;
    }
    if (body.startsWith("#")) {
      const isHex = body.startsWith("#x");
      const digits = isHex ? body.slice(2) : body.slice(1);
      const validPattern = isHex
        ? /^[0-9a-fA-F]+$/.test(digits)
        : /^\d+$/.test(digits);
      const codePoint = validPattern
        ? Number.parseInt(digits, isHex ? 16 : 10)
        : Number.NaN;
      if (!isXmlCodePoint(codePoint)) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          amp,
          semi + 1,
          `Invalid character reference "&${body};"`,
        );
      }
    } else if (!entities.has(body)) {
      pushDiagnostic(
        diagnostics,
        lineStarts,
        amp,
        semi + 1,
        `Unknown XML entity "&${body};"`,
      );
    }
    i = semi + 1;
  }
}

function elementDetail(attributes: Readonly<Record<string, string>>): string {
  const parts: string[] = [];
  if (typeof attributes.id === "string") {
    parts.push(`id="${attributes.id}"`);
  }
  if (typeof attributes.name === "string") {
    parts.push(`name="${attributes.name}"`);
  }
  return parts.join(" ");
}

function toDocumentSymbol(
  el: InternalElement,
  lineStarts: readonly number[],
): DocumentSymbol {
  return {
    name: el.name,
    detail: elementDetail(el.attributes),
    kind: SymbolKind.Object,
    range: offsetsToRange(lineStarts, el.openStartOffset, el.endOffset),
    selectionRange: offsetsToRange(
      lineStarts,
      el.openNameStartOffset,
      el.openNameEndOffset,
    ),
    children: el.children.map((child) => toDocumentSymbol(child, lineStarts)),
  };
}

/**
 * Registers the `xml` language ID (covering `.xml`, `.svg`, `.dae`, `.mtlx`,
 * `.3mf`, `.amf`, `.xhtml`, `.xsd`), its configuration, and Monarch grammar.
 */
export function registerXmlLanguage(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
): EditorDisposable {
  const alreadyRegistered = registry
    .getLanguages()
    .some((lang) => lang.id === "xml");
  if (!alreadyRegistered) {
    registry.register({
      id: "xml",
      aliases: ["XML", "xml", "SVG", "MaterialX", "COLLADA"],
      extensions: [...XML_EXTENSIONS],
      mimetypes: ["application/xml", "text/xml", "image/svg+xml"],
    });
  }
  const configDisp = registry.setLanguageConfiguration(
    "xml",
    XML_LANGUAGE_CONFIGURATION,
  );
  const tokensDisp = registry.setMonarchTokensProvider(
    "xml",
    XML_MONARCH_LANGUAGE,
  );
  let disposed = false;
  return {
    dispose(): void {
      if (disposed) return;
      disposed = true;
      configDisp.dispose();
      tokensDisp.dispose();
    },
  };
}

/**
 * Parses an XML / SVG / MaterialX / Collada document and extracts
 * well-formedness & namespace diagnostics, hierarchical outline symbols,
 * folding ranges, element spans, and declared namespace bindings.
 */
export function analyzeXmlText(text: string): XmlAnalysisResult {
  return scanXmlText(text).analysis;
}

function scanXmlText(text: string) {
  const lineStarts = buildLineStarts(text);
  const diagnostics: IMarkerData[] = [];
  const foldingRanges: FoldingRange[] = [];
  const elements: XmlElementRecord[] = [];
  const namespaces = new Map<string, string>();
  const entities = new Set(XML_NAMED_ENTITIES);
  const verbatim = new Map<number, number>();
  const roots: InternalElement[] = [];
  const stack: InternalElement[] = [];
  let rootCount = 0;
  let reportedDepthOverflow = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const len = text.length;

  const finalizeElement = (el: InternalElement): void => {
    if (el.verbatim || (el.hasCdata && el.contentParts > 1)) {
      verbatim.set(el.openStartOffset, el.endOffset);
    }
    const range = offsetsToRange(lineStarts, el.openStartOffset, el.endOffset);
    const openNameRange = offsetsToRange(
      lineStarts,
      el.openNameStartOffset,
      el.openNameEndOffset,
    );
    const closeNameRange =
      el.closeNameStartOffset !== null && el.closeNameEndOffset !== null
        ? offsetsToRange(
            lineStarts,
            el.closeNameStartOffset,
            el.closeNameEndOffset,
          )
        : null;
    elements.push({
      name: el.name,
      attributes: el.attributes,
      selfClosing: el.selfClosing,
      openNameRange,
      closeNameRange,
      range,
    });
    if (range.endLineNumber > range.startLineNumber) {
      foldingRanges.push({
        start: range.startLineNumber,
        end: range.endLineNumber,
        kind: FoldingRangeKind.Region,
      });
    }
  };

  while (i < len) {
    const nextTag = text.indexOf("<", i);
    const lt = nextTag === -1 ? len : nextTag;
    const enclosing = stack.at(-1);
    if (lt > i) {
      validateEntities(text, i, lt, lineStarts, diagnostics, entities);
      if (xmlNonWhitespace.test(text.slice(i, lt))) {
        if (enclosing) {
          enclosing.verbatim = true;
        } else {
          pushDiagnostic(
            diagnostics,
            lineStarts,
            i,
            lt,
            "Text outside the root XML element",
          );
        }
      }
    }
    if (lt === len) break;

    if (text.startsWith("<!--", lt)) {
      if (enclosing) enclosing.contentParts++;
      const end = text.indexOf("-->", lt + 4);
      if (end === -1) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          lt,
          len,
          "Unclosed XML comment",
        );
        break;
      }
      const range = offsetsToRange(lineStarts, lt, end + 3);
      if (range.endLineNumber > range.startLineNumber) {
        foldingRanges.push({
          start: range.startLineNumber,
          end: range.endLineNumber,
          kind: FoldingRangeKind.Comment,
        });
      }
      i = end + 3;
      continue;
    }

    if (text.startsWith("<![CDATA[", lt)) {
      if (enclosing) {
        enclosing.hasCdata = true;
        enclosing.contentParts++;
      } else {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          lt,
          lt + 9,
          "CDATA outside the root XML element",
        );
      }
      const end = text.indexOf("]]>", lt + 9);
      if (end === -1) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          lt,
          len,
          "Unclosed CDATA section",
        );
        break;
      }
      const range = offsetsToRange(lineStarts, lt, end + 3);
      if (range.endLineNumber > range.startLineNumber) {
        foldingRanges.push({
          start: range.startLineNumber,
          end: range.endLineNumber,
          kind: FoldingRangeKind.Region,
        });
      }
      i = end + 3;
      continue;
    }

    if (text.startsWith("<?", lt)) {
      if (enclosing) enclosing.contentParts++;
      const end = text.indexOf("?>", lt + 2);
      if (end === -1) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          lt,
          len,
          "Unclosed processing instruction",
        );
        break;
      }
      i = end + 2;
      continue;
    }

    if (text.startsWith("<!", lt)) {
      const doctype = text.startsWith("<!DOCTYPE", lt);
      const end = scanMarkupEnd(text, lt + 2, doctype, entities);
      if (end === -1) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          lt,
          len,
          "Unclosed XML declaration",
        );
        break;
      }
      i = end + 1;
      continue;
    }

    if (text.startsWith("</", lt)) {
      const nameStart = lt + 2;
      const nameEnd = scanName(text, nameStart);
      const closeName = text.slice(nameStart, nameEnd);
      let j = nameEnd;
      while (j < len && xmlWhitespace.test(text[j])) j++;
      if (!closeName || text[j] !== ">") {
        while (j < len && text[j] !== "<" && text[j] !== ">") j++;
        i = text[j] === ">" ? j + 1 : j;
        pushDiagnostic(diagnostics, lineStarts, lt, i, "Malformed closing tag");
        continue;
      }
      const closeEnd = j + 1;

      if (stack.length === 0) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          lt,
          closeEnd,
          `Unexpected closing tag </${closeName}>`,
        );
      } else {
        const top = stack[stack.length - 1];
        if (top.name === closeName) {
          stack.pop();
          top.closeNameStartOffset = nameStart;
          top.closeNameEndOffset = nameEnd;
          top.endOffset = closeEnd;
          finalizeElement(top);
        } else {
          pushDiagnostic(
            diagnostics,
            lineStarts,
            lt,
            closeEnd,
            `Mismatched closing tag </${closeName}>; expected </${top.name}>`,
          );
          let matchIndex = -1;
          for (let k = stack.length - 2; k >= 0; k--) {
            if (stack[k].name === closeName) {
              matchIndex = k;
              break;
            }
          }
          if (matchIndex !== -1) {
            while (stack.length > matchIndex + 1) {
              const unclosed = stack.pop()!;
              unclosed.endOffset = lt;
              finalizeElement(unclosed);
            }
            const matched = stack.pop()!;
            matched.closeNameStartOffset = nameStart;
            matched.closeNameEndOffset = nameEnd;
            matched.endOffset = closeEnd;
            finalizeElement(matched);
          }
        }
      }
      i = closeEnd;
      continue;
    }

    // Opening or self-closing tag
    const nameStart = lt + 1;
    const nameEnd = scanName(text, nameStart);
    if (nameStart === nameEnd) {
      pushDiagnostic(
        diagnostics,
        lineStarts,
        lt,
        Math.min(len, lt + 2),
        "Unexpected '<' outside XML tag",
      );
      i = lt + 1;
      continue;
    }
    let j = nameEnd;
    const tagName = text.slice(nameStart, nameEnd);
    const parent = enclosing;
    let scopeNamespaces =
      parent?.scopeNamespaces ??
      new Map([["xml", "http://www.w3.org/XML/1998/namespace"]]);
    let localNamespaces: Map<string, string> | undefined;
    const attributes = Object.create(null) as Record<string, string>;
    const prefixedAttributes: Array<{
      readonly prefix: string;
      readonly name: string;
      readonly localName: string;
      readonly start: number;
      readonly end: number;
    }> = [];
    let selfClosing = false;
    let terminated = false;

    while (j < len) {
      while (j < len && xmlWhitespace.test(text[j])) j++;
      if (j >= len) break;
      if (text[j] === ">") {
        j++;
        terminated = true;
        break;
      }
      if (text.startsWith("/>", j)) {
        selfClosing = true;
        j += 2;
        terminated = true;
        break;
      }
      if (text[j] === "<") break;
      const attrStart = j;
      const attrEnd = scanName(text, j);
      if (attrStart === attrEnd) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          j,
          j + 1,
          "Unexpected character in XML start tag",
        );
        j++;
        continue;
      }
      j = attrEnd;
      const attrName = text.slice(attrStart, attrEnd);
      while (j < len && xmlWhitespace.test(text[j])) j++;

      let attrValue = "";
      if (j < len && text[j] === "=") {
        j++;
        while (j < len && xmlWhitespace.test(text[j])) j++;
        if (j < len && (text[j] === '"' || text[j] === "'")) {
          const quote = text[j];
          const valStart = j + 1;
          const closeQuote = text.indexOf(quote, valStart);
          if (closeQuote === -1) {
            pushDiagnostic(
              diagnostics,
              lineStarts,
              attrStart,
              len,
              `Unterminated attribute value for "${attrName}" on <${tagName}>`,
            );
            j = len;
            break;
          }
          attrValue = text.slice(valStart, closeQuote);
          const rawLt = attrValue.indexOf("<");
          if (rawLt !== -1) {
            pushDiagnostic(
              diagnostics,
              lineStarts,
              valStart + rawLt,
              valStart + rawLt + 1,
              "Raw less-than sign in XML attribute value",
            );
          }
          validateEntities(
            text,
            valStart,
            closeQuote,
            lineStarts,
            diagnostics,
            entities,
          );
          j = closeQuote + 1;
        } else {
          const unqStart = j;
          while (j < len && !/[\s/>]/.test(text[j])) j++;
          attrValue = text.slice(unqStart, j);
          pushDiagnostic(
            diagnostics,
            lineStarts,
            unqStart,
            Math.max(unqStart + 1, j),
            `Expected quoted attribute value for "${attrName}" on <${tagName}>`,
          );
        }
      } else {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          attrStart,
          attrEnd,
          `Expected '=' and a quoted attribute value for "${attrName}" on <${tagName}>`,
        );
      }

      if (Object.hasOwn(attributes, attrName)) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          attrStart,
          attrEnd,
          `Duplicate attribute "${attrName}" on <${tagName}>`,
        );
        continue;
      }
      attributes[attrName] = attrValue;

      if (attrName === "xmlns") {
        namespaces.set("", attrValue);
      } else if (attrName.startsWith("xmlns:")) {
        const prefix = attrName.slice(6);
        localNamespaces ??= new Map(scopeNamespaces);
        localNamespaces.set(prefix, attrValue);
        scopeNamespaces = localNamespaces;
        namespaces.set(prefix, attrValue);
      } else {
        const colon = attrName.indexOf(":");
        if (colon > 0) {
          const prefix = attrName.slice(0, colon);
          prefixedAttributes.push({
            prefix,
            name: attrName,
            localName: attrName.slice(colon + 1),
            start: attrStart,
            end: attrEnd,
          });
        }
      }
    }

    if (!terminated) {
      pushDiagnostic(
        diagnostics,
        lineStarts,
        lt,
        len,
        `Unclosed start tag <${tagName}>`,
      );
    }

    const tagColon = tagName.indexOf(":");
    if (tagColon > 0) {
      const prefix = tagName.slice(0, tagColon);
      if (!scopeNamespaces.get(prefix)) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          nameStart,
          nameEnd,
          `Unbound namespace prefix "${prefix}" on <${tagName}>`,
        );
      }
    }
    const namesByNamespace = new Map<string, Set<string>>();
    for (const prefixed of prefixedAttributes) {
      const namespace = scopeNamespaces.get(prefixed.prefix);
      if (!namespace) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          prefixed.start,
          prefixed.end,
          `Unbound namespace prefix "${prefixed.prefix}" on attribute`,
        );
        continue;
      }
      let names = namesByNamespace.get(namespace);
      if (!names) namesByNamespace.set(namespace, (names = new Set()));
      if (names.has(prefixed.localName)) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          prefixed.start,
          prefixed.end,
          `Duplicate attribute "${prefixed.name}" on <${tagName}>`,
        );
      }
      names.add(prefixed.localName);
    }

    if (stack.length >= MAX_NESTING_DEPTH && !reportedDepthOverflow) {
      reportedDepthOverflow = true;
      pushDiagnostic(
        diagnostics,
        lineStarts,
        lt,
        Math.min(len, j),
        `Maximum XML nesting depth (${MAX_NESTING_DEPTH}) exceeded`,
      );
    }

    const node: InternalElement = {
      name: tagName,
      attributes,
      openStartOffset: lt,
      openNameStartOffset: nameStart,
      openNameEndOffset: nameEnd,
      selfClosing,
      scopeNamespaces,
      verbatim: attributes["xml:space"] === "preserve",
      hasCdata: false,
      contentParts: 0,
      closeNameStartOffset: null,
      closeNameEndOffset: null,
      endOffset: j,
      children: [],
    };

    if (parent) {
      parent.contentParts++;
      // The parser still tracks all open tags for diagnostics and completion.
      if (stack.length < MAX_NESTING_DEPTH) parent.children.push(node);
    } else {
      rootCount++;
      if (rootCount > 1) {
        pushDiagnostic(
          diagnostics,
          lineStarts,
          lt,
          Math.min(len, j),
          `Multiple root elements are not allowed in XML (<${tagName}>)`,
        );
      }
      roots.push(node);
    }

    if (selfClosing || !terminated) {
      finalizeElement(node);
    } else {
      stack.push(node);
    }
    i = j;
  }

  for (let k = stack.length - 1; k >= 0; k--) {
    const unclosed = stack[k];
    unclosed.endOffset = len;
    pushDiagnostic(
      diagnostics,
      lineStarts,
      unclosed.openNameStartOffset,
      unclosed.openNameEndOffset,
      `Unclosed tag <${unclosed.name}>`,
    );
    finalizeElement(unclosed);
  }

  const symbols = roots.map((root) => toDocumentSymbol(root, lineStarts));
  return {
    analysis: { diagnostics, symbols, foldingRanges, elements, namespaces },
    verbatim,
    openTags: stack.map((element) => element.name).reverse(),
  };
}

interface XmlFormatToken {
  readonly kind:
    | "decl"
    | "doctype"
    | "comment"
    | "cdata"
    | "open"
    | "close"
    | "selfClose"
    | "text";
  readonly text: string;
  readonly start: number;
}

function normalizeTagWhitespace(rawTag: string, selfClosing: boolean): string {
  const inner = rawTag.slice(1, selfClosing ? -2 : -1).trim();
  return selfClosing ? `<${inner} />` : `<${inner}>`;
}

function tokenizeXmlForFormat(text: string): XmlFormatToken[] {
  const tokens: XmlFormatToken[] = [];
  let i = 0;
  const len = text.length;
  while (i < len) {
    const lt = text.indexOf("<", i);
    if (lt === -1) {
      const tail = text.slice(i).trim();
      if (tail.length > 0) tokens.push({ kind: "text", text: tail, start: i });
      break;
    }
    if (lt > i) {
      const chunk = text.slice(i, lt).trim();
      if (chunk.length > 0)
        tokens.push({ kind: "text", text: chunk, start: i });
    }
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      i = end === -1 ? len : end + 3;
      tokens.push({ kind: "comment", text: text.slice(lt, i), start: lt });
    } else if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt + 9);
      i = end === -1 ? len : end + 3;
      tokens.push({ kind: "cdata", text: text.slice(lt, i), start: lt });
    } else if (text.startsWith("<?", lt)) {
      const end = text.indexOf("?>", lt + 2);
      i = end === -1 ? len : end + 2;
      tokens.push({ kind: "decl", text: text.slice(lt, i), start: lt });
    } else if (text.startsWith("<!", lt)) {
      const end = scanMarkupEnd(text, lt + 2, text.startsWith("<!DOCTYPE", lt));
      i = end === -1 ? len : end + 1;
      tokens.push({ kind: "doctype", text: text.slice(lt, i), start: lt });
    } else {
      const end = scanMarkupEnd(text, lt + 1);
      i = end === -1 ? len : end + 1;
      const raw = text.slice(lt, i);
      if (end === -1) {
        tokens.push({ kind: "text", text: raw, start: lt });
      } else if (raw.startsWith("</")) {
        const name = raw.slice(2, -1).trim();
        tokens.push({ kind: "close", text: `</${name}>`, start: lt });
      } else if (raw.endsWith("/>")) {
        tokens.push({
          kind: "selfClose",
          text: normalizeTagWhitespace(raw, true),
          start: lt,
        });
      } else {
        tokens.push({
          kind: "open",
          text: normalizeTagWhitespace(raw, false),
          start: lt,
        });
      }
    }
  }
  return tokens;
}

/**
 * Formats an XML document deterministically with configurable indentation,
 * preserving declarations, DOCTYPE, comments, CDATA, and inline text nodes.
 */
export function formatXmlText(
  text: string,
  options: XmlFormatOptions = {},
): string {
  const tabSize = options.tabSize ?? 2;
  const insertSpaces = options.insertSpaces ?? true;
  const unit = insertSpaces ? " ".repeat(Math.max(1, tabSize)) : "\t";
  const { verbatim } = scanXmlText(text);
  const tokens = tokenizeXmlForFormat(text);
  const lines: string[] = [];
  let depth = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const verbatimEnd = verbatim.get(tok.start);
    if (verbatimEnd !== undefined) {
      lines.push(`${unit.repeat(depth)}${text.slice(tok.start, verbatimEnd)}`);
      while (i + 1 < tokens.length && tokens[i + 1].start < verbatimEnd) i++;
    } else if (tok.kind === "open") {
      lines.push(`${unit.repeat(depth)}${tok.text}`);
      depth++;
    } else if (tok.kind === "close") {
      depth = Math.max(0, depth - 1);
      lines.push(`${unit.repeat(depth)}${tok.text}`);
    } else {
      lines.push(`${unit.repeat(depth)}${tok.text}`);
    }
  }
  return lines.join("\n");
}

function positionInRange(pos: IPosition, range: IRange): boolean {
  if (
    pos.lineNumber < range.startLineNumber ||
    pos.lineNumber > range.endLineNumber
  ) {
    return false;
  }
  if (
    pos.lineNumber === range.startLineNumber &&
    pos.column < range.startColumn
  ) {
    return false;
  }
  if (pos.lineNumber === range.endLineNumber && pos.column > range.endColumn) {
    return false;
  }
  return true;
}

/**
 * Returns the text of the start tag that is still open at the end of `text`,
 * or `null` outside a start tag and inside a quoted attribute value.
 */
function openStartTag(text: string): string | null {
  // Comments, CDATA, quoted values of a tag, and whole or unterminated tags.
  const token =
    /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<(?![!?/])(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'<>])*>?/g;
  let last: RegExpExecArray | null = null;
  for (let m = token.exec(text); m !== null; m = token.exec(text)) last = m;
  if (last === null || last.index + last[0].length !== text.length) return null;
  const tag = last[0];
  if (tag.startsWith("<!") || tag.endsWith(">")) return null;
  const unquoted = tag.replace(/"[^"]*"|'[^']*'/g, "");
  return /["']/.test(unquoted) ? null : tag;
}

function findTagAtPosition(
  elements: readonly XmlElementRecord[],
  position: IPosition,
): XmlElementRecord | null {
  for (const el of elements) {
    if (positionInRange(position, el.openNameRange)) {
      return el;
    }
    if (el.closeNameRange && positionInRange(position, el.closeNameRange)) {
      return el;
    }
  }
  return null;
}

/**
 * Registers built-in pure-TS XML / SVG / MaterialX / Collada language
 * providers on `registry` and returns a handle with `attachModel` for live
 * diagnostics.
 */
export function registerXmlLanguageFeatures(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  options: XmlLanguageFeaturesOptions = {},
): XmlLanguageFeaturesHandle {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.owner ?? "xml-service";
  const disposables: EditorDisposable[] = [registerXmlLanguage(registry)];

  disposables.push(
    registry.registerDocumentSymbolProvider("xml", {
      provideDocumentSymbols(model) {
        return analyzeXmlText(model.getValue()).symbols;
      },
    }),
  );

  disposables.push(
    registry.registerFoldingRangeProvider("xml", {
      provideFoldingRanges(model) {
        return analyzeXmlText(model.getValue()).foldingRanges;
      },
    }),
  );

  disposables.push(
    registry.registerDocumentFormattingEditProvider("xml", {
      provideDocumentFormattingEdits(model, fmtOptions): TextEdit[] {
        const formatted = formatXmlText(model.getValue(), {
          tabSize: fmtOptions.tabSize,
          insertSpaces: fmtOptions.insertSpaces,
        });
        return [
          {
            range: model.getFullModelRange(),
            text: formatted,
          },
        ];
      },
    }),
  );

  disposables.push(
    registry.registerDocumentHighlightProvider("xml", {
      provideDocumentHighlights(model, position): DocumentHighlight[] | null {
        const { elements } = analyzeXmlText(model.getValue());
        const hit = findTagAtPosition(elements, position);
        if (!hit) return null;
        const result: DocumentHighlight[] = [
          { range: hit.openNameRange, kind: DocumentHighlightKind.Write },
        ];
        if (hit.closeNameRange) {
          result.push({
            range: hit.closeNameRange,
            kind: DocumentHighlightKind.Read,
          });
        }
        return result;
      },
    }),
  );

  disposables.push(
    registry.registerRenameProvider("xml", {
      provideRenameEdits(model, position, newName) {
        const { elements } = analyzeXmlText(model.getValue());
        const hit = findTagAtPosition(elements, position);
        if (!hit) return null;
        if (newName.length === 0 || scanName(newName, 0) !== newName.length) {
          return null;
        }
        const edits = [
          {
            resource: model.uri,
            textEdit: { range: hit.openNameRange, text: newName },
          },
        ];
        if (hit.closeNameRange) {
          edits.push({
            resource: model.uri,
            textEdit: { range: hit.closeNameRange, text: newName },
          });
        }
        return { edits };
      },
    }),
  );

  disposables.push(
    registry.registerHoverProvider("xml", {
      provideHover(model, position) {
        const { elements } = analyzeXmlText(model.getValue());
        const hit = findTagAtPosition(elements, position);
        if (!hit) return null;
        const doc = XML_TAG_DOCS[hit.name];
        const summary = doc
          ? `**\`<${hit.name}>\`** — ${doc}`
          : `**\`<${hit.name}>\`** XML element`;
        return {
          range: hit.openNameRange,
          contents: [{ value: summary }],
        };
      },
    }),
  );

  disposables.push(
    registry.registerCompletionItemProvider("xml", {
      triggerCharacters: ["<", "/", " "],
      provideCompletionItems(model, position) {
        const line = model.getLineContent(position.lineNumber);
        const before = line.slice(0, position.column - 1);

        // Closing tag completion: `</prefix`
        const closeStart = before.lastIndexOf("</");
        const closeNameStart = closeStart + 2;
        const closeEnd = scanName(before, closeNameStart);
        if (closeStart !== -1 && closeEnd === before.length) {
          const prefix = before.slice(closeNameStart);
          const range = new Range(
            position.lineNumber,
            position.column - prefix.length,
            position.lineNumber,
            position.column,
          );
          const offset = model.getOffsetAt(position) - prefix.length - 2;
          const { openTags } = scanXmlText(model.getValue().slice(0, offset));
          const suggestions: CompletionItem[] = openTags
            .filter((tag) => tag.startsWith(prefix))
            .map((tag, idx) => ({
              label: tag,
              kind: CompletionItemKind.Property,
              insertText: `${tag}>`,
              range,
              sortText: String(idx).padStart(3, "0"),
              detail: "Close open XML element",
            }));
          return { suggestions };
        }

        // Opening tag completion: `<prefix`
        const openMatch = /<([\w.:-]*)$/.exec(before);
        if (openMatch) {
          const prefix = openMatch[1];
          const range = new Range(
            position.lineNumber,
            position.column - prefix.length,
            position.lineNumber,
            position.column,
          );
          const suggestions: CompletionItem[] = XML_COMPLETION_TAGS.filter(
            (tag) => tag.toLowerCase().startsWith(prefix.toLowerCase()),
          ).map((tag) => ({
            label: tag,
            kind: CompletionItemKind.Struct,
            insertText: tag,
            range,
            detail: XML_TAG_DOCS[tag],
          }));
          return { suggestions };
        }

        // Attribute completion inside an unclosed start tag, which may span lines
        const head = model.getValue().slice(0, model.getOffsetAt(position));
        const tag = openStartTag(head);
        if (tag !== null) {
          const attrMatch = /\s([\w.:-]*)$/.exec(tag);
          if (attrMatch) {
            const prefix = attrMatch[1];
            const range = new Range(
              position.lineNumber,
              position.column - prefix.length,
              position.lineNumber,
              position.column,
            );
            const suggestions: CompletionItem[] =
              XML_COMPLETION_ATTRIBUTES.filter((attr) =>
                attr.toLowerCase().startsWith(prefix.toLowerCase()),
              ).map((attr) => ({
                label: attr,
                kind: CompletionItemKind.Field,
                insertText: `${attr}=""`,
                range,
                detail: "XML attribute",
              }));
            return { suggestions };
          }
        }

        return { suggestions: [] };
      },
    }),
  );

  const attachments = new Set<EditorDisposable>();
  let disposed = false;
  return {
    attachModel(model: ITextModel): EditorDisposable {
      if (disposed) return { dispose() {} };
      const update = (): void => {
        const result = analyzeXmlText(model.getValue());
        markerService.setModelMarkers(model, owner, result.diagnostics);
      };
      const sub = model.onDidChangeContent(update);
      const attachment: EditorDisposable = {
        dispose(): void {
          if (!attachments.delete(attachment)) return;
          sub.dispose();
          markerService.setModelMarkers(model, owner, []);
        },
      };
      attachments.add(attachment);
      update();
      return attachment;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const attachment of attachments) attachment.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
