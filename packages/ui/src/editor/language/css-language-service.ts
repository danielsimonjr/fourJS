/**
 * Built-in pure-TypeScript CSS language service for `@fourjs/ui/editor`.
 *
 * Provides deterministic, zero-dependency CSS syntax validation, duplicate and
 * unknown property warnings, document symbols, document color detection and
 * presentations, formatting, completions, and hover documentation without
 * external workers.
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
import type { ITextModel } from "../model/text-model-types.js";
import { MarkerSeverity, type EditorDisposable } from "../model/uri-events.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import type { LanguageRegistry } from "./language-registry.js";
import {
  CompletionItemKind,
  SymbolKind,
  type ColorInformation,
  type ColorPresentation,
  type CompletionItem,
  type DocumentSymbol,
} from "./provider-types.js";

/** Formatting options accepted by {@link formatCssText}. */
export interface CssFormatOptions {
  /** Number of spaces per indent level when `insertSpaces` is true. */
  readonly tabSize?: number;
  /** Use spaces (`true`) or tabs (`false`). */
  readonly insertSpaces?: boolean;
}

/** Analysis output returned by {@link analyzeCssText}. */
export interface CssAnalysisResult {
  /** True when the stylesheet has no syntax errors (warnings may still be present). */
  readonly valid: boolean;
  /** Diagnostics with 1-based line/column spans. */
  readonly markers: readonly IMarkerData[];
  /** Document outline symbols for top-level rules and nested at-rules. */
  readonly symbols: readonly DocumentSymbol[];
  /** Color literals detected across declaration values. */
  readonly colors: readonly ColorInformation[];
}

/** Registration options for {@link registerCssLanguageFeatures}. */
export interface CssLanguageServiceOptions {
  readonly registry?: LanguageRegistry;
  readonly modelRegistry?: ModelRegistry;
  readonly markerService?: MarkerService;
  readonly markerOwner?: string;
}

interface CssPropertyMeta {
  readonly description: string;
  readonly values?: readonly string[];
}

