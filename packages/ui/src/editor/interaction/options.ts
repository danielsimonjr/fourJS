/**
 * Monaco-compatible editor configuration defaults, normalization, merging, and
 * change diffing for `@fourjs/ui`.
 */

import type {
  ComputedEditorOptions,
  EditorFontInfo,
  IEditorOptions,
  IEditorQuickSuggestionsOptions,
  IRulerOption,
  ResolvedQuickSuggestionsOptions,
  ResolvedRulerOption,
} from "./options-types.js";

/**
 * Default monospace font family stack for `@fourjs/ui` code editors.
 */
export const DEFAULT_EDITOR_FONT_FAMILY = 'Consolas, "Courier New", monospace';

/**
 * Default word separator characters matching Monaco.
 */
const DEFAULT_OPTION_WORD_SEPARATORS = "`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/?";

function clampInt(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function clampFloat(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function resolveQuickSuggestionFlag(
  value: boolean | "on" | "off" | "inline" | undefined,
  fallback: boolean,
): boolean {
  if (value === undefined) return fallback;
  if (typeof value === "boolean") return value;
  return value !== "off";
}

function resolveQuickSuggestions(
  opt: IEditorQuickSuggestionsOptions | undefined,
): ResolvedQuickSuggestionsOptions {
  if (opt === undefined) {
    return { other: true, comments: false, strings: false };
  }
  if (typeof opt === "boolean") {
    return { other: opt, comments: opt, strings: opt };
  }
  return {
    other: resolveQuickSuggestionFlag(opt.other, true),
    comments: resolveQuickSuggestionFlag(opt.comments, false),
    strings: resolveQuickSuggestionFlag(opt.strings, false),
  };
}

function resolveRulers(
  rulers: readonly IRulerOption[] | undefined,
): readonly ResolvedRulerOption[] {
  if (!rulers || rulers.length === 0) return [];
  const out: ResolvedRulerOption[] = [];
  for (const entry of rulers) {
    if (typeof entry === "number") {
      if (Number.isFinite(entry) && entry > 0) {
        out.push({ column: Math.round(entry), color: null });
      }
    } else if (Number.isFinite(entry.column) && entry.column > 0) {
      out.push({
        column: Math.round(entry.column),
        color: entry.color ?? null,
      });
    }
  }
  return out;
}

/**
 * Resolves raw partial {@link IEditorOptions} into a validated
 * {@link ComputedEditorOptions} snapshot with deterministic font metrics.
 */
export function resolveEditorOptions(
  raw: IEditorOptions = {},
): ComputedEditorOptions {
  const fontFamily =
    raw.fontFamily && raw.fontFamily.trim().length > 0
      ? raw.fontFamily
      : DEFAULT_EDITOR_FONT_FAMILY;
  const fontSize = clampInt(raw.fontSize, 14, 6, 100);
  const lineHeight =
    typeof raw.lineHeight === "number" &&
    Number.isFinite(raw.lineHeight) &&
    raw.lineHeight > 0
      ? Math.max(fontSize, Math.round(raw.lineHeight))
      : Math.max(Math.round(fontSize * 1.35), fontSize + 4);
  const letterSpacing = clampFloat(raw.letterSpacing, 0, -5, 20);
  const typicalHalfwidthCharacterWidth = Math.max(
    1,
    fontSize * 0.6 + letterSpacing,
  );
  const typicalFullwidthCharacterWidth = typicalHalfwidthCharacterWidth * 2;
  const fontInfo: EditorFontInfo = {
    fontFamily,
    fontSize,
    lineHeight,
    letterSpacing,
    typicalHalfwidthCharacterWidth,
    typicalFullwidthCharacterWidth,
    spaceWidth: typicalHalfwidthCharacterWidth,
  };

  const inlayFontSize =
    raw.inlayHints?.fontSize && raw.inlayHints.fontSize > 0
      ? clampInt(raw.inlayHints.fontSize, Math.max(6, fontSize - 2), 6, 100)
      : Math.max(6, Math.round(fontSize * 0.9));

  return {
    readOnly: raw.readOnly ?? false,
    readOnlyMessage: raw.readOnlyMessage ?? "Cannot edit in read-only editor",
    lineNumbers: raw.lineNumbers ?? "on",
    lineNumbersMinChars: clampInt(raw.lineNumbersMinChars, 5, 1, 20),
    lineDecorationsWidth: clampInt(raw.lineDecorationsWidth, 10, 0, 100),
    glyphMargin: raw.glyphMargin ?? false,
    folding: raw.folding ?? true,
    showFoldingControls: raw.showFoldingControls ?? "mouseover",
    rulers: resolveRulers(raw.rulers),
    renderWhitespace: raw.renderWhitespace ?? "selection",
    renderControlCharacters: raw.renderControlCharacters ?? false,
    renderLineHighlight: raw.renderLineHighlight ?? "line",
    wordWrap: raw.wordWrap ?? "off",
    wordWrapColumn: clampInt(raw.wordWrapColumn, 80, 1, 10000),
    wrappingIndent: raw.wrappingIndent ?? "same",
    tabSize: clampInt(raw.tabSize, 4, 1, 32),
    insertSpaces: raw.insertSpaces ?? true,
    detectIndentation: raw.detectIndentation ?? true,
    trimAutoWhitespace: raw.trimAutoWhitespace ?? true,
    fontInfo,
    cursorStyle: raw.cursorStyle ?? "line",
    cursorBlinking: raw.cursorBlinking ?? "blink",
    cursorWidth: clampInt(raw.cursorWidth, 2, 1, 20),
    cursorSmoothCaretAnimation: raw.cursorSmoothCaretAnimation ?? "off",
    minimap: {
      enabled: raw.minimap?.enabled ?? true,
      autohide: raw.minimap?.autohide ?? false,
      side: raw.minimap?.side ?? "right",
      size: raw.minimap?.size ?? "proportional",
      showSlider: raw.minimap?.showSlider ?? "mouseover",
      renderCharacters: raw.minimap?.renderCharacters ?? true,
      maxColumn: clampInt(raw.minimap?.maxColumn, 120, 10, 500),
      scale: clampInt(raw.minimap?.scale, 1, 1, 3),
    },
    scrollbar: {
      vertical: raw.scrollbar?.vertical ?? "auto",
      horizontal: raw.scrollbar?.horizontal ?? "auto",
      verticalScrollbarSize: clampInt(
        raw.scrollbar?.verticalScrollbarSize,
        14,
        0,
        40,
      ),
      horizontalScrollbarSize: clampInt(
        raw.scrollbar?.horizontalScrollbarSize,
        10,
        0,
        40,
      ),
      alwaysConsumeMouseWheel: raw.scrollbar?.alwaysConsumeMouseWheel ?? true,
      useShadows: raw.scrollbar?.useShadows ?? true,
    },
    scrollBeyondLastLine: raw.scrollBeyondLastLine ?? true,
    scrollBeyondLastColumn: clampInt(raw.scrollBeyondLastColumn, 5, 0, 100),
    smoothScrolling: raw.smoothScrolling ?? false,
    mouseWheelScrollSensitivity: clampFloat(
      raw.mouseWheelScrollSensitivity,
      1,
      0.1,
      20,
    ),
    stickyScroll: {
      enabled: raw.stickyScroll?.enabled ?? false,
      maxLineCount: clampInt(raw.stickyScroll?.maxLineCount, 5, 1, 20),
    },
    guides: {
      indentation: raw.guides?.indentation ?? true,
      bracketPairs: raw.guides?.bracketPairs ?? false,
      bracketPairsHorizontal: raw.guides?.bracketPairsHorizontal ?? "active",
      highlightActiveIndentation:
        raw.guides?.highlightActiveIndentation ?? true,
      highlightActiveBracketPair:
        raw.guides?.highlightActiveBracketPair ?? true,
    },
    bracketPairColorization: {
      enabled: raw.bracketPairColorization?.enabled ?? true,
      independentColorPoolPerBracketType:
        raw.bracketPairColorization?.independentColorPoolPerBracketType ??
        false,
    },
    matchBrackets: raw.matchBrackets ?? "always",
    autoClosingBrackets: raw.autoClosingBrackets ?? "languageDefined",
    autoClosingQuotes: raw.autoClosingQuotes ?? "languageDefined",
    autoClosingDelete: raw.autoClosingDelete ?? "auto",
    autoClosingOvertype: raw.autoClosingOvertype ?? "auto",
    autoSurround: raw.autoSurround ?? "languageDefined",
    autoIndent: raw.autoIndent ?? "full",
    formatOnType: raw.formatOnType ?? false,
    formatOnPaste: raw.formatOnPaste ?? false,
    quickSuggestions: resolveQuickSuggestions(raw.quickSuggestions),
    suggestOnTriggerCharacters: raw.suggestOnTriggerCharacters ?? true,
    acceptSuggestionOnEnter: raw.acceptSuggestionOnEnter ?? "on",
    parameterHints: {
      enabled: raw.parameterHints?.enabled ?? true,
      cycle: raw.parameterHints?.cycle ?? true,
    },
    hover: {
      enabled: raw.hover?.enabled ?? true,
      delay: clampInt(raw.hover?.delay, 300, 0, 10000),
      sticky: raw.hover?.sticky ?? true,
    },
    codeLens: raw.codeLens ?? true,
    inlayHints: {
      enabled: raw.inlayHints?.enabled ?? "on",
      fontSize: inlayFontSize,
      fontFamily: raw.inlayHints?.fontFamily ?? fontFamily,
      padding: raw.inlayHints?.padding ?? false,
    },
    lightbulb: {
      enabled: raw.lightbulb?.enabled ?? "on",
    },
    find: {
      seedSearchStringFromSelection:
        raw.find?.seedSearchStringFromSelection ?? "always",
      autoFindInSelection: raw.find?.autoFindInSelection ?? "never",
      addExtraSpaceOnTop: raw.find?.addExtraSpaceOnTop ?? true,
      loop: raw.find?.loop ?? true,
    },
    accessibilitySupport: raw.accessibilitySupport ?? "auto",
    ariaLabel: raw.ariaLabel ?? "Editor content",
    automaticLayout: raw.automaticLayout ?? false,
    fixedOverflowWidgets: raw.fixedOverflowWidgets ?? false,
    padding: {
      top: clampInt(raw.padding?.top, 0, 0, 500),
      bottom: clampInt(raw.padding?.bottom, 0, 0, 500),
    },
    overviewRulerLanes: clampInt(raw.overviewRulerLanes, 3, 0, 3),
    wordSeparators: raw.wordSeparators ?? DEFAULT_OPTION_WORD_SEPARATORS,
    multiCursorModifier: raw.multiCursorModifier ?? "alt",
    columnSelection: raw.columnSelection ?? false,
    semanticHighlighting: raw.semanticHighlighting ?? true,
  };
}

/**
 * Default resolved editor options snapshot.
 */
export const DEFAULT_EDITOR_OPTIONS: ComputedEditorOptions =
  /* @__PURE__ */ resolveEditorOptions();

/**
 * Shallowly merges top-level options while deeply merging nested sub-option
 * objects (`minimap`, `scrollbar`, `stickyScroll`, `guides`,
 * `bracketPairColorization`, `parameterHints`, `hover`, `inlayHints`,
 * `lightbulb`, `find`, `padding`).
 */
export function mergeEditorOptions(
  base: IEditorOptions,
  update: IEditorOptions,
): IEditorOptions {
  return {
    ...base,
    ...update,
    minimap:
      base.minimap || update.minimap
        ? { ...base.minimap, ...update.minimap }
        : undefined,
    scrollbar:
      base.scrollbar || update.scrollbar
        ? { ...base.scrollbar, ...update.scrollbar }
        : undefined,
    stickyScroll:
      base.stickyScroll || update.stickyScroll
        ? { ...base.stickyScroll, ...update.stickyScroll }
        : undefined,
    guides:
      base.guides || update.guides
        ? { ...base.guides, ...update.guides }
        : undefined,
    bracketPairColorization:
      base.bracketPairColorization || update.bracketPairColorization
        ? { ...base.bracketPairColorization, ...update.bracketPairColorization }
        : undefined,
    parameterHints:
      base.parameterHints || update.parameterHints
        ? { ...base.parameterHints, ...update.parameterHints }
        : undefined,
    hover:
      base.hover || update.hover
        ? { ...base.hover, ...update.hover }
        : undefined,
    inlayHints:
      base.inlayHints || update.inlayHints
        ? { ...base.inlayHints, ...update.inlayHints }
        : undefined,
    lightbulb:
      base.lightbulb || update.lightbulb
        ? { ...base.lightbulb, ...update.lightbulb }
        : undefined,
    find:
      base.find || update.find ? { ...base.find, ...update.find } : undefined,
    padding:
      base.padding || update.padding
        ? { ...base.padding, ...update.padding }
        : undefined,
  };
}

function shallowEqualRecord(a: object, b: object): boolean {
  const entriesA = Object.entries(a);
  const entriesB = Object.entries(b);
  if (entriesA.length !== entriesB.length) return false;
  for (const [key, val] of entriesA) {
    if ((b as Record<string, unknown>)[key] !== val) return false;
  }
  return true;
}

/**
 * Returns the list of top-level {@link ComputedEditorOptions} keys whose values
 * changed between `prev` and `next`.
 */
export function diffComputedOptions(
  prev: ComputedEditorOptions,
  next: ComputedEditorOptions,
): (keyof ComputedEditorOptions)[] {
  const changed: (keyof ComputedEditorOptions)[] = [];
  const keys = Object.keys(next) as (keyof ComputedEditorOptions)[];
  for (const key of keys) {
    const a = prev[key];
    const b = next[key];
    if (a === b) continue;
    if (key === "rulers") {
      const ra = prev.rulers;
      const rb = next.rulers;
      if (
        ra.length === rb.length &&
        ra.every((r, i) => r.column === rb[i].column && r.color === rb[i].color)
      ) {
        continue;
      }
      changed.push(key);
      continue;
    }
    if (
      typeof a === "object" &&
      a !== null &&
      typeof b === "object" &&
      b !== null
    ) {
      if (!shallowEqualRecord(a, b)) {
        changed.push(key);
      }
      continue;
    }
    changed.push(key);
  }
  return changed;
}
