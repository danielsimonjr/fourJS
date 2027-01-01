/**
 * Built-in pure-TypeScript HTML5 language service for `@fourjs/ui/editor`.
 *
 * Provides deterministic, zero-dependency HTML5 syntax validation, duplicate
 * attribute warnings, hierarchical document symbols, folding ranges, linked
 * open/close tag editing, formatting, completions, and hover documentation
 * without external workers.
 */

import {
  getDefaultMarkerService,
  type IMarkerData,
  type MarkerService,
} from "../model/markers.js";
import {
  getDefaultModelRegistry,
  type ModelRegistry,
} from "../model/model-registry.js";
import { Range, type IRange } from "../model/primitives.js";
import { MarkerSeverity, type EditorDisposable } from "../model/uri-events.js";
import { registerLanguageDiagnostics } from "./language-diagnostics.js";
import type { FoldingRange } from "./folding-indent.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import type { LanguageRegistry } from "./language-registry.js";
import {
  CompletionItemKind,
  DocumentHighlightKind,
  SymbolKind,
  type CompletionItem,
  type DocumentSymbol,
} from "./provider-types.js";

/** Formatting options accepted by {@link formatHtmlText}. */
export interface HtmlFormatOptions {
  /** Number of spaces per indent level when `insertSpaces` is true. */
  readonly tabSize?: number;
  /** Use spaces (`true`) or tabs (`false`). */
  readonly insertSpaces?: boolean;
}

/** Analysis output returned by {@link analyzeHtmlText}. */
export interface HtmlAnalysisResult {
  /** True when the document has no syntax errors (warnings may still be present). */
  readonly valid: boolean;
  /** Diagnostics with 1-based line/column spans. */
  readonly markers: readonly IMarkerData[];
  /** Hierarchical element outline symbols. */
  readonly symbols: readonly DocumentSymbol[];
}

/** Registration options for {@link registerHtmlLanguageFeatures}. */
export interface HtmlLanguageServiceOptions {
  readonly registry?: LanguageRegistry;
  readonly modelRegistry?: ModelRegistry;
  readonly markerService?: MarkerService;
  readonly markerOwner?: string;
}

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const RAW_TEXT_ELEMENTS = new Set(["script", "style", "textarea", "title"]);
const PARAGRAPH_END_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "details",
  "div",
  "dl",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hgroup",
  "hr",
  "main",
  "menu",
  "nav",
  "ol",
  "p",
  "pre",
  "search",
  "section",
  "table",
  "ul",
]);
const OPTIONAL_END_BEFORE: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["p", PARAGRAPH_END_TAGS],
  ["head", new Set(["body"])],
  ["li", new Set(["li"])],
  ["dt", new Set(["dt", "dd"])],
  ["dd", new Set(["dt", "dd"])],
  ["rt", new Set(["rt", "rp"])],
  ["rp", new Set(["rt", "rp"])],
  ["option", new Set(["option", "optgroup", "hr"])],
  ["optgroup", new Set(["optgroup"])],
  ["colgroup", new Set(["thead", "tbody", "tfoot", "tr"])],
  ["thead", new Set(["tbody", "tfoot"])],
  ["tbody", new Set(["tbody", "tfoot"])],
  ["tr", new Set(["tr"])],
  ["td", new Set(["td", "th"])],
  ["th", new Set(["td", "th"])],
]);
const OPTIONAL_END_AT_PARENT_END = new Set([
  "html",
  "head",
  "body",
  "li",
  "dd",
  "rt",
  "rp",
  "option",
  "optgroup",
  "colgroup",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
]);
const PARAGRAPH_END_REQUIRED_IN = new Set([
  "a",
  "audio",
  "del",
  "ins",
  "map",
  "noscript",
  "video",
]);
const BLOCK_LAYOUT_ELEMENTS = new Set([
  ...PARAGRAPH_END_TAGS,
  "body",
  "caption",
  "col",
  "colgroup",
  "dd",
  "dt",
  "head",
  "html",
  "li",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
]);

function canOmitEndTag(tag: string, parent?: string): boolean {
  if (tag === "p")
    return (
      !parent ||
      (!PARAGRAPH_END_REQUIRED_IN.has(parent) && !parent.includes("-"))
    );
  return OPTIONAL_END_AT_PARENT_END.has(tag);
}
const MAX_NESTING_DEPTH = 64;

