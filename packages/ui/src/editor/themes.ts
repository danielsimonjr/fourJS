/**
 * Monaco-compatible editor themes (`vs`, `vs-dark`, `hc-black`, `hc-light`),
 * {@link ThemeService}, token rule specificity resolution, and CSS custom
 * property export for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Built-in theme
 * identifiers, standalone theme data schema, token scope inheritance, and
 * bracket colorization semantics are inspired by the MIT-licensed Monaco
 * Editor / VS Code standalone theme service architecture.
 */

import { FourError } from "@fourjs/core";

import { EventSignal, type EditorDisposable, type IEvent } from "./types.js";

/**
 * Built-in Monaco-compatible base theme identifiers.
 */
export type BuiltinTheme = "vs" | "vs-dark" | "hc-black" | "hc-light";

/**
 * Single syntax token styling rule within a theme definition.
 */
export interface ITokenThemeRule {
  /** Dot-separated token scope selector (e.g. `"keyword.control"`, or `""` for default). */
  readonly token: string;
  /** Optional foreground color (hex with or without `#`, or any valid CSS color). */
  readonly foreground?: string;
  /** Optional background color (hex with or without `#`, or any valid CSS color). */
  readonly background?: string;
  /** Optional font style descriptor (e.g. `"italic"`, `"bold"`, `"underline"`, or `""` to clear). */
  readonly fontStyle?: string;
}

/**
 * Monaco-compatible standalone editor theme definition passed to
 * {@link defineTheme} and {@link ThemeService.defineTheme}.
 */
export interface IStandaloneThemeData {
  /** Base built-in theme supplying polarity and optional inherited defaults. */
  readonly base: BuiltinTheme;
  /** When `true`, inherits base theme colors and token rules before applying overrides. */
  readonly inherit: boolean;
  /** Ordered token styling rules. Later rules override earlier rules for matching scopes. */
  readonly rules: readonly ITokenThemeRule[];
  /** Map of Monaco/VS Code color identifiers (e.g. `"editor.background"`) to CSS colors. */
  readonly colors: Readonly<Record<string, string>>;
  /** Optional pre-encoded token color palette matching Monaco's `encodedTokensColors`. */
  readonly encodedTokensColors?: readonly string[];
}

/**
 * Resolved styling attributes for a dot-separated syntax token scope.
 */
export interface ResolvedTokenStyle {
  /** Normalized CSS foreground color, or `null` if unspecified. */
  readonly foreground: string | null;
  /** Normalized CSS background color, or `null` if unspecified. */
  readonly background: string | null;
  /** Font style descriptor (e.g. `"italic"`), or `null` if normal/unspecified. */
  readonly fontStyle: string | null;
}

/**
 * Fully materialized theme with inheritance applied and metadata computed.
 */
export interface ResolvedTheme {
  /** Registered theme identifier (e.g. `"vs-dark"` or a custom theme name). */
  readonly name: string;
  /** Underlying built-in base theme. */
  readonly base: BuiltinTheme;
  /** `true` for dark themes (`"vs-dark"` and `"hc-black"`). */
  readonly isDark: boolean;
  /** `true` for high-contrast themes (`"hc-black"` and `"hc-light"`). */
  readonly isHighContrast: boolean;
  /** Complete color map after inheritance and hex normalization. */
  readonly colors: Readonly<Record<string, string>>;
  /** Complete ordered token rules after inheritance. */
  readonly rules: readonly ITokenThemeRule[];
}

/** Matches bare 3-, 4-, 6-, or 8-digit hexadecimal color strings without a `#` prefix. */
const BARE_HEX_PATTERN =
  /^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** Ordered list of built-in theme identifiers used for lazy seeding. */
const BUILTIN_THEME_NAMES: readonly BuiltinTheme[] = [
  "vs",
  "vs-dark",
  "hc-black",
  "hc-light",
];

/** Ordered bracket highlight color keys cycled by {@link ThemeService.getBracketColor}. */
const BRACKET_COLOR_KEYS: readonly string[] = [
  "editorBracketHighlight.foreground1",
  "editorBracketHighlight.foreground2",
  "editorBracketHighlight.foreground3",
  "editorBracketHighlight.foreground4",
  "editorBracketHighlight.foreground5",
  "editorBracketHighlight.foreground6",
];

/**
 * Declarative mapping from `--four-editor-*` CSS custom properties (matching
 * `EDITOR_BASE_CSS` in `view-renderer.ts` plus widget/diagnostic/diff variables)
 * to ordered fallback lists of Monaco/VS Code color identifiers.
 */
