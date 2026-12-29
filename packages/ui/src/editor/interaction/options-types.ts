/**
 * Monaco-compatible editor configuration option type definitions and resolved
 * snapshot interfaces for `@fourjs/ui`.
 */

import type { ITextModel } from "../model/text-model-types.js";
import type { Uri } from "../model/uri-events.js";

/**
 * Line number display mode or custom formatter function.
 */
export type LineNumbersType =
  "on" | "off" | "relative" | "interval" | ((lineNumber: number) => string);

/**
 * Word wrapping strategy for long lines.
 */
export type WordWrapMode = "off" | "on" | "wordWrapColumn" | "bounded";

/**
 * Indentation strategy applied to wrapped continuation lines.
 */
export type WrappingIndent = "none" | "same" | "indent" | "deepIndent";

/**
 * Whitespace character visibility mode.
 */
export type RenderWhitespaceMode =
  "none" | "boundary" | "selection" | "trailing" | "all";

/**
 * Active line highlight mode.
 */
export type RenderLineHighlightMode = "none" | "gutter" | "line" | "all";

/**
 * Visual caret style.
 */
export type CursorStyle =
  | "line"
  | "block"
  | "underline"
  | "line-thin"
  | "block-outline"
  | "underline-thin";

/**
 * Caret blink animation mode.
 */
export type CursorBlinkingStyle =
  "blink" | "smooth" | "phase" | "expand" | "solid";

/**
 * Auto-closing rule for brackets and quotes.
 */
export type AutoClosingBehavior =
  "always" | "languageDefined" | "beforeWhitespace" | "never";

/**
 * Auto-surround rule when typing a bracket or quote with a selection.
 */
export type AutoSurroundBehavior =
  "languageDefined" | "quotes" | "brackets" | "never";

/**
 * Auto-indentation aggressiveness level.
 */
export type AutoIndentMode = "none" | "keep" | "brackets" | "advanced" | "full";

/**
 * Accessibility and screen-reader mode.
 */
export type AccessibilitySupportMode = "auto" | "off" | "on";

/**
 * Vertical ruler specification (column number or column with custom color).
 */
export type IRulerOption =
  | number
  | {
      /** 1-based column at which to draw the vertical guide. */
      readonly column: number;
      /** Optional CSS color override for this ruler. */
      readonly color?: string;
    };

/**
 * Normalized vertical ruler specification.
 */
export interface ResolvedRulerOption {
  /** Positive integer column index. */
  readonly column: number;
  /** Optional CSS color override. */
  readonly color: string | null;
}

/**
 * Minimap configuration options.
 */
export interface IEditorMinimapOptions {
  /** Whether the minimap is enabled. Defaults to `true`. */
  readonly enabled?: boolean;
  /** Hide the minimap until hovered. Defaults to `false`. */
  readonly autohide?: boolean;
  /** Which side of the editor renders the minimap. Defaults to `"right"`. */
  readonly side?: "right" | "left";
  /** Sizing strategy for the minimap viewport. Defaults to `"proportional"`. */
  readonly size?: "proportional" | "fill" | "fit";
  /** When to show the viewport slider. Defaults to `"mouseover"`. */
  readonly showSlider?: "always" | "mouseover";
  /** Render actual character blocks vs simplified bars. Defaults to `true`. */
  readonly renderCharacters?: boolean;
  /** Maximum columns sampled per line in the minimap. Defaults to `120`. */
  readonly maxColumn?: number;
  /** Scale multiplier (`1`, `2`, or `3`). Defaults to `1`. */
  readonly scale?: number;
}

/**
 * Resolved minimap configuration.
 */
export interface ResolvedMinimapOptions {
  /** Whether the minimap is enabled. */
  readonly enabled: boolean;
  /** Hide the minimap until hovered. */
  readonly autohide: boolean;
  /** Side of the editor where the minimap appears. */
  readonly side: "right" | "left";
  /** Minimap sizing mode. */
  readonly size: "proportional" | "fill" | "fit";
  /** Viewport slider visibility mode. */
  readonly showSlider: "always" | "mouseover";
  /** Whether character strips are rendered. */
  readonly renderCharacters: boolean;
  /** Maximum columns sampled per line. */
  readonly maxColumn: number;
  /** Scale multiplier (`1`..`3`). */
  readonly scale: number;
}