const STANDARD_HTML_TAGS: Readonly<Record<string, string>> = {
  a: "Hyperlink anchor element.",
  article: "Self-contained composition in a document.",
  aside: "Tangentially related content section.",
  audio: "Embedded sound content.",
  body: "Document body content.",
  br: "Line break (void element).",
  button: "Interactive clickable button control.",
  canvas: "Bitmap or WebGL/WebGPU graphics drawing surface.",
  code: "Inline fragment of computer code.",
  div: "Generic flow content container.",
  footer: "Footer for its nearest sectioning content or root.",
  form: "Interactive document section for submitting user data.",
  h1: "Top-level section heading.",
  h2: "Second-level section heading.",
  h3: "Third-level section heading.",
  head: "Machine-readable document metadata container.",
  header: "Introductory content or navigational aids.",
  hr: "Thematic break between paragraph-level elements (void element).",
  html: "Root element of an HTML document.",
  img: "Embedded image (void element).",
  input: "Interactive form input control (void element).",
  label: "Caption for a user interface control.",
  li: "Item in an ordered, unordered, or menu list.",
  link: "Relationship between the current document and an external resource (void element).",
  main: "Dominant content of the document body.",
  meta: "Document-level metadata (void element).",
  nav: "Section containing navigation links.",
  ol: "Ordered list of items.",
  option: "Option in a select, optgroup, or datalist.",
  p: "Paragraph of text.",
  pre: "Preformatted text preserving whitespace.",
  script: "Executable script or data block.",
  section: "Standalone thematic section of a document.",
  select: "Dropdown menu of selectable options.",
  source: "Media resource for picture, audio, or video (void element).",
  span: "Generic inline phrasing container.",
  strong: "Text with strong importance.",
  style: "Embedded CSS style rules.",
  svg: "Scalable Vector Graphics container.",
  table: "Tabular data presentation.",
  textarea: "Multi-line plain-text editing control.",
  title: "Document title shown in the browser tab.",
  ul: "Unordered list of items.",
  video: "Embedded video media player.",
};

interface HtmlAttributeMeta {
  readonly description: string;
  readonly values?: readonly string[];
}

const STANDARD_HTML_ATTRIBUTES: Readonly<Record<string, HtmlAttributeMeta>> = {
  alt: { description: "Alternative text description for an image." },
  "aria-label": {
    description: "Accessible name string for assistive technologies.",
  },
  charset: {
    description: "Character encoding of the document.",
    values: ["utf-8"],
  },
  class: { description: "Space-separated list of CSS classes." },
  disabled: { description: "Disables interaction with the form control." },
  for: { description: "Associates a label with a form control ID." },
  height: { description: "Intrinsic height in pixels." },
  href: { description: "Destination URL for a hyperlink or stylesheet." },
  id: { description: "Unique document-wide identifier." },
  lang: {
    description: "Primary language of the element's content.",
    values: ["en", "es", "fr", "de", "ja"],
  },
  name: { description: "Form submission name or metadata key." },
  placeholder: { description: "Hint displayed when an input is empty." },
  rel: {
    description: "Relationship of a linked resource.",
    values: ["stylesheet", "icon", "preload", "noopener", "noreferrer"],
  },
  role: {
    description: "ARIA landmark or widget role.",
    values: ["button", "dialog", "listbox", "main", "menu", "navigation"],
  },
  src: { description: "URL of the embedded resource." },
  style: { description: "Inline CSS style declarations." },
  tabindex: { description: "Keyboard focus order index." },
  target: {
    description: "Browsing context for opening a link.",
    values: ["_self", "_blank", "_parent", "_top"],
  },
  title: { description: "Advisory tooltip text." },
  type: {
    description: "Control or MIME type of the element.",
    values: [
      "button",
      "submit",
      "reset",
      "text",
      "number",
      "checkbox",
      "radio",
      "module",
    ],
  },
  value: { description: "Current or default value of a form control." },
  width: { description: "Intrinsic width in pixels." },
};

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function offsetToPos(
  starts: readonly number[],
  offset: number,
): { lineNumber: number; column: number } {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { lineNumber: lo + 1, column: offset - starts[lo] + 1 };
}