const STANDARD_CSS_PROPERTIES: Readonly<Record<string, CssPropertyMeta>> = {
  "align-content": {
    description:
      "Aligns a flex or grid container's lines along the cross axis.",
    values: [
      "center",
      "flex-start",
      "flex-end",
      "space-between",
      "space-around",
      "stretch",
    ],
  },
  "align-items": {
    description: "Aligns flex or grid items along the cross axis.",
    values: ["stretch", "center", "flex-start", "flex-end", "baseline"],
  },
  "align-self": {
    description: "Overrides align-items for an individual flex or grid item.",
    values: ["auto", "stretch", "center", "flex-start", "flex-end", "baseline"],
  },
  all: {
    description: "Resets all properties except unicode-bidi and direction.",
  },
  animation: {
    description: "Shorthand for CSS keyframe animation properties.",
  },
  "animation-delay": { description: "Delay before an animation begins." },
  "animation-direction": { description: "Playback direction of an animation." },
  "animation-duration": { description: "Duration of one animation cycle." },
  "animation-fill-mode": {
    description: "Style applied before and after animation execution.",
  },
  "animation-iteration-count": {
    description: "Number of times an animation repeats.",
  },
  "animation-name": { description: "Keyframes rule name for an animation." },
  "animation-play-state": {
    description: "Whether an animation is running or paused.",
  },
  "animation-timing-function": {
    description: "Easing curve for animation progress.",
  },
  appearance: { description: "Controls platform-native widget styling." },
  "aspect-ratio": { description: "Preferred width-to-height ratio of a box." },
  "backdrop-filter": {
    description: "Applies graphical filters behind an element.",
  },
  background: { description: "Shorthand for all background style properties." },
  "background-attachment": {
    description: "Whether a background scrolls or stays fixed.",
  },
  "background-blend-mode": {
    description: "How background layers blend together.",
  },
  "background-clip": { description: "Painting area of the background." },
  "background-color": { description: "Background fill color of an element." },
  "background-image": { description: "Background image(s) or gradient(s)." },
  "background-origin": {
    description: "Origin box for background positioning.",
  },
  "background-position": {
    description: "Initial position of a background image.",
  },
  "background-repeat": { description: "How background images tile." },
  "background-size": {
    description: "Sizing of background images.",
    values: ["auto", "cover", "contain"],
  },
  border: { description: "Shorthand for border width, style, and color." },
  "border-bottom": { description: "Shorthand for the bottom border." },
  "border-collapse": {
    description: "Whether table borders collapse or stay separate.",
  },
  "border-color": { description: "Color of the four borders." },
  "border-left": { description: "Shorthand for the left border." },
  "border-radius": {
    description: "Rounds the corners of an element's outer border edge.",
  },
  "border-right": { description: "Shorthand for the right border." },
  "border-style": { description: "Line style for all four borders." },
  "border-top": { description: "Shorthand for the top border." },
  "border-width": { description: "Width of all four borders." },
  bottom: {
    description:
      "Vertical offset from the bottom edge of a positioned element.",
  },
  "box-shadow": {
    description: "Adds shadow effects around an element's frame.",
  },
  "box-sizing": {
    description: "How width and height are calculated.",
    values: ["content-box", "border-box"],
  },
  clear: {
    description: "Whether an element must move below preceding floats.",
  },
  "clip-path": {
    description: "Creates a clipping region showing part of an element.",
  },
  color: { description: "Foreground text and decoration color." },
  "color-scheme": {
    description: "Supported color schemes (light/dark) for an element.",
  },
  "column-gap": {
    description: "Gap between columns in flex, grid, or multi-column layouts.",
  },
  contain: {
    description:
      "Indicates an element's subtree is independent for layout/paint.",
  },
  content: {
    description: "Generated content for ::before and ::after pseudo-elements.",
  },
  cursor: {
    description: "Mouse cursor displayed over an element.",
    values: [
      "auto",
      "default",
      "pointer",
      "text",
      "move",
      "grab",
      "grabbing",
      "not-allowed",
      "ew-resize",
      "ns-resize",
    ],
  },
  direction: {
    description: "Text and layout writing direction.",
    values: ["ltr", "rtl"],
  },
  display: {
    description: "Outer and inner display layout type of an element.",
    values: [
      "block",
      "inline",
      "inline-block",
      "flex",
      "inline-flex",
      "grid",
      "inline-grid",
      "contents",
      "none",
    ],
  },
  fill: { description: "SVG shape fill paint." },
  filter: {
    description: "Graphical filter effects such as blur or drop-shadow.",
  },
  flex: {
    description: "Shorthand for flex-grow, flex-shrink, and flex-basis.",
  },
  "flex-basis": { description: "Initial main size of a flex item." },
  "flex-direction": {
    description: "Main axis direction of a flex container.",
    values: ["row", "row-reverse", "column", "column-reverse"],
  },
  "flex-flow": { description: "Shorthand for flex-direction and flex-wrap." },
  "flex-grow": { description: "Flex grow factor of a flex item." },
  "flex-shrink": { description: "Flex shrink factor of a flex item." },
  "flex-wrap": {
    description: "Whether flex items wrap onto multiple lines.",
    values: ["nowrap", "wrap", "wrap-reverse"],
  },
  float: {
    description:
      "Places an element on the left or right side of its container.",
  },
  font: { description: "Shorthand for font properties." },
  "font-family": { description: "Prioritized list of font family names." },
  "font-size": { description: "Size of the font." },
  "font-style": {
    description: "Italic, oblique, or normal font face.",
    values: ["normal", "italic", "oblique"],
  },
  "font-variant": { description: "Font variant typographic settings." },
  "font-weight": {
    description: "Weight (boldness) of the font.",
    values: ["normal", "bold", "400", "500", "600", "700"],
  },
  gap: { description: "Gutter spacing between grid or flex rows and columns." },
  grid: { description: "Shorthand for grid layout properties." },
  "grid-area": { description: "Size and location of a grid item." },
  "grid-auto-columns": {
    description: "Size of implicitly created grid columns.",
  },
  "grid-auto-flow": {
    description: "How auto-placed grid items flow into the grid.",
  },
  "grid-auto-rows": { description: "Size of implicitly created grid rows." },
  "grid-column": { description: "Grid item's column start and end lines." },
  "grid-row": { description: "Grid item's row start and end lines." },
  "grid-template-areas": { description: "Named grid areas." },
  "grid-template-columns": {
    description: "Line names and track sizing for grid columns.",
  },
  "grid-template-rows": {
    description: "Line names and track sizing for grid rows.",
  },
  height: { description: "Height of an element." },
  inset: { description: "Shorthand for top, right, bottom, and left offsets." },
  isolation: {
    description: "Whether an element creates a new stacking context.",
  },
  "justify-content": {
    description:
      "Distributes space along the main axis of a flex or grid container.",
    values: [
      "flex-start",
      "flex-end",
      "center",
      "space-between",
      "space-around",
      "space-evenly",
    ],
  },
  "justify-items": { description: "Default justify-self for grid items." },
  "justify-self": {
    description: "Aligns a box inside its container along the inline axis.",
  },
  left: {
    description:
      "Horizontal offset from the left edge of a positioned element.",
  },
  "letter-spacing": {
    description: "Horizontal spacing between text characters.",
  },
  "line-height": { description: "Height of a line box." },
  "list-style": { description: "Shorthand for list marker styling." },
  margin: { description: "Outer margin space on all four sides." },
  "margin-bottom": { description: "Bottom outer margin." },
  "margin-left": { description: "Left outer margin." },
  "margin-right": { description: "Right outer margin." },
  "margin-top": { description: "Top outer margin." },
  "max-height": { description: "Maximum height of an element." },
  "max-width": { description: "Maximum width of an element." },
  "min-height": { description: "Minimum height of an element." },
  "min-width": { description: "Minimum width of an element." },
  "mix-blend-mode": { description: "How an element blends with its backdrop." },
  "object-fit": {
    description: "How replaced content resizes to fit its box.",
    values: ["fill", "contain", "cover", "none", "scale-down"],
  },
  "object-position": {
    description: "Alignment of replaced content within its box.",
  },
  opacity: {
    description: "Opacity of an element from 0 (transparent) to 1 (opaque).",
  },
  order: { description: "Visual order of a flex or grid item." },
  outline: { description: "Shorthand for outline width, style, and color." },
  "outline-offset": {
    description: "Space between an outline and the border edge.",
  },
  overflow: {
    description: "Overflow behavior on both axes.",
    values: ["visible", "hidden", "clip", "scroll", "auto"],
  },
  "overflow-x": {
    description: "Horizontal overflow behavior.",
    values: ["visible", "hidden", "clip", "scroll", "auto"],
  },
  "overflow-y": {
    description: "Vertical overflow behavior.",
    values: ["visible", "hidden", "clip", "scroll", "auto"],
  },
  padding: { description: "Inner padding space on all four sides." },
  "padding-bottom": { description: "Bottom inner padding." },
  "padding-left": { description: "Left inner padding." },
  "padding-right": { description: "Right inner padding." },
  "padding-top": { description: "Top inner padding." },
  perspective: {
    description: "Distance between z=0 plane and user for 3D transforms.",
  },
  "place-items": {
    description: "Shorthand for align-items and justify-items.",
  },
  "pointer-events": {
    description: "Whether an element reacts to pointer events.",
    values: ["auto", "none"],
  },
  position: {
    description: "Positioning scheme of an element.",
    values: ["static", "relative", "absolute", "fixed", "sticky"],
  },
  resize: {
    description: "Whether an element is user-resizable.",
    values: ["none", "both", "horizontal", "vertical"],
  },
  right: {
    description:
      "Horizontal offset from the right edge of a positioned element.",
  },
  "row-gap": { description: "Gap between rows in flex or grid layouts." },
  "scroll-behavior": {
    description: "Smooth or instant scrolling behavior.",
    values: ["auto", "smooth"],
  },
  stroke: { description: "SVG shape stroke paint." },
  "stroke-width": { description: "Width of an SVG stroke." },
  "tab-size": { description: "Displayed width of tab characters." },
  "text-align": {
    description: "Horizontal alignment of inline content.",
    values: ["left", "right", "center", "justify", "start", "end"],
  },
  "text-decoration": {
    description: "Underline, overline, or line-through text decoration.",
  },
  "text-overflow": {
    description: "How overflowed inline text is signaled.",
    values: ["clip", "ellipsis"],
  },
  "text-shadow": { description: "Shadow effects applied to text." },
  "text-transform": {
    description: "Case transformation of text.",
    values: ["none", "uppercase", "lowercase", "capitalize"],
  },
  top: {
    description: "Vertical offset from the top edge of a positioned element.",
  },
  transform: { description: "2D or 3D coordinate space transformation." },
  "transform-origin": { description: "Origin point for CSS transforms." },
  transition: { description: "Shorthand for animated property transitions." },
  "user-select": {
    description: "Controls whether the user can select text.",
    values: ["auto", "none", "text", "all"],
  },
  "vertical-align": {
    description: "Vertical alignment of inline or table-cell boxes.",
  },
  visibility: {
    description: "Shows or hides an element without changing layout.",
    values: ["visible", "hidden", "collapse"],
  },
  "white-space": {
    description: "How whitespace and line wrapping are handled.",
    values: ["normal", "nowrap", "pre", "pre-wrap", "pre-line"],
  },
  width: { description: "Width of an element." },
  "will-change": { description: "Hints upcoming animatable property changes." },
  "word-break": { description: "Line break rules within words." },
  "z-index": { description: "Stacking order of a positioned element." },
};