/**
 * Scrollbar visibility and sizing options.
 */
export interface IEditorScrollbarOptions {
  /** Vertical scrollbar visibility. Defaults to `"auto"`. */
  readonly vertical?: "auto" | "visible" | "hidden";
  /** Horizontal scrollbar visibility. Defaults to `"auto"`. */
  readonly horizontal?: "auto" | "visible" | "hidden";
  /** Vertical scrollbar width in logical pixels. Defaults to `14`. */
  readonly verticalScrollbarSize?: number;
  /** Horizontal scrollbar height in logical pixels. Defaults to `10`. */
  readonly horizontalScrollbarSize?: number;
  /** Consume wheel events even when scroll limits are reached. Defaults to `true`. */
  readonly alwaysConsumeMouseWheel?: boolean;
  /** Show top/left scroll shadows. Defaults to `true`. */
  readonly useShadows?: boolean;
}

/**
 * Resolved scrollbar options.
 */
export interface ResolvedScrollbarOptions {
  /** Vertical scrollbar visibility. */
  readonly vertical: "auto" | "visible" | "hidden";
  /** Horizontal scrollbar visibility. */
  readonly horizontal: "auto" | "visible" | "hidden";
  /** Vertical scrollbar width in pixels. */
  readonly verticalScrollbarSize: number;
  /** Horizontal scrollbar height in pixels. */
  readonly horizontalScrollbarSize: number;
  /** Always consume wheel events. */
  readonly alwaysConsumeMouseWheel: boolean;
  /** Render scroll shadows. */
  readonly useShadows: boolean;
}

/**
 * Sticky scroll header options.
 */
export interface IEditorStickyScrollOptions {
  /** Pin enclosing scope headers at top of viewport. Defaults to `false`. */
  readonly enabled?: boolean;
  /** Maximum pinned header lines. Defaults to `5`. */
  readonly maxLineCount?: number;
}

/**
 * Resolved sticky scroll options.
 */
export interface ResolvedStickyScrollOptions {
  /** Whether sticky scroll is enabled. */
  readonly enabled: boolean;
  /** Maximum pinned header lines. */
  readonly maxLineCount: number;
}

/**
 * Indentation and bracket-pair guide options.
 */
export interface IEditorGuidesOptions {
  /** Render vertical indentation guides. Defaults to `true`. */
  readonly indentation?: boolean;
  /** Render vertical bracket pair guides. Defaults to `false`. */
  readonly bracketPairs?: boolean | "active";
  /** Render horizontal bracket pair guides. Defaults to `"active"`. */
  readonly bracketPairsHorizontal?: boolean | "active";
  /** Highlight active scope indentation guide. Defaults to `true`. */
  readonly highlightActiveIndentation?: boolean;
  /** Highlight active bracket pair guide. Defaults to `true`. */
  readonly highlightActiveBracketPair?: boolean;
}

/**
 * Resolved indentation and bracket-pair guide options.
 */
export interface ResolvedGuidesOptions {
  /** Whether vertical indentation guides are drawn. */
  readonly indentation: boolean;
  /** Bracket pair vertical guide mode. */
  readonly bracketPairs: boolean | "active";
  /** Bracket pair horizontal guide mode. */
  readonly bracketPairsHorizontal: boolean | "active";
  /** Highlight active scope indentation guide. */
  readonly highlightActiveIndentation: boolean;
  /** Highlight active bracket pair guide. */
  readonly highlightActiveBracketPair: boolean;
}

/**
 * Rainbow bracket pair colorization options.
 */
export interface IEditorBracketPairColorizationOptions {
  /** Enable depth-based bracket pair colorization. Defaults to `true`. */
  readonly enabled?: boolean;
  /** Maintain independent color pools per bracket type. Defaults to `false`. */
  readonly independentColorPoolPerBracketType?: boolean;
}