function rangeFromOffsets(
  starts: readonly number[],
  startOffset: number,
  endOffset: number,
): IRange {
  const s = offsetToPos(starts, startOffset);
  const e = offsetToPos(starts, Math.max(startOffset, endOffset));
  return new Range(s.lineNumber, s.column, e.lineNumber, e.column);
}

interface ParsedAttr {
  readonly name: string;
  readonly nameStart: number;
  readonly nameEnd: number;
  readonly value?: string;
}

interface ParsedElement {
  readonly tag: string;
  readonly openStart: number;
  readonly openNameStart: number;
  readonly openNameEnd: number;
  readonly openEnd: number;
  closeStart?: number;
  closeNameStart?: number;
  closeNameEnd?: number;
  endOffset: number;
  readonly selfClosing: boolean;
  readonly attributes: ParsedAttr[];
  readonly children: ParsedElement[];
}

interface DocumentTrivia {
  readonly start: number;
  readonly end: number;
  readonly declaration: boolean;
}

interface ParseOutput {
  readonly documentNodes: readonly (ParsedElement | DocumentTrivia)[];
  readonly roots: ParsedElement[];
  readonly markers: IMarkerData[];
  readonly starts: readonly number[];
}

function isTagNameChar(ch: string): boolean {
  return /[a-zA-Z0-9:_-]/.test(ch);
}