const CSS_VARIABLE_MAP: readonly (readonly [string, readonly string[]])[] = [
  ["--four-editor-bg", ["editor.background"]],
  ["--four-editor-fg", ["editor.foreground"]],
  ["--four-editor-gutter-bg", ["editorGutter.background", "editor.background"]],
  ["--four-editor-gutter-fg", ["editorLineNumber.foreground"]],
  [
    "--four-editor-gutter-active-fg",
    ["editorLineNumber.activeForeground", "editor.foreground"],
  ],
  ["--four-editor-line-highlight", ["editor.lineHighlightBackground"]],
  ["--four-editor-selection", ["editor.selectionBackground"]],
  [
    "--four-editor-selection-secondary",
    ["editor.inactiveSelectionBackground", "editor.selectionBackground"],
  ],
  ["--four-editor-cursor", ["editorCursor.foreground", "editor.foreground"]],
  ["--four-editor-ruler", ["editorRuler.foreground"]],
  ["--four-editor-indent-guide", ["editorIndentGuide.background"]],
  [
    "--four-editor-indent-guide-active",
    ["editorIndentGuide.activeBackground", "editorIndentGuide.background"],
  ],
  ["--four-editor-whitespace", ["editorWhitespace.foreground"]],
  ["--four-editor-control-char", ["editorError.foreground"]],
  [
    "--four-editor-sticky-bg",
    [
      "editorStickyScroll.background",
      "editorWidget.background",
      "editor.background",
    ],
  ],
  ["--four-editor-minimap-bg", ["minimap.background", "editor.background"]],
  [
    "--four-editor-minimap-slider",
    ["minimapSlider.background", "scrollbarSlider.background"],
  ],
  ["--four-editor-find-match", ["editor.findMatchBackground"]],
  [
    "--four-editor-find-match-highlight",
    ["editor.findMatchHighlightBackground"],
  ],
  ["--four-editor-error", ["editorError.foreground"]],
  ["--four-editor-warning", ["editorWarning.foreground"]],
  ["--four-editor-info", ["editorInfo.foreground"]],
  ["--four-editor-hint", ["editorHint.foreground"]],
  ["--four-editor-widget-bg", ["editorWidget.background"]],
  ["--four-editor-widget-border", ["editorWidget.border"]],
  [
    "--four-editor-suggest-bg",
    ["editorSuggestWidget.background", "editorWidget.background"],
  ],
  [
    "--four-editor-suggest-selected-bg",
    ["editorSuggestWidget.selectedBackground"],
  ],
  [
    "--four-editor-hover-bg",
    ["editorHoverWidget.background", "editorWidget.background"],
  ],
  ["--four-editor-bracket-match-bg", ["editorBracketMatch.background"]],
  ["--four-editor-bracket-match-border", ["editorBracketMatch.border"]],
  ["--four-editor-diff-inserted-text", ["diffEditor.insertedTextBackground"]],
  ["--four-editor-diff-removed-text", ["diffEditor.removedTextBackground"]],
  ["--four-editor-diff-inserted-line", ["diffEditor.insertedLineBackground"]],
  ["--four-editor-diff-removed-line", ["diffEditor.removedLineBackground"]],
  ["--four-editor-scrollbar-slider", ["scrollbarSlider.background"]],
  ["--four-editor-focus-border", ["focusBorder"]],
];

/**
 * Built-in VS Code / Monaco-compatible color palettes and syntax token rules
 * for `"vs"`, `"vs-dark"`, `"hc-black"`, and `"hc-light"`.
 */
export const BUILTIN_THEMES: Readonly<
  Record<BuiltinTheme, IStandaloneThemeData>