/**
 * Resolved bracket pair colorization options.
 */
export interface ResolvedBracketPairColorizationOptions {
  /** Whether bracket pair colorization is enabled. */
  readonly enabled: boolean;
  /** Independent color pool per bracket type. */
  readonly independentColorPoolPerBracketType: boolean;
}

/**
 * Find widget configuration options.
 */
export interface IEditorFindOptions {
  /** Seed find query from current selection/word. Defaults to `"always"`. */
  readonly seedSearchStringFromSelection?: "never" | "always" | "selection";
  /** Automatically scope find to selection. Defaults to `"never"`. */
  readonly autoFindInSelection?: "never" | "always" | "multiline";
  /** Add extra top padding while find widget is open. Defaults to `true`. */
  readonly addExtraSpaceOnTop?: boolean;
  /** Wrap around start/end when navigating matches. Defaults to `true`. */
  readonly loop?: boolean;
}

/**
 * Resolved find widget options.
 */
export interface ResolvedFindOptions {
  /** Seed search string behavior. */
  readonly seedSearchStringFromSelection: "never" | "always" | "selection";
  /** Auto find-in-selection behavior. */
  readonly autoFindInSelection: "never" | "always" | "multiline";
  /** Reserve extra space at top of editor. */
  readonly addExtraSpaceOnTop: boolean;
  /** Loop around document boundaries. */
  readonly loop: boolean;
}

/**
 * Top and bottom internal viewport padding in pixels.
 */
export interface IEditorPaddingOptions {
  /** Padding above the first line in pixels. Defaults to `0`. */
  readonly top?: number;
  /** Padding below the last line in pixels. Defaults to `0`. */
  readonly bottom?: number;
}

/**
 * Resolved top and bottom viewport padding.
 */
export interface ResolvedPaddingOptions {
  /** Top padding in pixels. */
  readonly top: number;
  /** Bottom padding in pixels. */
  readonly bottom: number;
}

/**
 * Hover tooltip options.
 */
export interface IEditorHoverOptions {
  /** Enable hover widget. Defaults to `true`. */
  readonly enabled?: boolean;
  /** Hover trigger delay in milliseconds. Defaults to `300`. */
  readonly delay?: number;
  /** Keep hover open when pointer moves into it. Defaults to `true`. */
  readonly sticky?: boolean;
}

/**
 * Resolved hover options.
 */
export interface ResolvedHoverOptions {
  /** Whether hover is enabled. */
  readonly enabled: boolean;
  /** Hover delay in milliseconds. */
  readonly delay: number;
  /** Sticky hover behavior. */
  readonly sticky: boolean;
}

/**
 * Inlay hints display options.
 */
export interface IEditorInlayHintsOptions {
  /** Enable inlay hints (`"on"`, `"off"`, `"offUnlessPressed"`, `"onUnlessPressed"`). Defaults to `"on"`. */
  readonly enabled?: "on" | "off" | "offUnlessPressed" | "onUnlessPressed";
  /** Optional inlay hint font size in pixels (`0` derives from editor `fontSize`). */
  readonly fontSize?: number;
  /** Optional inlay hint font family. */
  readonly fontFamily?: string;
  /** Render padding around inlay hints. Defaults to `false`. */
  readonly padding?: boolean;
}

/**
 * Resolved inlay hints options.
 */
export interface ResolvedInlayHintsOptions {
  /** Inlay hints visibility mode. */
  readonly enabled: "on" | "off" | "offUnlessPressed" | "onUnlessPressed";
  /** Resolved font size in pixels. */
  readonly fontSize: number;
  /** Resolved font family. */
  readonly fontFamily: string;
  /** Whether padding is enabled. */
  readonly padding: boolean;
}

/**
 * Code-action lightbulb options.
 */
export interface IEditorLightbulbOptions {
  /** Enable code action lightbulb indicator. Defaults to `"on"`. */
  readonly enabled?: "off" | "onCode" | "on";
}

/**
 * Resolved lightbulb options.
 */
export interface ResolvedLightbulbOptions {
  /** Lightbulb display mode. */
  readonly enabled: "off" | "onCode" | "on";
}