function parseHtml(text: string): ParseOutput {
  const starts = buildLineStarts(text);
  const markers: IMarkerData[] = [];
  const roots: ParsedElement[] = [];
  const documentNodes: (ParsedElement | DocumentTrivia)[] = [];
  const stack: ParsedElement[] = [];

  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf("<", i);
    if (lt < 0) break;
    i = lt;

    // HTML comment <!-- ... -->
    if (text.startsWith("<!--", i)) {
      const close = text.indexOf("-->", i + 4);
      if (close < 0) {
        markers.push({
          severity: MarkerSeverity.Error,
          message: "Unclosed HTML comment.",
          ...rangeFromOffsets(starts, i, text.length),
        });
        break;
      }
      if (stack.length === 0) {
        documentNodes.push({ start: i, end: close + 3, declaration: false });
      }
      i = close + 3;
      continue;
    }

    // <!DOCTYPE ...> or other declaration
    if (text[i + 1] === "!") {
      const gt = text.indexOf(">", i + 2);
      if (gt < 0) {
        markers.push({
          severity: MarkerSeverity.Error,
          message: "Unclosed HTML declaration.",
          ...rangeFromOffsets(starts, i, text.length),
        });
        break;
      }
      if (stack.length === 0) {
        documentNodes.push({ start: i, end: gt + 1, declaration: true });
      }
      i = gt + 1;
      continue;
    }

    // Closing tag </tag>
    if (text[i + 1] === "/") {
      const nameStart = i + 2;
      let j = nameStart;
      while (j < text.length && isTagNameChar(text[j])) j++;
      const nameEnd = j;
      const tag = text.slice(nameStart, nameEnd).toLowerCase();
      while (j < text.length && /\s/.test(text[j])) j++;
      const gt = text.indexOf(">", j);
      const closeEnd = gt >= 0 ? gt + 1 : text.length;
      if (gt < 0) {
        markers.push({
          severity: MarkerSeverity.Error,
          message: `Unclosed closing tag '</${tag}>'.`,
          ...rangeFromOffsets(starts, i, text.length),
        });
        break;
      }
      let matchingAncestor = stack.length - 1;
      while (matchingAncestor >= 0 && stack[matchingAncestor].tag !== tag)
        matchingAncestor--;
      while (matchingAncestor >= 0 && matchingAncestor < stack.length - 1) {
        const current = stack[stack.length - 1];
        const parent = stack[stack.length - 2];
        if (!canOmitEndTag(current.tag, parent.tag)) break;
        current.endOffset = i;
        stack.pop();
      }
      const top = stack[stack.length - 1];
      if (!top) {
        markers.push({
          severity: MarkerSeverity.Error,
          message: `Unexpected closing tag '</${tag}>' with no matching open element.`,
          ...rangeFromOffsets(starts, i, closeEnd),
        });
      } else if (top.tag === tag) {
        top.closeStart = i;
        top.closeNameStart = nameStart;
        top.closeNameEnd = nameEnd;
        top.endOffset = closeEnd;
        stack.pop();
      } else {
        markers.push({
          severity: MarkerSeverity.Error,
          message: `Mismatched closing tag '</${tag}>'; expected '</${top.tag}>'.`,
          ...rangeFromOffsets(starts, i, closeEnd),
        });
        // Pop the matching ancestor to limit cascading errors.
        if (matchingAncestor >= 0) {
          const matching = stack[matchingAncestor];
          matching.closeStart = i;
          matching.closeNameStart = nameStart;
          matching.closeNameEnd = nameEnd;
          matching.endOffset = closeEnd;
          stack.length = matchingAncestor;
        }
      }
      i = closeEnd;
      continue;
    }

    // Opening tag <tag ...>
    if (i + 1 < text.length && /[a-zA-Z]/.test(text[i + 1])) {
      const openStart = i;
      const nameStart = i + 1;
      let j = nameStart;
      while (j < text.length && isTagNameChar(text[j])) j++;
      const nameEnd = j;
      const tag = text.slice(nameStart, nameEnd).toLowerCase();
      const attributes: ParsedAttr[] = [];
      const seenAttrs = new Set<string>();
      let selfClosing = false;
      let closedTag = false;

      while (j < text.length) {
        while (j < text.length && /\s/.test(text[j])) j++;
        if (j >= text.length) break;
        if (text[j] === "/" && text[j + 1] === ">") {
          selfClosing = true;
          j += 2;
          closedTag = true;
          break;
        }
        if (text[j] === ">") {
          j++;
          closedTag = true;
          break;
        }
        const attrStart = j;
        while (
          j < text.length &&
          text[j] !== "=" &&
          text[j] !== "/" &&
          text[j] !== ">" &&
          text[j] !== '"' &&
          text[j] !== "'" &&
          !/\s/.test(text[j])
        ) {
          j++;
        }
        const attrEnd = j;
        if (attrEnd === attrStart) {
          j++;
          continue;
        }
        const attrName = text.slice(attrStart, attrEnd);
        const attrLower = attrName.toLowerCase();
        if (seenAttrs.has(attrLower)) {
          markers.push({
            severity: MarkerSeverity.Warning,
            message: `Duplicate attribute '${attrName}' on <${tag}>.`,
            ...rangeFromOffsets(starts, attrStart, attrEnd),
          });
        } else {
          seenAttrs.add(attrLower);
        }
        while (j < text.length && /\s/.test(text[j])) j++;
        let attrVal: string | undefined;
        if (text[j] === "=") {
          j++;
          while (j < text.length && /\s/.test(text[j])) j++;
          const q = text[j];
          if (q === '"' || q === "'") {
            const valStart = j + 1;
            const endQuote = text.indexOf(q, valStart);
            if (endQuote < 0) {
              markers.push({
                severity: MarkerSeverity.Error,
                message: `Unclosed attribute value for '${attrName}'.`,
                ...rangeFromOffsets(starts, j, text.length),
              });
              j = text.length;
              break;
            }
            attrVal = text.slice(valStart, endQuote);
            j = endQuote + 1;
          } else {
            const valStart = j;
            while (j < text.length && !/[\s>]/.test(text[j])) j++;
            attrVal = text.slice(valStart, j);
          }
        }
        attributes.push({
          name: attrName,
          nameStart: attrStart,
          nameEnd: attrEnd,
          value: attrVal,
        });
      }

      if (!closedTag) {
        markers.push({
          severity: MarkerSeverity.Error,
          message: `Unclosed start tag '<${tag}'.`,
          ...rangeFromOffsets(starts, openStart, j),
        });
        break;
      }

      let implicitlyClosed = stack.length;
      for (let k = stack.length - 1; k >= 0; k--) {
        const current = stack[k];
        if (OPTIONAL_END_BEFORE.get(current.tag)?.has(tag))
          implicitlyClosed = k;
        else if (!canOmitEndTag(current.tag, stack[k - 1]?.tag)) break;
      }
      while (stack.length > implicitlyClosed)
        stack.pop()!.endOffset = openStart;
      const isVoid = selfClosing || VOID_ELEMENTS.has(tag);
      const element: ParsedElement = {
        tag,
        openStart,
        openNameStart: nameStart,
        openNameEnd: nameEnd,
        openEnd: j,
        endOffset: j,
        selfClosing: isVoid,
        attributes,
        children: [],
      };
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push(element);
      else {
        roots.push(element);
        documentNodes.push(element);
      }

      if (RAW_TEXT_ELEMENTS.has(tag) && !selfClosing) {
        const closePattern = new RegExp(`</${tag}\\s*>`, "gi");
        closePattern.lastIndex = j;
        const match = closePattern.exec(text);
        if (!match) {
          markers.push({
            severity: MarkerSeverity.Error,
            message: `Unclosed <${tag}> element.`,
            ...rangeFromOffsets(starts, openStart, j),
          });
          break;
        }
        const closeStart = match.index;
        element.closeStart = closeStart;
        element.closeNameStart = closeStart + 2;
        element.closeNameEnd = closeStart + 2 + tag.length;
        element.endOffset = closeStart + match[0].length;
        i = element.endOffset;
        continue;
      }

      if (!isVoid) {
        if (stack.length >= MAX_NESTING_DEPTH) {
          markers.push({
            severity: MarkerSeverity.Error,
            message: `Maximum HTML nesting depth (${MAX_NESTING_DEPTH}) exceeded.`,
            ...rangeFromOffsets(starts, openStart, j),
          });
          break;
        }
        stack.push(element);
      }
      i = j;
      continue;
    }

    i++;
  }

  for (let index = stack.length - 1; index >= 0; index--) {
    const unclosed = stack[index];
    if (canOmitEndTag(unclosed.tag, stack[index - 1]?.tag)) {
      unclosed.endOffset = text.length;
      continue;
    }
    markers.push({
      severity: MarkerSeverity.Error,
      message: `Unclosed HTML element '<${unclosed.tag}>'.`,
      ...rangeFromOffsets(starts, unclosed.openStart, unclosed.openEnd),
    });
  }

  return { roots, documentNodes, markers, starts };
}