const CSS_AT_RULES: readonly {
  readonly label: string;
  readonly detail: string;
}[] = [
  { label: "@media", detail: "Conditional media query block" },
  { label: "@keyframes", detail: "Keyframe animation definition" },
  { label: "@supports", detail: "Feature query block" },
  { label: "@layer", detail: "Cascade layer declaration or block" },
  { label: "@container", detail: "Container query block" },
  { label: "@font-face", detail: "Custom font declaration" },
  { label: "@import", detail: "External stylesheet import" },
];

const NESTED_AT_RULES = new Set([
  "@media",
  "@supports",
  "@layer",
  "@container",
  "@keyframes",
  "@document",
]);

const MAX_NESTING_DEPTH = 64;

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

interface ParsedRule {
  readonly header: string;
  readonly headerStart: number;
  readonly headerEnd: number;
  readonly blockStart: number;
  readonly blockEnd: number;
  readonly isNestedContainer: boolean;
  readonly children: ParsedRule[];
  readonly declarations: ParsedDeclaration[];
}

interface ParsedDeclaration {
  readonly property: string;
  readonly propStart: number;
  readonly propEnd: number;
  readonly value: string;
  readonly valueStart: number;
  readonly valueEnd: number;
}

function parseHexColor(
  hex: string,
): { red: number; green: number; blue: number; alpha: number } | null {
  const raw = hex.slice(1);
  if (raw.length === 3 || raw.length === 4) {
    const r = Number.parseInt(raw[0] + raw[0], 16) / 255;
    const g = Number.parseInt(raw[1] + raw[1], 16) / 255;
    const b = Number.parseInt(raw[2] + raw[2], 16) / 255;
    const a = raw.length === 4 ? Number.parseInt(raw[3] + raw[3], 16) / 255 : 1;
    return { red: r, green: g, blue: b, alpha: a };
  }
  if (raw.length === 6 || raw.length === 8) {
    const r = Number.parseInt(raw.slice(0, 2), 16) / 255;
    const g = Number.parseInt(raw.slice(2, 4), 16) / 255;
    const b = Number.parseInt(raw.slice(4, 6), 16) / 255;
    const a = raw.length === 8 ? Number.parseInt(raw.slice(6, 8), 16) / 255 : 1;
    return { red: r, green: g, blue: b, alpha: a };
  }
  return null;
}