> = {
  vs: {
    base: "vs",
    inherit: false,
    colors: {
      "editor.background": "#FFFFFF",
      "editor.foreground": "#000000",
      "editor.lineHighlightBackground": "#F3F3F3",
      "editor.selectionBackground": "#ADD6FF",
      "editor.inactiveSelectionBackground": "#E5EBF1",
      "editor.findMatchBackground": "#A8AC94",
      "editor.findMatchHighlightBackground": "#EA5C0055",
      "editorCursor.foreground": "#000000",
      "editorWhitespace.foreground": "#33333333",
      "editorIndentGuide.background": "#D3D3D3",
      "editorIndentGuide.activeBackground": "#939393",
      "editorLineNumber.foreground": "#237893",
      "editorLineNumber.activeForeground": "#0B216F",
      "editorGutter.background": "#FFFFFF",
      "editorRuler.foreground": "#D3D3D3",
      "editorError.foreground": "#E51400",
      "editorWarning.foreground": "#BF8803",
      "editorInfo.foreground": "#1A85FF",
      "editorHint.foreground": "#6C6C6C",
      "editorWidget.background": "#F3F3F3",
      "editorWidget.border": "#C8C8C8",
      "editorSuggestWidget.background": "#F3F3F3",
      "editorSuggestWidget.selectedBackground": "#0060C0",
      "editorHoverWidget.background": "#F3F3F3",
      "editorStickyScroll.background": "#FFFFFF",
      "editorBracketMatch.background": "#0064001A",
      "editorBracketMatch.border": "#B9B9B9",
      "editorBracketHighlight.foreground1": "#0431FA",
      "editorBracketHighlight.foreground2": "#319331",
      "editorBracketHighlight.foreground3": "#7B3814",
      "editorBracketHighlight.foreground4": "#0000FF",
      "editorBracketHighlight.foreground5": "#008000",
      "editorBracketHighlight.foreground6": "#800080",
      "diffEditor.insertedTextBackground": "#9CCC2C40",
      "diffEditor.removedTextBackground": "#FF000033",
      "diffEditor.insertedLineBackground": "#9BB95533",
      "diffEditor.removedLineBackground": "#FF000020",
      "minimap.background": "#FFFFFF",
      "minimapSlider.background": "#64646433",
      "scrollbarSlider.background": "#64646466",
      focusBorder: "#0090F1",
    },
    rules: [
      { token: "", foreground: "000000" },
      { token: "comment", foreground: "008000", fontStyle: "italic" },
      { token: "string", foreground: "A31515" },
      { token: "string.escape", foreground: "EE0000" },
      { token: "number", foreground: "098658" },
      { token: "regexp", foreground: "811F3F" },
      { token: "keyword", foreground: "0000FF" },
      { token: "keyword.control", foreground: "AF00DB" },
      { token: "operator", foreground: "000000" },
      { token: "delimiter", foreground: "000000" },
      { token: "type", foreground: "267F99" },
      { token: "type.identifier", foreground: "267F99" },
      { token: "class", foreground: "267F99" },
      { token: "interface", foreground: "267F99" },
      { token: "enum", foreground: "267F99" },
      { token: "function", foreground: "795E26" },
      { token: "method", foreground: "795E26" },
      { token: "variable", foreground: "001080" },
      { token: "parameter", foreground: "001080" },
      { token: "property", foreground: "001080" },
      { token: "constant", foreground: "0070C1" },
      { token: "tag", foreground: "800000" },
      { token: "attribute.name", foreground: "E50000" },
      { token: "attribute.value", foreground: "0000FF" },
      { token: "annotation", foreground: "808000" },
      { token: "meta", foreground: "0000FF" },
      { token: "invalid", foreground: "CD3131" },
    ],
  },
  "vs-dark": {
    base: "vs-dark",
    inherit: false,
    colors: {
      "editor.background": "#1E1E1E",
      "editor.foreground": "#D4D4D4",
      "editor.lineHighlightBackground": "#FFFFFF0F",
      "editor.selectionBackground": "#264F78",
      "editor.inactiveSelectionBackground": "#3A3D41",
      "editor.findMatchBackground": "#515C6A",
      "editor.findMatchHighlightBackground": "#EA5C0055",
      "editorCursor.foreground": "#AEAFAD",
      "editorWhitespace.foreground": "#E3E4E229",
      "editorIndentGuide.background": "#404040",
      "editorIndentGuide.activeBackground": "#707070",
      "editorLineNumber.foreground": "#858585",
      "editorLineNumber.activeForeground": "#C6C6C6",
      "editorGutter.background": "#1E1E1E",
      "editorRuler.foreground": "#5A5A5A",
      "editorError.foreground": "#F14C4C",
      "editorWarning.foreground": "#CCA700",
      "editorInfo.foreground": "#3794FF",
      "editorHint.foreground": "#EEEEEEB3",
      "editorWidget.background": "#252526",
      "editorWidget.border": "#454545",
      "editorSuggestWidget.background": "#252526",
      "editorSuggestWidget.selectedBackground": "#04395E",
      "editorHoverWidget.background": "#252526",
      "editorStickyScroll.background": "#1E1E1E",
      "editorBracketMatch.background": "#0064001A",
      "editorBracketMatch.border": "#888888",
      "editorBracketHighlight.foreground1": "#FFD700",
      "editorBracketHighlight.foreground2": "#DA70D6",
      "editorBracketHighlight.foreground3": "#179FFF",
      "editorBracketHighlight.foreground4": "#89D185",
      "editorBracketHighlight.foreground5": "#CE9178",
      "editorBracketHighlight.foreground6": "#4EC9B0",
      "diffEditor.insertedTextBackground": "#9CCC2C33",
      "diffEditor.removedTextBackground": "#FF000033",
      "diffEditor.insertedLineBackground": "#9BB95533",
      "diffEditor.removedLineBackground": "#FF000020",
      "minimap.background": "#1E1E1E",
      "minimapSlider.background": "#79797933",
      "scrollbarSlider.background": "#79797966",
      focusBorder: "#007FD4",
    },
    rules: [
      { token: "", foreground: "D4D4D4" },
      { token: "comment", foreground: "6A9955", fontStyle: "italic" },
      { token: "string", foreground: "CE9178" },
      { token: "string.escape", foreground: "D7BA7D" },
      { token: "number", foreground: "B5CEA8" },
      { token: "regexp", foreground: "D16969" },
      { token: "keyword", foreground: "569CD6" },
      { token: "keyword.control", foreground: "C586C0" },
      { token: "operator", foreground: "D4D4D4" },
      { token: "delimiter", foreground: "D4D4D4" },
      { token: "type", foreground: "4EC9B0" },
      { token: "type.identifier", foreground: "4EC9B0" },
      { token: "class", foreground: "4EC9B0" },
      { token: "interface", foreground: "B8D7A3" },
      { token: "enum", foreground: "B8D7A3" },
      { token: "function", foreground: "DCDCAA" },
      { token: "method", foreground: "DCDCAA" },
      { token: "variable", foreground: "9CDCFE" },
      { token: "parameter", foreground: "9CDCFE" },
      { token: "property", foreground: "9CDCFE" },
      { token: "constant", foreground: "4FC1FF" },
      { token: "tag", foreground: "569CD6" },
      { token: "attribute.name", foreground: "9CDCFE" },
      { token: "attribute.value", foreground: "CE9178" },
      { token: "annotation", foreground: "DCDCAA" },
      { token: "meta", foreground: "569CD6" },
      { token: "invalid", foreground: "F44747" },
    ],
  },
  "hc-black": {
    base: "hc-black",
    inherit: false,
    colors: {
      "editor.background": "#000000",
      "editor.foreground": "#FFFFFF",
      "editor.lineHighlightBackground": "#FFFFFF1A",
      "editor.selectionBackground": "#005FB8",
      "editor.inactiveSelectionBackground": "#FFFFFF40",
      "editor.findMatchBackground": "#F38518",
      "editor.findMatchHighlightBackground": "#EA5C0088",
      "editorCursor.foreground": "#FFFFFF",
      "editorWhitespace.foreground": "#7C7C7C",
      "editorIndentGuide.background": "#FFFFFF",
      "editorIndentGuide.activeBackground": "#F38518",
      "editorLineNumber.foreground": "#FFFFFF",
      "editorLineNumber.activeForeground": "#F38518",
      "editorGutter.background": "#000000",
      "editorRuler.foreground": "#FFFFFF",
      "editorError.foreground": "#F48771",
      "editorWarning.foreground": "#FFD370",
      "editorInfo.foreground": "#3794FF",
      "editorHint.foreground": "#EEEEEE",
      "editorWidget.background": "#0C141F",
      "editorWidget.border": "#6FC3DF",
      "editorSuggestWidget.background": "#0C141F",
      "editorSuggestWidget.selectedBackground": "#005FB8",
      "editorHoverWidget.background": "#0C141F",
      "editorStickyScroll.background": "#000000",
      "editorBracketMatch.background": "#0064001A",
      "editorBracketMatch.border": "#6FC3DF",
      "editorBracketHighlight.foreground1": "#FFD700",
      "editorBracketHighlight.foreground2": "#DA70D6",
      "editorBracketHighlight.foreground3": "#87CEFA",
      "editorBracketHighlight.foreground4": "#7CA668",
      "editorBracketHighlight.foreground5": "#FF9E64",
      "editorBracketHighlight.foreground6": "#6FC3DF",
      "diffEditor.insertedTextBackground": "#39932055",
      "diffEditor.removedTextBackground": "#FF000055",
      "diffEditor.insertedLineBackground": "#39932033",
      "diffEditor.removedLineBackground": "#FF000033",
      "minimap.background": "#000000",
      "minimapSlider.background": "#6FC3DF4D",
      "scrollbarSlider.background": "#6FC3DF99",
      focusBorder: "#F38518",
    },
    rules: [
      { token: "", foreground: "FFFFFF" },
      { token: "comment", foreground: "7CA668", fontStyle: "italic" },
      { token: "string", foreground: "CE9178" },
      { token: "string.escape", foreground: "D7BA7D" },
      { token: "number", foreground: "B5CEA8" },
      { token: "regexp", foreground: "D16969" },
      { token: "keyword", foreground: "569CD6", fontStyle: "bold" },
      { token: "keyword.control", foreground: "C586C0", fontStyle: "bold" },
      { token: "operator", foreground: "FFFFFF" },
      { token: "delimiter", foreground: "FFFFFF" },
      { token: "type", foreground: "4EC9B0" },
      { token: "type.identifier", foreground: "4EC9B0" },
      { token: "class", foreground: "4EC9B0" },
      { token: "interface", foreground: "B8D7A3" },
      { token: "enum", foreground: "B8D7A3" },
      { token: "function", foreground: "DCDCAA" },
      { token: "method", foreground: "DCDCAA" },
      { token: "variable", foreground: "9CDCFE" },
      { token: "parameter", foreground: "9CDCFE" },
      { token: "property", foreground: "9CDCFE" },
      { token: "constant", foreground: "4FC1FF" },
      { token: "tag", foreground: "569CD6" },
      { token: "attribute.name", foreground: "9CDCFE" },
      { token: "attribute.value", foreground: "CE9178" },
      { token: "annotation", foreground: "FFD700" },
      { token: "meta", foreground: "569CD6" },
      { token: "invalid", foreground: "F48771", fontStyle: "underline" },
    ],
  },
  "hc-light": {
    base: "hc-light",
    inherit: false,
    colors: {
      "editor.background": "#FFFFFF",
      "editor.foreground": "#292929",
      "editor.lineHighlightBackground": "#0000000D",
      "editor.selectionBackground": "#B5D5FF",
      "editor.inactiveSelectionBackground": "#0F4A8526",
      "editor.findMatchBackground": "#0F4A854D",
      "editor.findMatchHighlightBackground": "#B5200D33",
      "editorCursor.foreground": "#0F4A85",
      "editorWhitespace.foreground": "#CCCCCC",
      "editorIndentGuide.background": "#292929",
      "editorIndentGuide.activeBackground": "#0F4A85",
      "editorLineNumber.foreground": "#292929",
      "editorLineNumber.activeForeground": "#0F4A85",
      "editorGutter.background": "#FFFFFF",
      "editorRuler.foreground": "#292929",
      "editorError.foreground": "#B5200D",
      "editorWarning.foreground": "#895503",
      "editorInfo.foreground": "#1A85FF",
      "editorHint.foreground": "#6C6C6C",
      "editorWidget.background": "#FFFFFF",
      "editorWidget.border": "#0F4A85",
      "editorSuggestWidget.background": "#FFFFFF",
      "editorSuggestWidget.selectedBackground": "#0F4A8526",
      "editorHoverWidget.background": "#FFFFFF",
      "editorStickyScroll.background": "#FFFFFF",
      "editorBracketMatch.background": "#0064001A",
      "editorBracketMatch.border": "#0F4A85",
      "editorBracketHighlight.foreground1": "#0431FA",
      "editorBracketHighlight.foreground2": "#319331",
      "editorBracketHighlight.foreground3": "#7B3814",
      "editorBracketHighlight.foreground4": "#0F4A85",
      "editorBracketHighlight.foreground5": "#B5200D",
      "editorBracketHighlight.foreground6": "#800080",
      "diffEditor.insertedTextBackground": "#374E0633",
      "diffEditor.removedTextBackground": "#AD070733",
      "diffEditor.insertedLineBackground": "#374E0622",
      "diffEditor.removedLineBackground": "#AD070722",
      "minimap.background": "#FFFFFF",
      "minimapSlider.background": "#0F4A8533",
      "scrollbarSlider.background": "#0F4A8566",
      focusBorder: "#006BBD",
    },
    rules: [
      { token: "", foreground: "292929" },
      { token: "comment", foreground: "515151", fontStyle: "italic" },
      { token: "string", foreground: "A31515" },
      { token: "string.escape", foreground: "B5200D" },
      { token: "number", foreground: "096D48" },
      { token: "regexp", foreground: "811F3F" },
      { token: "keyword", foreground: "0F4A85", fontStyle: "bold" },
      { token: "keyword.control", foreground: "8C00B8", fontStyle: "bold" },
      { token: "operator", foreground: "292929" },
      { token: "delimiter", foreground: "292929" },
      { token: "type", foreground: "185E73" },
      { token: "type.identifier", foreground: "185E73" },
      { token: "class", foreground: "185E73" },
      { token: "interface", foreground: "185E73" },
      { token: "enum", foreground: "185E73" },
      { token: "function", foreground: "5E4618" },
      { token: "method", foreground: "5E4618" },
      { token: "variable", foreground: "001080" },
      { token: "parameter", foreground: "001080" },
      { token: "property", foreground: "001080" },
      { token: "constant", foreground: "00569C" },
      { token: "tag", foreground: "800000" },
      { token: "attribute.name", foreground: "B5200D" },
      { token: "attribute.value", foreground: "0F4A85" },
      { token: "annotation", foreground: "5E4618" },
      { token: "meta", foreground: "0F4A85" },
      { token: "invalid", foreground: "B5200D", fontStyle: "underline" },
    ],
  },
};