function elementDetail(el: ParsedElement): string {
  const id = el.attributes.find((a) => a.name.toLowerCase() === "id")?.value;
  const cls = el.attributes.find(
    (a) => a.name.toLowerCase() === "class",
  )?.value;
  let detail = "";
  if (id) detail += `#${id}`;
  if (cls) detail += `.${cls.trim().replace(/\s+/g, ".")}`;
  return detail;
}

function toSymbols(
  elements: readonly ParsedElement[],
  starts: readonly number[],
): DocumentSymbol[] {
  return elements.map((el) => ({
    name: el.tag,
    detail: elementDetail(el),
    kind: SymbolKind.Field,
    range: rangeFromOffsets(starts, el.openStart, el.endOffset),
    selectionRange: rangeFromOffsets(starts, el.openStart, el.openEnd),
    children:
      el.children.length > 0 ? toSymbols(el.children, starts) : undefined,
  }));
}

/** Validate HTML5 text and return diagnostics and hierarchical element symbols. */
export function analyzeHtmlText(text: string): HtmlAnalysisResult {
  const { roots, markers, starts } = parseHtml(text);
  const valid = !markers.some((m) => m.severity === MarkerSeverity.Error);
  return {
    valid,
    markers,
    symbols: toSymbols(roots, starts),
  };
}