function extractColors(
  value: string,
  valueStart: number,
  starts: readonly number[],
  out: ColorInformation[],
): void {
  const pattern =
    /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?|\.\d+))?\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(value)) !== null) {
    const token = match[0];
    const start = valueStart + match.index;
    const end = start + token.length;
    if (token.startsWith("#")) {
      const parsed = parseHexColor(token);
      if (parsed) {
        out.push({
          range: rangeFromOffsets(starts, start, end),
          color: parsed,
        });
      }
    } else {
      const red = Math.max(0, Math.min(255, Number(match[1]))) / 255;
      const green = Math.max(0, Math.min(255, Number(match[2]))) / 255;
      const blue = Math.max(0, Math.min(255, Number(match[3]))) / 255;
      const alpha =
        match[4] !== undefined ? Math.max(0, Math.min(1, Number(match[4]))) : 1;
      out.push({
        range: rangeFromOffsets(starts, start, end),
        color: { red, green, blue, alpha },
      });
    }
  }
}

function skipWsAndComments(
  text: string,
  pos: number,
  starts: readonly number[],
  markers: IMarkerData[],
): number {
  let i = pos;
  while (i < text.length) {
    const ch = text[i];
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i++;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      if (close < 0) {
        const range = rangeFromOffsets(starts, i, text.length);
        markers.push({
          severity: MarkerSeverity.Error,
          message: "Unclosed CSS comment.",
          ...range,
        });
        return text.length;
      }
      i = close + 2;
      continue;
    }
    break;
  }
  return i;
}

function skipString(
  text: string,
  start: number,
  starts: readonly number[],
  markers: IMarkerData[],
): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (ch === "\n") break;
    i++;
  }
  const range = rangeFromOffsets(starts, start, i);
  markers.push({
    severity: MarkerSeverity.Error,
    message: "Unclosed string literal.",
    ...range,
  });
  return i;
}