/**
 * Quick suggestion trigger options while typing.
 */
export type IEditorQuickSuggestionsOptions =
  | boolean
  | {
      /** Trigger in ordinary code. */
      readonly other?: boolean | "on" | "off" | "inline";
      /** Trigger inside comments. */
      readonly comments?: boolean | "on" | "off" | "inline";
      /** Trigger inside string literals. */
      readonly strings?: boolean | "on" | "off" | "inline";
    };

/**
 * Resolved quick suggestion flags.
 */
export interface ResolvedQuickSuggestionsOptions {
  /** Enabled in normal code. */
  readonly other: boolean;
  /** Enabled in comments. */
  readonly comments: boolean;
  /** Enabled in strings. */
  readonly strings: boolean;
}

/**
 * Signature help / parameter hint options.
 */
export interface IEditorParameterHintOptions {
  /** Enable parameter hints. Defaults to `true`. */
  readonly enabled?: boolean;
  /** Cycle through overloads when reaching start/end. Defaults to `true`. */
  readonly cycle?: boolean;
}

/**
 * Resolved parameter hint options.
 */
export interface ResolvedParameterHintOptions {
  /** Whether parameter hints are enabled. */
  readonly enabled: boolean;
  /** Whether overload navigation cycles. */
  readonly cycle: boolean;
}

/**
 * Derived font metrics used for monospace cell layout and hit-testing.
 */
export interface EditorFontInfo {
  /** CSS font family stack. */
  readonly fontFamily: string;
  /** Font size in logical pixels. */
  readonly fontSize: number;
  /** Resolved line height in logical pixels. */
  readonly lineHeight: number;
  /** Additional letter spacing in logical pixels. */
  readonly letterSpacing: number;
  /** Typical width of a monospace half-width character in logical pixels. */
  readonly typicalHalfwidthCharacterWidth: number;
  /** Typical width of a full-width CJK character in logical pixels. */
  readonly typicalFullwidthCharacterWidth: number;
  /** Width of a single space character in logical pixels. */
  readonly spaceWidth: number;
}

/**
 * Mutable editor configuration options accepted by `updateOptions()` and
 * `createEditor()`.
 */