/** Deterministically format valid HTML5 text. Returns null on syntax errors. */
export function formatHtmlText(
  text: string,
  options: HtmlFormatOptions = {},
): string | null {
  const { documentNodes, markers } = parseHtml(text);
  if (markers.some((marker) => marker.severity === MarkerSeverity.Error))
    return null;
  const indent =
    options.insertSpaces === false ? "\t" : " ".repeat(options.tabSize ?? 2);
  const eol = /\r\n|\r|\n/.exec(text)?.[0] ?? "\n";
  const output: string[] = [];

  const blockLayout = (node: ParsedElement | DocumentTrivia) =>
    "tag" in node ? BLOCK_LAYOUT_ELEMENTS.has(node.tag) : node.declaration;
  const spacing = (
    start: number,
    end: number,
    breakLine: boolean,
    depth: number,
  ) => {
    const gap = text.slice(start, end);
    output.push(
      breakLine && /^[\t\n\f\r ]*$/.test(gap)
        ? eol + indent.repeat(depth)
        : gap,
    );
  };
  const renderChildren = (
    nodes: readonly (ParsedElement | DocumentTrivia)[],
    start: number,
    end: number,
    depth: number,
    blockParent: boolean,
  ): void => {
    let previous = start;
    let previousBlock = false;
    let previousImplicitEnd = false;
    for (const [index, node] of nodes.entries()) {
      const block = blockLayout(node);
      const nodeStart = "tag" in node ? node.openStart : node.start;
      const breakLine =
        index === 0 ? blockParent && block : previousBlock || block;
      spacing(previous, nodeStart, breakLine && !previousImplicitEnd, depth);
      if ("tag" in node) {
        renderElement(node, depth);
        previous = node.endOffset;
      } else {
        output.push(text.slice(node.start, node.end));
        previous = node.end;
      }
      previousBlock = block;
      // Whitespace before an implicit end tag belongs to the element's content.
      previousImplicitEnd =
        "tag" in node && !node.selfClosing && node.closeStart === undefined;
    }
    spacing(
      previous,
      end,
      blockParent && previousBlock && !previousImplicitEnd,
      Math.max(0, depth - 1),
    );
  };
  const renderElement = (node: ParsedElement, depth: number): void => {
    if (
      node.children.length === 0 ||
      node.tag === "pre" ||
      !blockLayout(node)
    ) {
      output.push(text.slice(node.openStart, node.endOffset));
      return;
    }
    const contentEnd = node.closeStart ?? node.endOffset;
    output.push(text.slice(node.openStart, node.openEnd));
    renderChildren(
      node.children,
      node.openEnd,
      contentEnd,
      depth + 1,
      node.closeStart !== undefined,
    );
    output.push(text.slice(contentEnd, node.endOffset));
  };
  renderChildren(documentNodes, 0, text.length, 0, false);
  return output.join("");
}

function collectFolds(
  elements: readonly ParsedElement[],
  starts: readonly number[],
  out: FoldingRange[],
): void {
  for (const el of elements) {
    const startLine = offsetToPos(starts, el.openStart).lineNumber;
    const endLine = offsetToPos(starts, el.endOffset).lineNumber;
    if (endLine > startLine) {
      out.push({ start: startLine, end: endLine });
    }
    collectFolds(el.children, starts, out);
  }
}

function findElementAtOffset(
  elements: readonly ParsedElement[],
  offset: number,
): ParsedElement | null {
  for (const el of elements) {
    if (offset < el.openStart || offset > el.endOffset) continue;
    const child = findElementAtOffset(el.children, offset);
    if (child) return child;
    return el;
  }
  return null;
}

/**
 * Registers built-in HTML5 diagnostics, formatting, outline symbols, folding,
 * linked open/close tag editing, hover docs, and tag/attribute/value completions
 * on `@fourjs/ui/editor`.
 */