function parseDeclarations(
  text: string,
  start: number,
  end: number,
  starts: readonly number[],
  markers: IMarkerData[],
  colors: ColorInformation[],
): ParsedDeclaration[] {
  const declarations: ParsedDeclaration[] = [];
  const seenProps = new Set<string>();
  let i = start;
  while (i < end) {
    i = skipWsAndComments(text, i, starts, markers);
    if (i >= end) break;
    if (text[i] === ";") {
      i++;
      continue;
    }
    const declStart = i;
    let colon = -1;
    let parenDepth = 0;
    while (i < end) {
      const ch = text[i];
      if (ch === '"' || ch === "'") {
        i = skipString(text, i, starts, markers);
        continue;
      }
      if (ch === "/" && text[i + 1] === "*") {
        i = skipWsAndComments(text, i, starts, markers);
        continue;
      }
      if (ch === "(") parenDepth++;
      else if (ch === ")" && parenDepth > 0) parenDepth--;
      else if (ch === ":" && colon < 0 && parenDepth === 0) colon = i;
      else if (ch === ";" && parenDepth === 0) break;
      i++;
    }
    const declEnd = i;
    if (i < end && text[i] === ";") i++;
    if (colon < 0) {
      const snippet = text.slice(declStart, declEnd).trim();
      if (snippet.length > 0) {
        markers.push({
          severity: MarkerSeverity.Error,
          message: `Expected ':' in CSS declaration '${snippet}'.`,
          ...rangeFromOffsets(starts, declStart, declEnd),
        });
      }
      continue;
    }
    const rawProp = text.slice(declStart, colon);
    const prop = rawProp.trim();
    const propLead = rawProp.indexOf(prop);
    const propStart = declStart + Math.max(0, propLead);
    const propEnd = propStart + prop.length;
    const rawVal = text.slice(colon + 1, declEnd);
    const value = rawVal.trim();
    const valLead = rawVal.indexOf(value);
    const valueStart = colon + 1 + Math.max(0, valLead);
    const valueEnd = valueStart + value.length;
    if (!prop) {
      markers.push({
        severity: MarkerSeverity.Error,
        message: "Missing CSS property name before ':'.",
        ...rangeFromOffsets(starts, declStart, colon + 1),
      });
      continue;
    }
    const normalized = prop.toLowerCase();
    const propRange = rangeFromOffsets(starts, propStart, propEnd);
    if (seenProps.has(normalized)) {
      markers.push({
        severity: MarkerSeverity.Warning,
        message: `Duplicate CSS property '${prop}'.`,
        ...propRange,
      });
    } else {
      seenProps.add(normalized);
    }
    if (
      !normalized.startsWith("--") &&
      !normalized.startsWith("-") &&
      !Object.hasOwn(STANDARD_CSS_PROPERTIES, normalized)
    ) {
      markers.push({
        severity: MarkerSeverity.Warning,
        message: `Unknown CSS property '${prop}'.`,
        ...propRange,
      });
    }
    extractColors(value, valueStart, starts, colors);
    declarations.push({
      property: prop,
      propStart,
      propEnd,
      value,
      valueStart,
      valueEnd,
    });
  }
  return declarations;
}