/**
 * Normalizes a Monaco token or theme color string for CSS usage.
 *
 * Bare 3-, 4-, 6-, or 8-digit hexadecimal colors (e.g. `"569CD6"`, `"569CD680"`)
 * receive a leading `#` prefix (`"#569CD6"`). Strings that already start with
 * `#` or use CSS color functions (e.g. `rgba(...)`) are returned trimmed and
 * unchanged.
 */
export function normalizeHexColor(color: string): string {
  const trimmed = color.trim();
  if (BARE_HEX_PATTERN.test(trimmed)) {
    return `#${trimmed}`;
  }
  return trimmed;
}

interface IndexedScopeStyle {
  foreground?: string | null;
  background?: string | null;
  fontStyle?: string | null;
}

function isBuiltinTheme(value: string): value is BuiltinTheme {
  return (
    value === "vs" ||
    value === "vs-dark" ||
    value === "hc-black" ||
    value === "hc-light"
  );
}

function normalizeColorMap(
  colors: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(colors)) {
    out[key] = normalizeHexColor(value);
  }
  return out;
}

function buildRuleIndex(
  rules: readonly ITokenThemeRule[],
): Map<string, IndexedScopeStyle> {
  const index = new Map<string, IndexedScopeStyle>();
  for (const rule of rules) {
    const scope = rule.token.trim();
    const existing = index.get(scope);
    const entry: IndexedScopeStyle = existing ?? {};
    if (rule.foreground !== undefined) {
      const normalized = normalizeHexColor(rule.foreground);
      entry.foreground = normalized.length > 0 ? normalized : null;
    }
    if (rule.background !== undefined) {
      const normalized = normalizeHexColor(rule.background);
      entry.background = normalized.length > 0 ? normalized : null;
    }
    if (rule.fontStyle !== undefined) {
      const trimmedStyle = rule.fontStyle.trim();
      entry.fontStyle = trimmedStyle.length > 0 ? trimmedStyle : null;
    }
    index.set(scope, entry);
  }
  return index;
}