export function registerHtmlLanguageFeatures(
  options: HtmlLanguageServiceOptions = {},
): EditorDisposable {
  const registry = options.registry ?? getDefaultLanguageRegistry();
  const modelRegistry = options.modelRegistry ?? getDefaultModelRegistry();
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.markerOwner ?? "html";
  const disposables: EditorDisposable[] = [];
  disposables.push(
    registerLanguageDiagnostics(
      modelRegistry,
      markerService,
      owner,
      (languageId) => languageId === "html",
      (text) => analyzeHtmlText(text).markers,
    ),
  );

  disposables.push(
    registry.registerDocumentFormattingEditProvider("html", {
      provideDocumentFormattingEdits(model, fmtOptions) {
        const formatted = formatHtmlText(model.getValue(), fmtOptions);
        if (formatted === null) return [];
        const lastLine = model.getLineCount();
        const lastCol = model.getLineMaxColumn(lastLine);
        return [{ range: new Range(1, 1, lastLine, lastCol), text: formatted }];
      },
    }),
  );

  disposables.push(
    registry.registerDocumentSymbolProvider("html", {
      provideDocumentSymbols(model) {
        return analyzeHtmlText(model.getValue()).symbols;
      },
    }),
  );

  disposables.push(
    registry.registerFoldingRangeProvider("html", {
      provideFoldingRanges(model) {
        const parsed = parseHtml(model.getValue());
        const folds: FoldingRange[] = [];
        collectFolds(parsed.roots, parsed.starts, folds);
        return folds;
      },
    }),
  );

  disposables.push(
    registry.registerDocumentHighlightProvider("html", {
      provideDocumentHighlights(model, position) {
        const parsed = parseHtml(model.getValue());
        const offset = model.getOffsetAt(position);
        const el = findElementAtOffset(parsed.roots, offset);
        if (!el) return null;
        const onOpen = offset >= el.openNameStart && offset <= el.openNameEnd;
        const onClose =
          el.closeNameStart !== undefined &&
          el.closeNameEnd !== undefined &&
          offset >= el.closeNameStart &&
          offset <= el.closeNameEnd;
        if (!onOpen && !onClose) return null;
        const ranges = [
          {
            range: rangeFromOffsets(
              parsed.starts,
              el.openNameStart,
              el.openNameEnd,
            ),
            kind: DocumentHighlightKind.Read,
          },
        ];
        if (el.closeNameStart !== undefined && el.closeNameEnd !== undefined) {
          ranges.push({
            range: rangeFromOffsets(
              parsed.starts,
              el.closeNameStart,
              el.closeNameEnd,
            ),
            kind: DocumentHighlightKind.Read,
          });
        }
        return ranges;
      },
    }),
  );

  disposables.push(
    registry.registerRenameProvider("html", {
      provideRenameEdits(model, position, newName) {
        if (!/^[a-zA-Z][a-zA-Z0-9:_-]*$/.test(newName)) return null;
        const parsed = parseHtml(model.getValue());
        const offset = model.getOffsetAt(position);
        const el = findElementAtOffset(parsed.roots, offset);
        if (!el) return null;
        const onOpen = offset >= el.openNameStart && offset <= el.openNameEnd;
        const onClose =
          el.closeNameStart !== undefined &&
          el.closeNameEnd !== undefined &&
          offset >= el.closeNameStart &&
          offset <= el.closeNameEnd;
        if (!onOpen && !onClose) return null;
        const edits = [
          {
            resource: model.uri,
            textEdit: {
              range: rangeFromOffsets(
                parsed.starts,
                el.openNameStart,
                el.openNameEnd,
              ),
              text: newName,
            },
          },
        ];
        if (el.closeNameStart !== undefined && el.closeNameEnd !== undefined) {
          edits.push({
            resource: model.uri,
            textEdit: {
              range: rangeFromOffsets(
                parsed.starts,
                el.closeNameStart,
                el.closeNameEnd,
              ),
              text: newName,
            },
          });
        }
        return { edits };
      },
    }),
  );

  disposables.push(
    registry.registerHoverProvider("html", {
      provideHover(model, position) {
        const parsed = parseHtml(model.getValue());
        const offset = model.getOffsetAt(position);
        const el = findElementAtOffset(parsed.roots, offset);
        if (!el) return null;
        const onOpen = offset >= el.openNameStart && offset <= el.openNameEnd;
        const onClose =
          el.closeNameStart !== undefined &&
          el.closeNameEnd !== undefined &&
          offset >= el.closeNameStart &&
          offset <= el.closeNameEnd;
        if (onOpen || onClose) {
          if (!Object.hasOwn(STANDARD_HTML_TAGS, el.tag)) return null;
          return {
            range: rangeFromOffsets(
              parsed.starts,
              onOpen ? el.openNameStart : el.closeNameStart!,
              onOpen ? el.openNameEnd : el.closeNameEnd!,
            ),
            contents: [
              { value: `**<${el.tag}>**\n\n${STANDARD_HTML_TAGS[el.tag]}` },
            ],
          };
        }
        for (const attr of el.attributes) {
          if (offset >= attr.nameStart && offset <= attr.nameEnd) {
            const key = attr.name.toLowerCase();
            if (!Object.hasOwn(STANDARD_HTML_ATTRIBUTES, key)) return null;
            const meta = STANDARD_HTML_ATTRIBUTES[key];
            const lines = [`**${key}**`, meta.description];
            if (meta.values?.length) {
              lines.push(
                `Common values: ${meta.values.map((v) => `\`${v}\``).join(", ")}`,
              );
            }
            return {
              range: rangeFromOffsets(
                parsed.starts,
                attr.nameStart,
                attr.nameEnd,
              ),
              contents: [{ value: lines.join("\n\n") }],
            };
          }
        }
        return null;
      },
    }),
  );

  disposables.push(
    registry.registerCompletionItemProvider("html", {
      triggerCharacters: ["<", "/", " ", '"', "'"],
      provideCompletionItems(model, position) {
        const before = model.getValue().slice(0, model.getOffsetAt(position));
        const suggestions: CompletionItem[] = [];

        // Closing tag completion: </...
        const closeMatch = /<\/([a-zA-Z0-9:_-]*)$/.exec(before);
        if (closeMatch) {
          const openStack: string[] = [];
          const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9:_-]*)(?:\s[^>]*)?(\/?)>/g;
          let m: RegExpExecArray | null;
          while ((m = tagRe.exec(before.slice(0, closeMatch.index))) !== null) {
            const isClose = m[1] === "/";
            const name = m[2].toLowerCase();
            const isSelf = m[3] === "/" || VOID_ELEMENTS.has(name);
            if (isClose) {
              const idx = openStack.lastIndexOf(name);
              if (idx >= 0) openStack.length = idx;
            } else if (!isSelf) {
              openStack.push(name);
            }
          }
          const range = new Range(
            position.lineNumber,
            position.column - closeMatch[1].length,
            position.lineNumber,
            position.column,
          );
          const expected = openStack[openStack.length - 1];
          if (expected) {
            suggestions.push({
              label: expected,
              kind: CompletionItemKind.Keyword,
              detail: `Close <${expected}>`,
              insertText: `${expected}>`,
              range,
            });
          }
          return { suggestions };
        }

        // Opening tag completion: <tag...
        const openMatch = /<([a-zA-Z0-9:_-]*)$/.exec(before);
        if (openMatch) {
          const range = new Range(
            position.lineNumber,
            position.column - openMatch[1].length,
            position.lineNumber,
            position.column,
          );
          for (const [tag, description] of Object.entries(STANDARD_HTML_TAGS)) {
            suggestions.push({
              label: tag,
              kind: CompletionItemKind.Class,
              detail: description,
              insertText: tag,
              range,
            });
          }
          return { suggestions };
        }

        // Inside an unclosed opening tag: check attribute value or attribute name
        const lastLt = before.lastIndexOf("<");
        const lastGt = before.lastIndexOf(">");
        if (lastLt > lastGt && before[lastLt + 1] !== "/") {
          const tagFragment = before.slice(lastLt);
          const valMatch =
            /([a-zA-Z0-9:_-]+)\s*=\s*(?:"([^"]*)|'([^']*))$/.exec(tagFragment);
          if (valMatch) {
            const attrKey = valMatch[1].toLowerCase();
            const prefix = valMatch[2] ?? valMatch[3] ?? "";
            const meta = Object.hasOwn(STANDARD_HTML_ATTRIBUTES, attrKey)
              ? STANDARD_HTML_ATTRIBUTES[attrKey]
              : undefined;
            const range = new Range(
              position.lineNumber,
              position.column - prefix.length,
              position.lineNumber,
              position.column,
            );
            for (const val of meta?.values ?? []) {
              suggestions.push({
                label: val,
                kind: CompletionItemKind.Value,
                insertText: val,
                range,
              });
            }
            return { suggestions };
          }
          const attrMatch = /\s([a-zA-Z0-9:_-]*)$/.exec(tagFragment);
          if (attrMatch) {
            const range = new Range(
              position.lineNumber,
              position.column - attrMatch[1].length,
              position.lineNumber,
              position.column,
            );
            for (const [attr, meta] of Object.entries(
              STANDARD_HTML_ATTRIBUTES,
            )) {
              suggestions.push({
                label: attr,
                kind: CompletionItemKind.Property,
                detail: meta.description,
                insertText: `${attr}=""`,
                range,
              });
            }
            return { suggestions };
          }
        }
        return { suggestions };
      },
    }),
  );

  return {
    dispose(): void {
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}