export interface IEditorOptions {
  /** Prevent text edits when `true`. Defaults to `false`. */
  readonly readOnly?: boolean;
  /** Optional message displayed when editing is attempted in read-only mode. */
  readonly readOnlyMessage?: string;
  /** Line number display mode or custom formatter. Defaults to `"on"`. */
  readonly lineNumbers?: LineNumbersType;
  /** Minimum character columns reserved for line numbers. Defaults to `5`. */
  readonly lineNumbersMinChars?: number;
  /** Width of the line decorations/folding gutter in pixels. Defaults to `10`. */
  readonly lineDecorationsWidth?: number;
  /** Show the left glyph margin for breakpoints/icons. Defaults to `false`. */
  readonly glyphMargin?: boolean;
  /** Enable code folding. Defaults to `true`. */
  readonly folding?: boolean;
  /** When to show folding chevrons. Defaults to `"mouseover"`. */
  readonly showFoldingControls?: "always" | "never" | "mouseover";
  /** Vertical column rulers. Defaults to `[]`. */
  readonly rulers?: readonly IRulerOption[];
  /** Whitespace rendering mode. Defaults to `"selection"`. */
  readonly renderWhitespace?: RenderWhitespaceMode;
  /** Render invisible control characters. Defaults to `false`. */
  readonly renderControlCharacters?: boolean;
  /** Active line highlight mode. Defaults to `"line"`. */
  readonly renderLineHighlight?: RenderLineHighlightMode;
  /** Word wrapping strategy. Defaults to `"off"`. */
  readonly wordWrap?: WordWrapMode;
  /** Column limit for `"wordWrapColumn"` and `"bounded"` modes. Defaults to `80`. */
  readonly wordWrapColumn?: number;
  /** Indentation style of wrapped lines. Defaults to `"same"`. */
  readonly wrappingIndent?: WrappingIndent;
  /** Number of columns per tab. Defaults to `4`. */
  readonly tabSize?: number;
  /** Insert spaces on Tab. Defaults to `true`. */
  readonly insertSpaces?: boolean;
  /** Auto-detect indentation from model contents. Defaults to `true`. */
  readonly detectIndentation?: boolean;
  /** Trim auto-inserted trailing whitespace. Defaults to `true`. */
  readonly trimAutoWhitespace?: boolean;
  /** Font family CSS stack. */
  readonly fontFamily?: string;
  /** Font size in logical pixels. Defaults to `14`. */
  readonly fontSize?: number;
  /** Line height in logical pixels (`0` computes `round(fontSize * 1.35)`). */
  readonly lineHeight?: number;
  /** Extra letter spacing in logical pixels. Defaults to `0`. */
  readonly letterSpacing?: number;
  /** Caret visual style. Defaults to `"line"`. */
  readonly cursorStyle?: CursorStyle;
  /** Caret blink animation style. Defaults to `"blink"`. */
  readonly cursorBlinking?: CursorBlinkingStyle;
  /** Caret width in pixels for `"line"` style. Defaults to `2`. */
  readonly cursorWidth?: number;
  /** Smooth caret animation mode. Defaults to `"off"`. */
  readonly cursorSmoothCaretAnimation?: "off" | "explicit" | "on";
  /** Minimap options. */
  readonly minimap?: IEditorMinimapOptions;
  /** Scrollbar options. */
  readonly scrollbar?: IEditorScrollbarOptions;
  /** Allow scrolling past the last line. Defaults to `true`. */
  readonly scrollBeyondLastLine?: boolean;
  /** Extra horizontal columns beyond the longest line. Defaults to `5`. */
  readonly scrollBeyondLastColumn?: number;
  /** Smooth animated scrolling. Defaults to `false`. */
  readonly smoothScrolling?: boolean;
  /** Mouse wheel vertical/horizontal sensitivity multiplier. Defaults to `1`. */
  readonly mouseWheelScrollSensitivity?: number;
  /** Sticky scroll options. */
  readonly stickyScroll?: IEditorStickyScrollOptions;
  /** Indentation & bracket guide options. */
  readonly guides?: IEditorGuidesOptions;
  /** Bracket pair colorization options. */
  readonly bracketPairColorization?: IEditorBracketPairColorizationOptions;
  /** Matching bracket highlight mode. Defaults to `"always"`. */
  readonly matchBrackets?: "never" | "near" | "always";
  /** Auto-closing bracket rule. Defaults to `"languageDefined"`. */
  readonly autoClosingBrackets?: AutoClosingBehavior;
  /** Auto-closing quote rule. Defaults to `"languageDefined"`. */
  readonly autoClosingQuotes?: AutoClosingBehavior;
  /** Auto-closing pair delete rule on Backspace. Defaults to `"auto"`. */
  readonly autoClosingDelete?: "always" | "auto" | "never";
  /** Auto-closing skip-over rule when typing closing char. Defaults to `"auto"`. */
  readonly autoClosingOvertype?: "always" | "auto" | "never";
  /** Auto-surround behavior when typing delimiters with selection. Defaults to `"languageDefined"`. */
  readonly autoSurround?: AutoSurroundBehavior;
  /** Auto-indentation mode. Defaults to `"full"`. */
  readonly autoIndent?: AutoIndentMode;
  /** Format while typing trigger characters. Defaults to `false`. */
  readonly formatOnType?: boolean;
  /** Format pasted content. Defaults to `false`. */
  readonly formatOnPaste?: boolean;
  /** Quick IntelliSense suggestions while typing. Defaults to `true`. */
  readonly quickSuggestions?: IEditorQuickSuggestionsOptions;
  /** Trigger suggest widget on language trigger characters. Defaults to `true`. */
  readonly suggestOnTriggerCharacters?: boolean;
  /** Accept selected suggestion on Enter. Defaults to `"on"`. */
  readonly acceptSuggestionOnEnter?: "on" | "smart" | "off";
  /** Signature help / parameter hint options. */
  readonly parameterHints?: IEditorParameterHintOptions;
  /** Hover tooltip options. */
  readonly hover?: IEditorHoverOptions;
  /** Enable CodeLens display. Defaults to `true`. */
  readonly codeLens?: boolean;
  /** Inlay hints options. */
  readonly inlayHints?: IEditorInlayHintsOptions;
  /** Code-action lightbulb options. */
  readonly lightbulb?: IEditorLightbulbOptions;
  /** Find widget options. */
  readonly find?: IEditorFindOptions;
  /** Accessibility & screen-reader support mode. Defaults to `"auto"`. */
  readonly accessibilitySupport?: AccessibilitySupportMode;
  /** Accessible label (`aria-label`) for the editor surface. */
  readonly ariaLabel?: string;
  /** Observe container resize automatically when DOM host is mounted. Defaults to `false`. */
  readonly automaticLayout?: boolean;
  /** Render overflow widgets with fixed positioning. Defaults to `false`. */
  readonly fixedOverflowWidgets?: boolean;
  /** Top/bottom viewport padding. */
  readonly padding?: IEditorPaddingOptions;
  /** Number of overview ruler lanes (`0`..`3`). Defaults to `3`. */
  readonly overviewRulerLanes?: number;
  /** Word separator characters used for word navigation and selection. */
  readonly wordSeparators?: string;
  /** Modifier key for Alt/Ctrl+Click multi-cursor insertion. Defaults to `"alt"`. */
  readonly multiCursorModifier?: "ctrlCmd" | "alt";
  /** Enable column/box selection mode by default. Defaults to `false`. */
  readonly columnSelection?: boolean;
  /** Semantic highlighting enabled flag. Defaults to `true`. */
  readonly semanticHighlighting?: boolean;
}