function materializeTheme(
  name: string,
  data: IStandaloneThemeData,
): ResolvedTheme {
  const baseData = BUILTIN_THEMES[data.base];
  const colors = data.inherit
    ? {
        ...normalizeColorMap(baseData.colors),
        ...normalizeColorMap(data.colors),
      }
    : normalizeColorMap(data.colors);

  const rules: readonly ITokenThemeRule[] = data.inherit
    ? [...baseData.rules, ...data.rules]
    : [...data.rules];

  return {
    name,
    base: data.base,
    isDark: data.base === "vs-dark" || data.base === "hc-black",
    isHighContrast: data.base === "hc-black" || data.base === "hc-light",
    colors,
    rules,
  };
}

function getOwnColor(
  colors: Readonly<Record<string, string>>,
  colorId: string,
): string | null {
  if (Object.prototype.hasOwnProperty.call(colors, colorId)) {
    return colors[colorId];
  }
  return null;
}

/**
 * Manages registered editor themes, active theme selection, dot-separated
 * syntax token style resolution with per-theme memoization, bracket
 * colorization cycling, and CSS custom property export.
 */
export class ThemeService implements EditorDisposable {
  readonly #themes = new Map<string, ResolvedTheme>();
  readonly #ruleIndices = new Map<string, Map<string, IndexedScopeStyle>>();
  readonly #tokenCache = new Map<string, Map<string, ResolvedTokenStyle>>();
  readonly #onDidChangeTheme = new EventSignal<ResolvedTheme>();
  #seeded = false;
  #disposed = false;
  #activeThemeName = "vs";