function parseRuleList(
  text: string,
  start: number,
  end: number,
  starts: readonly number[],
  markers: IMarkerData[],
  colors: ColorInformation[],
  nestingDepth = 0,
): ParsedRule[] {
  const rules: ParsedRule[] = [];
  let i = start;
  while (i < end) {
    i = skipWsAndComments(text, i, starts, markers);
    if (i >= end) break;
    if (text[i] === "}") {
      markers.push({
        severity: MarkerSeverity.Error,
        message: "Unexpected '}'.",
        ...rangeFromOffsets(starts, i, i + 1),
      });
      i++;
      continue;
    }
    const headerStart = i;
    let brace = -1;
    let semi = -1;
    while (i < end) {
      const ch = text[i];
      if (ch === '"' || ch === "'") {
        i = skipString(text, i, starts, markers);
        continue;
      }
      if (ch === "/" && text[i + 1] === "*") {
        i = skipWsAndComments(text, i, starts, markers);
        continue;
      }
      if (ch === "{") {
        brace = i;
        break;
      }
      if (ch === ";") {
        semi = i;
        break;
      }
      if (ch === "}") break;
      i++;
    }
    if (semi >= 0) {
      i = semi + 1;
      continue;
    }
    if (brace < 0) {
      const stray = text.slice(headerStart, i).trim();
      if (stray.length > 0) {
        markers.push({
          severity: MarkerSeverity.Error,
          message: `Expected '{' after '${stray}'.`,
          ...rangeFromOffsets(starts, headerStart, i),
        });
      }
      continue;
    }
    const rawHeader = text.slice(headerStart, brace);
    const header = rawHeader.trim().replace(/\s+/g, " ");
    const headerEnd = brace;
    // Find matching closing brace
    let depth = 1;
    let j = brace + 1;
    while (j < end && depth > 0) {
      const ch = text[j];
      if (ch === '"' || ch === "'") {
        j = skipString(text, j, starts, markers);
        continue;
      }
      if (ch === "/" && text[j + 1] === "*") {
        j = skipWsAndComments(text, j, starts, markers);
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      j++;
    }
    if (depth > 0) {
      markers.push({
        severity: MarkerSeverity.Error,
        message: `Unclosed '{' for rule '${header || "<anonymous>"}'.`,
        ...rangeFromOffsets(starts, brace, brace + 1),
      });
      break;
    }
    const blockEnd = j - 1;
    const atHead = /^@[a-zA-Z-]+/.exec(header)?.[0].toLowerCase();
    const isNestedContainer =
      atHead !== undefined && NESTED_AT_RULES.has(atHead);
    let children: ParsedRule[] = [];
    if (isNestedContainer) {
      if (nestingDepth >= MAX_NESTING_DEPTH) {
        markers.push({
          severity: MarkerSeverity.Error,
          message: `Maximum CSS nesting depth (${MAX_NESTING_DEPTH}) exceeded.`,
          ...rangeFromOffsets(starts, headerStart, headerEnd),
        });
      } else {
        children = parseRuleList(
          text,
          brace + 1,
          blockEnd,
          starts,
          markers,
          colors,
          nestingDepth + 1,
        );
      }
    }
    const declarations = isNestedContainer
      ? []
      : parseDeclarations(text, brace + 1, blockEnd, starts, markers, colors);
    if (!isNestedContainer && declarations.length === 0) {
      const inner = text.slice(brace + 1, blockEnd).trim();
      if (inner.length === 0) {
        markers.push({
          severity: MarkerSeverity.Warning,
          message: `Empty CSS ruleset '${header}'.`,
          ...rangeFromOffsets(starts, headerStart, j),
        });
      }
    }
    rules.push({
      header,
      headerStart,
      headerEnd,
      blockStart: brace,
      blockEnd: j,
      isNestedContainer,
      children,
      declarations,
    });
    i = j;
  }
  return rules;
}

function toSymbols(
  rules: readonly ParsedRule[],
  starts: readonly number[],
): DocumentSymbol[] {
  return rules.map((rule) => ({
    name: rule.header || "<rule>",
    detail: rule.isNestedContainer
      ? "at-rule"
      : `${rule.declarations.length} declarations`,
    kind: rule.isNestedContainer ? SymbolKind.Namespace : SymbolKind.Class,
    range: rangeFromOffsets(starts, rule.headerStart, rule.blockEnd),
    selectionRange: rangeFromOffsets(starts, rule.headerStart, rule.headerEnd),
    children:
      rule.children.length > 0 ? toSymbols(rule.children, starts) : undefined,
  }));
}

/** Validate CSS text and return diagnostics, outline symbols, and color literals. */
export function analyzeCssText(text: string): CssAnalysisResult {
  const starts = buildLineStarts(text);
  const markers: IMarkerData[] = [];
  const colors: ColorInformation[] = [];
  const rules = parseRuleList(text, 0, text.length, starts, markers, colors);
  const valid = !markers.some((m) => m.severity === MarkerSeverity.Error);
  return {
    valid,
    markers,
    symbols: toSymbols(rules, starts),
    colors,
  };
}

function findDeclarationColon(trimmed: string): number {
  let parenDepth = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < trimmed.length) {
        if (trimmed[i] === "\\") i += 2;
        else if (trimmed[i] === quote) break;
        else i++;
      }
      continue;
    }
    if (ch === "/" && trimmed[i + 1] === "*") {
      const close = trimmed.indexOf("*/", i + 2);
      if (close < 0) return -1;
      i = close + 1;
      continue;
    }
    if (ch === "(") parenDepth++;
    else if (ch === ")" && parenDepth > 0) parenDepth--;
    else if (ch === ":" && parenDepth === 0) return i;
  }
  return -1;
}