/**
 * Construction options passed to `createEditor(container, options)`.
 */
export interface IStandaloneEditorConstructionOptions extends IEditorOptions {
  /** Initial text value (creates a new model if `model` is omitted). */
  readonly value?: string;
  /** Initial language ID (e.g. `"typescript"`, `"json"`, `"plaintext"`). */
  readonly language?: string;
  /** Existing text model to attach (pass `null` to start detached). */
  readonly model?: ITextModel | null;
  /** Initial color theme name (e.g. `"vs"`, `"vs-dark"`, `"hc-black"`, `"hc-light"`). */
  readonly theme?: string;
  /** Optional URI for the implicitly created model. */
  readonly uri?: Uri;
}

/**
 * Fully resolved and validated editor configuration snapshot.
 */
export interface ComputedEditorOptions {
  /** Read-only mode flag. */
  readonly readOnly: boolean;
  /** Read-only notice message. */
  readonly readOnlyMessage: string;
  /** Line number mode or formatter. */
  readonly lineNumbers: LineNumbersType;
  /** Minimum character digits for line numbers. */
  readonly lineNumbersMinChars: number;
  /** Width of line decorations gutter in pixels. */
  readonly lineDecorationsWidth: number;
  /** Glyph margin enabled flag. */
  readonly glyphMargin: boolean;
  /** Folding enabled flag. */
  readonly folding: boolean;
  /** Folding chevron visibility. */
  readonly showFoldingControls: "always" | "never" | "mouseover";
  /** Normalized rulers list. */
  readonly rulers: readonly ResolvedRulerOption[];
  /** Whitespace visibility mode. */
  readonly renderWhitespace: RenderWhitespaceMode;
  /** Render control characters flag. */
  readonly renderControlCharacters: boolean;
  /** Active line highlight mode. */
  readonly renderLineHighlight: RenderLineHighlightMode;
  /** Word wrap mode. */
  readonly wordWrap: WordWrapMode;
  /** Word wrap column. */
  readonly wordWrapColumn: number;
  /** Wrapping indent strategy. */
  readonly wrappingIndent: WrappingIndent;
  /** Tab size in columns. */
  readonly tabSize: number;
  /** Insert spaces flag. */
  readonly insertSpaces: boolean;
  /** Detect indentation flag. */
  readonly detectIndentation: boolean;
  /** Trim auto-inserted trailing whitespace flag. */
  readonly trimAutoWhitespace: boolean;
  /** Computed font and cell metrics. */
  readonly fontInfo: EditorFontInfo;
  /** Caret visual style. */
  readonly cursorStyle: CursorStyle;
  /** Caret blink style. */
  readonly cursorBlinking: CursorBlinkingStyle;
  /** Caret width in pixels. */
  readonly cursorWidth: number;
  /** Smooth caret animation mode. */
  readonly cursorSmoothCaretAnimation: "off" | "explicit" | "on";
  /** Resolved minimap options. */
  readonly minimap: ResolvedMinimapOptions;
  /** Resolved scrollbar options. */
  readonly scrollbar: ResolvedScrollbarOptions;
  /** Scroll beyond last line flag. */
  readonly scrollBeyondLastLine: boolean;
  /** Extra horizontal columns beyond longest line. */
  readonly scrollBeyondLastColumn: number;
  /** Smooth scrolling flag. */
  readonly smoothScrolling: boolean;
  /** Mouse wheel sensitivity multiplier. */
  readonly mouseWheelScrollSensitivity: number;
  /** Resolved sticky scroll options. */
  readonly stickyScroll: ResolvedStickyScrollOptions;
  /** Resolved guides options. */
  readonly guides: ResolvedGuidesOptions;
  /** Resolved bracket pair colorization options. */
  readonly bracketPairColorization: ResolvedBracketPairColorizationOptions;
  /** Matching bracket highlight mode. */
  readonly matchBrackets: "never" | "near" | "always";
  /** Auto-closing brackets behavior. */
  readonly autoClosingBrackets: AutoClosingBehavior;
  /** Auto-closing quotes behavior. */
  readonly autoClosingQuotes: AutoClosingBehavior;
  /** Auto-closing delete behavior. */
  readonly autoClosingDelete: "always" | "auto" | "never";
  /** Auto-closing overtype behavior. */
  readonly autoClosingOvertype: "always" | "auto" | "never";
  /** Auto-surround behavior. */
  readonly autoSurround: AutoSurroundBehavior;
  /** Auto-indent mode. */
  readonly autoIndent: AutoIndentMode;
  /** Format on type flag. */
  readonly formatOnType: boolean;
  /** Format on paste flag. */
  readonly formatOnPaste: boolean;
  /** Resolved quick suggestion flags. */
  readonly quickSuggestions: ResolvedQuickSuggestionsOptions;
  /** Suggest on trigger characters flag. */
  readonly suggestOnTriggerCharacters: boolean;
  /** Accept suggestion on Enter mode. */
  readonly acceptSuggestionOnEnter: "on" | "smart" | "off";
  /** Resolved parameter hint options. */
  readonly parameterHints: ResolvedParameterHintOptions;
  /** Resolved hover options. */
  readonly hover: ResolvedHoverOptions;
  /** CodeLens enabled flag. */
  readonly codeLens: boolean;
  /** Resolved inlay hints options. */
  readonly inlayHints: ResolvedInlayHintsOptions;
  /** Resolved lightbulb options. */
  readonly lightbulb: ResolvedLightbulbOptions;
  /** Resolved find widget options. */
  readonly find: ResolvedFindOptions;
  /** Accessibility support mode. */
  readonly accessibilitySupport: AccessibilitySupportMode;
  /** Accessible label. */
  readonly ariaLabel: string;
  /** Automatic layout resize observer flag. */
  readonly automaticLayout: boolean;
  /** Fixed overflow widgets flag. */
  readonly fixedOverflowWidgets: boolean;
  /** Resolved padding options. */
  readonly padding: ResolvedPaddingOptions;
  /** Number of overview ruler lanes. */
  readonly overviewRulerLanes: number;
  /** Word separator string. */
  readonly wordSeparators: string;
  /** Multi-cursor click modifier. */
  readonly multiCursorModifier: "ctrlCmd" | "alt";
  /** Column selection mode flag. */
  readonly columnSelection: boolean;
  /** Semantic highlighting enabled flag. */
  readonly semanticHighlighting: boolean;
}