  /**
   * Fires when the active theme changes via {@link setTheme} or when the
   * currently active theme is redefined via {@link defineTheme}.
   */
  readonly onDidChangeTheme: IEvent<ResolvedTheme> =
    this.#onDidChangeTheme.event;

  /**
   * Registers or redefines a theme under `themeName`.
   *
   * When `themeData.inherit` is `true`, colors and token rules from
   * `BUILTIN_THEMES[themeData.base]` are merged first so custom entries take
   * precedence. Emits {@link onDidChangeTheme} if `themeName` is currently
   * active.
   */
  defineTheme(themeName: string, themeData: IStandaloneThemeData): void {
    this.#ensureSeeded();
    if (themeName.trim().length === 0) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Theme name must be a non-empty string.",
        { context: { themeName } },
      );
    }
    if (!isBuiltinTheme(themeData.base)) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Unknown base theme ${JSON.stringify(themeData.base)}.`,
        { context: { themeName, base: themeData.base } },
      );
    }

    const resolved = materializeTheme(themeName, themeData);
    this.#themes.set(themeName, resolved);
    this.#ruleIndices.delete(themeName);
    this.#tokenCache.delete(themeName);

    if (themeName === this.#activeThemeName && !this.#disposed) {
      this.#onDidChangeTheme.fire(resolved);
    }
  }

  /**
   * Switches the active theme to `themeName` and emits
   * {@link onDidChangeTheme} if the active theme changed.
   *
   * Throws {@link FourError} (`INVALID_APPLICATION_STATE`) if `themeName` has
   * not been registered.
   */
  setTheme(themeName: string): void {
    this.#ensureSeeded();
    const resolved = this.#themes.get(themeName);
    if (!resolved) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Unknown editor theme ${JSON.stringify(themeName)}.`,
        { context: { themeName } },
      );
    }
    if (this.#activeThemeName === themeName) {
      return;
    }
    this.#activeThemeName = themeName;
    if (!this.#disposed) {
      this.#onDidChangeTheme.fire(resolved);
    }
  }

  /**
   * Returns the name of the currently active theme (defaults to `"vs"`).
   */
  getThemeName(): string {
    return this.#activeThemeName;
  }

  /**
   * Returns the {@link ResolvedTheme} for `themeName`, or the active theme
   * when `themeName` is omitted.
   *
   * Throws {@link FourError} (`INVALID_APPLICATION_STATE`) if the requested
   * theme does not exist.
   */
  getTheme(themeName?: string): ResolvedTheme {
    this.#ensureSeeded();
    const targetName = themeName ?? this.#activeThemeName;
    const resolved = this.#themes.get(targetName);
    if (!resolved) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Unknown editor theme ${JSON.stringify(targetName)}.`,
        { context: { themeName: targetName } },
      );
    }
    return resolved;
  }

  /**
   * Returns `true` if a theme named `themeName` is registered.
   */
  hasTheme(themeName: string): boolean {
    this.#ensureSeeded();
    return this.#themes.has(themeName);
  }

  /**
   * Returns the names of all registered themes in registration order.
   */
  getThemeNames(): string[] {
    this.#ensureSeeded();
    return Array.from(this.#themes.keys());
  }

  /**
   * Looks up a single editor color identifier in `themeName` (or the active
   * theme when omitted), returning `null` if the color is not defined.
   */
  getColor(colorId: string, themeName?: string): string | null {
    const theme = this.getTheme(themeName);
    return getOwnColor(theme.colors, colorId);
  }

  /**
   * Resolves the effective foreground, background, and font style for a
   * dot-separated `tokenType` (e.g. `"keyword.control.ts"`) using longest
   * dot-delimited prefix specificity and per-theme memoization.
   */
  resolveTokenStyle(tokenType: string, themeName?: string): ResolvedTokenStyle {
    const theme = this.getTheme(themeName);
    const normalizedToken = tokenType.trim();

    let cache = this.#tokenCache.get(theme.name);
    if (cache) {
      const cached = cache.get(normalizedToken);
      if (cached) {
        return cached;
      }
    } else {
      cache = new Map<string, ResolvedTokenStyle>();
      this.#tokenCache.set(theme.name, cache);
    }

    let ruleIndex = this.#ruleIndices.get(theme.name);
    if (!ruleIndex) {
      ruleIndex = buildRuleIndex(theme.rules);
      this.#ruleIndices.set(theme.name, ruleIndex);
    }

    let foreground: string | null = null;
    let background: string | null = null;
    let fontStyle: string | null = null;

    const applyScope = (scope: string): void => {
      const match = ruleIndex.get(scope);
      if (!match) return;
      if (match.foreground !== undefined) {
        foreground = match.foreground;
      }
      if (match.background !== undefined) {
        background = match.background;
      }
      if (match.fontStyle !== undefined) {
        fontStyle = match.fontStyle;
      }
    };

    applyScope("");

    if (normalizedToken.length > 0) {
      let dotIdx = normalizedToken.indexOf(".");
      while (dotIdx !== -1) {
        applyScope(normalizedToken.slice(0, dotIdx));
        dotIdx = normalizedToken.indexOf(".", dotIdx + 1);
      }
      applyScope(normalizedToken);
    }

    const result: ResolvedTokenStyle = {
      foreground,
      background,
      fontStyle,
    };
    cache.set(normalizedToken, result);
    return result;
  }

  /**
   * Returns the bracket pair highlight color for nesting `depth`, cycling
   * deterministically through `editorBracketHighlight.foreground1`..`6`.
   */
  getBracketColor(depth: number, themeName?: string): string {
    const theme = this.getTheme(themeName);
    const available: string[] = [];
    for (const key of BRACKET_COLOR_KEYS) {
      const color = getOwnColor(theme.colors, key);
      if (color !== null) {
        available.push(color);
      }
    }

    if (available.length > 0) {
      const len = available.length;
      const idx = ((Math.floor(depth) % len) + len) % len;
      return available[idx];
    }

    return (
      getOwnColor(theme.colors, "editor.foreground") ??
      BUILTIN_THEMES[theme.base].colors["editorBracketHighlight.foreground1"]
    );
  }

  /**
   * Exports theme colors as `--four-editor-*` CSS custom properties aligned
   * with `EDITOR_BASE_CSS` in `view-renderer.ts`.
   */
  toCssVariables(themeName?: string): Record<string, string> {
    const theme = this.getTheme(themeName);
    const vars: Record<string, string> = {};
    for (const [cssVar, candidates] of CSS_VARIABLE_MAP) {
      for (const colorId of candidates) {
        const value = getOwnColor(theme.colors, colorId);
        if (value !== null) {
          vars[cssVar] = value;
          break;
        }
      }
    }
    return vars;
  }

  /**
   * Disposes event listeners and releases internal resolution caches.
   * Idempotent.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#onDidChangeTheme.dispose();
    this.#tokenCache.clear();
    this.#ruleIndices.clear();
  }

  #ensureSeeded(): void {
    if (this.#seeded) return;
    this.#seeded = true;
    for (const name of BUILTIN_THEME_NAMES) {
      this.#themes.set(name, materializeTheme(name, BUILTIN_THEMES[name]));
    }
  }
}

/** Lazily instantiated default {@link ThemeService} singleton. */
let defaultThemeService: ThemeService | null = null;

/**
 * Returns the lazily created default {@link ThemeService} singleton.
 */
export function getDefaultThemeService(): ThemeService {
  if (defaultThemeService === null) {
    defaultThemeService = new ThemeService();
  }
  return defaultThemeService;
}

/**
 * Registers or redefines a theme in the default {@link ThemeService}.
 */
export function defineTheme(
  themeName: string,
  themeData: IStandaloneThemeData,
): void {
  getDefaultThemeService().defineTheme(themeName, themeData);
}

/**
 * Switches the active theme in the default {@link ThemeService}.
 */
export function setTheme(themeName: string): void {
  getDefaultThemeService().setTheme(themeName);
}

/**
 * Returns a resolved theme from the default {@link ThemeService} (or the
 * active theme when `themeName` is omitted).
 */
export function getTheme(themeName?: string): ResolvedTheme {
  return getDefaultThemeService().getTheme(themeName);
}

/**
 * Subscribes to active theme change events on the default {@link ThemeService}.
 */
export const onDidChangeTheme: IEvent<ResolvedTheme> = (listener) =>
  getDefaultThemeService().onDidChangeTheme(listener);