/** Deterministically format valid CSS text. Returns `null` when syntax errors prevent formatting. */
export function formatCssText(
  text: string,
  options: CssFormatOptions = {},
): string | null {
  const check = analyzeCssText(text);
  if (!check.valid) return null;
  const tabSize = options.tabSize ?? 2;
  const indentUnit =
    options.insertSpaces === false ? "\t" : " ".repeat(tabSize);
  const out: string[] = [];
  let depth = 0;
  let i = 0;
  let buf = "";

  const flushDecl = (terminatedBySemi = false) => {
    const trimmed = buf.trim();
    buf = "";
    if (!trimmed) return;
    if (depth === 0 || trimmed.startsWith("@")) {
      out.push(
        `${indentUnit.repeat(depth)}${trimmed}${terminatedBySemi ? ";" : ""}`,
      );
      return;
    }
    const colon = findDeclarationColon(trimmed);
    if (colon >= 0) {
      const prop = trimmed.slice(0, colon).trim();
      const val = trimmed.slice(colon + 1).trim();
      out.push(`${indentUnit.repeat(depth)}${prop}: ${val};`);
    } else {
      out.push(
        `${indentUnit.repeat(depth)}${trimmed}${terminatedBySemi ? ";" : ""}`,
      );
    }
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      const comment = text.slice(i, close + 2).trim();
      if (buf.trim().length > 0) {
        buf += comment;
      } else {
        out.push(`${indentUnit.repeat(depth)}${comment}`);
      }
      i = close + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "\\") j += 2;
        else if (text[j] === quote) {
          j++;
          break;
        } else j++;
      }
      buf += text.slice(i, j);
      i = j;
      continue;
    }
    if (ch === "{") {
      let selector = buf.trim().replace(/\s+/g, " ");
      if (selector.startsWith("@")) {
        selector = selector.replace(/:\s*(?=\S)/g, ": ");
      }
      buf = "";
      out.push(`${indentUnit.repeat(depth)}${selector} {`);
      depth++;
      i++;
      continue;
    }
    if (ch === "}") {
      flushDecl(false);
      depth = Math.max(0, depth - 1);
      out.push(`${indentUnit.repeat(depth)}}`);
      i++;
      continue;
    }
    if (ch === ";") {
      flushDecl(true);
      i++;
      continue;
    }
    buf += ch;
    i++;
  }
  flushDecl(false);
  return out.join("\n");
}

function toHexByte(v: number): string {
  return Math.round(Math.max(0, Math.min(1, v)) * 255)
    .toString(16)
    .padStart(2, "0");
}

function colorPresentations(info: ColorInformation): ColorPresentation[] {
  const { red, green, blue, alpha } = info.color;
  const r255 = Math.round(red * 255);
  const g255 = Math.round(green * 255);
  const b255 = Math.round(blue * 255);
  const hex =
    alpha < 1
      ? `#${toHexByte(red)}${toHexByte(green)}${toHexByte(blue)}${toHexByte(alpha)}`
      : `#${toHexByte(red)}${toHexByte(green)}${toHexByte(blue)}`;
  const rgb =
    alpha < 1
      ? `rgba(${r255}, ${g255}, ${b255}, ${Number(alpha.toFixed(3))})`
      : `rgb(${r255}, ${g255}, ${b255})`;
  return [
    { label: hex, textEdit: { range: info.range, text: hex } },
    { label: rgb, textEdit: { range: info.range, text: rgb } },
  ];
}

function findPropertyHover(
  rules: readonly ParsedRule[],
  offset: number,
): ParsedDeclaration | null {
  for (const rule of rules) {
    if (offset < rule.blockStart || offset > rule.blockEnd) continue;
    for (const decl of rule.declarations) {
      if (offset >= decl.propStart && offset <= decl.propEnd) return decl;
    }
    const nested = findPropertyHover(rule.children, offset);
    if (nested) return nested;
  }
  return null;
}

/**
 * Registers built-in CSS diagnostics, formatting, outline symbols, color
 * swatches/presentations, completions, and hover docs on `@fourjs/ui/editor`.
 */
export function registerCssLanguageFeatures(
  options: CssLanguageServiceOptions = {},
): EditorDisposable {
  const registry = options.registry ?? getDefaultLanguageRegistry();
  const modelRegistry = options.modelRegistry ?? getDefaultModelRegistry();
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.markerOwner ?? "css";
  const disposables: EditorDisposable[] = [];
  const trackedModels = new Map<
    string,
    { model: ITextModel; sub: EditorDisposable }
  >();

  const validateModel = (model: ITextModel): void => {
    if (model.getLanguageId() !== "css") return;
    const { markers } = analyzeCssText(model.getValue());
    markerService.setModelMarkers(model, owner, markers);
  };

  const trackModel = (model: ITextModel): void => {
    const key = model.uri.toString();
    if (trackedModels.has(key) || model.getLanguageId() !== "css") return;
    validateModel(model);
    const sub = model.onDidChangeContent(() => validateModel(model));
    trackedModels.set(key, { model, sub });
  };

  for (const existing of modelRegistry.getModels()) trackModel(existing);
  disposables.push(modelRegistry.onDidCreateModel((m) => trackModel(m)));
  disposables.push(
    modelRegistry.onWillDisposeModel((m) => {
      const key = m.uri.toString();
      const entry = trackedModels.get(key);
      if (entry) {
        entry.sub.dispose();
        trackedModels.delete(key);
      }
      markerService.setModelMarkers(m, owner, []);
    }),
  );

  disposables.push(
    registry.registerDocumentFormattingEditProvider("css", {
      provideDocumentFormattingEdits(model, fmtOptions) {
        const formatted = formatCssText(model.getValue(), fmtOptions);
        if (formatted === null) return [];
        const lastLine = model.getLineCount();
        const lastCol = model.getLineMaxColumn(lastLine);
        return [{ range: new Range(1, 1, lastLine, lastCol), text: formatted }];
      },
    }),
  );

  disposables.push(
    registry.registerDocumentSymbolProvider("css", {
      provideDocumentSymbols(model) {
        return analyzeCssText(model.getValue()).symbols;
      },
    }),
  );

  disposables.push(
    registry.registerColorProvider("css", {
      provideDocumentColors(model) {
        return analyzeCssText(model.getValue()).colors;
      },
      provideColorPresentations(_model, colorInfo) {
        return colorPresentations(colorInfo);
      },
    }),
  );

  disposables.push(
    registry.registerHoverProvider("css", {
      provideHover(model, position) {
        const text = model.getValue();
        const starts = buildLineStarts(text);
        const markers: IMarkerData[] = [];
        const colors: ColorInformation[] = [];
        const rules = parseRuleList(
          text,
          0,
          text.length,
          starts,
          markers,
          colors,
        );
        const offset =
          (starts[position.lineNumber - 1] ?? 0) + (position.column - 1);
        const decl = findPropertyHover(rules, offset);
        if (!decl) return null;
        const key = decl.property.toLowerCase();
        if (!Object.hasOwn(STANDARD_CSS_PROPERTIES, key)) return null;
        const meta = STANDARD_CSS_PROPERTIES[key];
        const lines = [`**${key}**`, meta.description];
        if (meta.values?.length) {
          lines.push(
            `Common values: ${meta.values.map((v) => `\`${v}\``).join(", ")}`,
          );
        }
        return {
          range: rangeFromOffsets(starts, decl.propStart, decl.propEnd),
          contents: [{ value: lines.join("\n\n") }],
        };
      },
    }),
  );

  disposables.push(
    registry.registerCompletionItemProvider("css", {
      triggerCharacters: [":", "@", "-"],
      provideCompletionItems(model, position) {
        const line = model.getLineContent(position.lineNumber);
        const before = line.slice(0, position.column - 1);
        const textBefore = model
          .getValue()
          .slice(0, model.getOffsetAt(position));
        const openBraces = (textBefore.match(/\{/g) ?? []).length;
        const closeBraces = (textBefore.match(/\}/g) ?? []).length;
        const inBlock = openBraces > closeBraces;

        const suggestions: CompletionItem[] = [];
        if (!inBlock && /@[a-zA-Z-]*$/.test(before)) {
          const match = /@[a-zA-Z-]*$/.exec(before)!;
          const startCol = position.column - match[0].length;
          const range = new Range(
            position.lineNumber,
            startCol,
            position.lineNumber,
            position.column,
          );
          for (const rule of CSS_AT_RULES) {
            suggestions.push({
              label: rule.label,
              kind: CompletionItemKind.Keyword,
              detail: rule.detail,
              insertText: `${rule.label} `,
              range,
            });
          }
          return { suggestions };
        }

        if (inBlock) {
          const valMatch = /^\s*([a-zA-Z-]+)\s*:\s*([a-zA-Z0-9-]*)$/.exec(
            before,
          );
          if (valMatch) {
            const prop = valMatch[1].toLowerCase();
            const prefix = valMatch[2];
            const meta = Object.hasOwn(STANDARD_CSS_PROPERTIES, prop)
              ? STANDARD_CSS_PROPERTIES[prop]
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
          const propMatch = /([a-zA-Z-]*)$/.exec(before);
          const prefix = propMatch ? propMatch[1] : "";
          const range = new Range(
            position.lineNumber,
            position.column - prefix.length,
            position.lineNumber,
            position.column,
          );
          for (const [name, meta] of Object.entries(STANDARD_CSS_PROPERTIES)) {
            suggestions.push({
              label: name,
              kind: CompletionItemKind.Property,
              detail: meta.description,
              insertText: `${name}: `,
              range,
            });
          }
          return { suggestions };
        }
        return { suggestions };
      },
    }),
  );

  return {
    dispose(): void {
      for (const d of disposables) d.dispose();
      disposables.length = 0;
      for (const { model, sub } of trackedModels.values()) {
        sub.dispose();
        markerService.setModelMarkers(model, owner, []);
      }
      trackedModels.clear();
    },
  };
}
