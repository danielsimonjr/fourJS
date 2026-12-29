/**
 * Public interfaces, event payloads, service descriptors, and stateless helpers
 * for the standalone {@link CodeEditor} widget (`IStandaloneCodeEditor`).
 */

import type { ClipboardAdapter } from "./interaction/clipboard-ime.js";
import type {
  ICursorPositionChangedEvent,
  ICursorSelectionChangedEvent,
} from "./interaction/cursor-helpers.js";
import type {
  CommandHandler,
  IActionDescriptor,
  IEditorAction,
  KeyEventLike,
} from "./interaction/keybindings.js";
import type {
  ContextKeyValue,
  IContextKey,
} from "./interaction/context-keys.js";
import type {
  ComputedEditorOptions,
  IEditorOptions,
  IStandaloneEditorConstructionOptions,
} from "./interaction/options-types.js";
import type { LanguageRegistry } from "./language/language-registry.js";
import type { ThemeService } from "./language/themes.js";
import type {
  IEditorDecorationsCollection,
  IModelDecorationsChangedEvent,
  IModelDeltaDecoration,
} from "./model/decorations.js";
import type { MarkerService } from "./model/markers.js";
import type { ModelRegistry } from "./model/model-registry.js";
import type {
  IPosition,
  IRange,
  ISelection,
  Position,
  Range,
  Selection,
} from "./model/primitives.js";
import type {
  IModelLanguageChangedEvent,
  IModelOptionsChangedEvent,
  ITextModel,
} from "./model/text-model-types.js";
import type {
  CursorStateComputer,
  EditorDisposable,
  IEvent,
  IIdentifiedSingleEditOperation,
  IModelContentChangedEvent,
  Uri,
} from "./model/uri-events.js";
import type { EditorViewSnapshot } from "./view/view-snapshot.js";
import type {
  EditorLayoutInfo,
  IScrollEvent,
  ScrollPositionInput,
  ScrollType,
} from "./view/word-wrap.js";
import type {
  IContentWidget,
  IOverlayWidget,
  IViewZoneChangeAccessor,
} from "./widgets/widget-managers.js";

/** Default intrinsic editor width in logical pixels when none is specified. */
export const DEFAULT_EDITOR_WIDTH = 640;

/** Default intrinsic editor height in logical pixels when none is specified. */
export const DEFAULT_EDITOR_HEIGHT = 400;

/**
 * Explicit width and height dimensions passed to {@link IStandaloneCodeEditor.layout}.
 */
export interface EditorDimension {
  /** Target editor width in logical pixels. */
  readonly width: number;
  /** Target editor height in logical pixels. */
  readonly height: number;
}

/**
 * Payload emitted by {@link IStandaloneCodeEditor.onDidChangeModel} when the
 * editor's attached text model is swapped or detached.
 */
export interface IModelChangedEvent {
  /** URI of the previously attached model, or `null` if previously detached. */
  readonly oldModelUrl: Uri | null;
  /** URI of the newly attached model, or `null` if now detached. */
  readonly newModelUrl: Uri | null;
}

/**
 * Payload emitted by {@link IStandaloneCodeEditor.onDidChangeConfiguration}
 * listing top-level resolved option keys that changed.
 */
export interface IConfigurationChangedEvent {
  /** Resolved {@link ComputedEditorOptions} keys whose values changed. */
  readonly changedKeys: readonly (keyof ComputedEditorOptions)[];
}

/**
 * Serializable snapshot of cursor selections, scroll offsets, and collapsed
 * fold lines captured by {@link IStandaloneCodeEditor.saveViewState}.
 */
export interface ICodeEditorViewState {
  /** Ordered cursor selections (primary cursor at index `0`). */
  readonly cursorState: readonly Selection[];
  /** Vertical scroll offset in logical pixels. */
  readonly scrollTop: number;
  /** Horizontal scroll offset in logical pixels. */
  readonly scrollLeft: number;
  /** Sorted 1-based start line numbers of currently collapsed folding regions. */
  readonly collapsedFoldLines: readonly number[];
}

/**
 * Optional button, modifier, and click-count details accepted by pointer event
 * handlers on {@link IStandaloneCodeEditor}.
 */
export interface EditorMouseEventOptions {
  /** Pointer button index (`0` = primary, `1` = middle, `2` = secondary). Defaults to `0`. */
  readonly button?: number;
  /** Whether the Alt / Option modifier was held. Defaults to `false`. */
  readonly altKey?: boolean;
  /** Whether the Control modifier was held. Defaults to `false`. */
  readonly ctrlKey?: boolean;
  /** Whether the Shift modifier was held. Defaults to `false`. */
  readonly shiftKey?: boolean;
  /** Whether the Meta / Command modifier was held. Defaults to `false`. */
  readonly metaKey?: boolean;
  /** Click multiplicity (`1` = single, `2` = double, `3` = triple). Defaults to `1`. */
  readonly detail?: number;
}

/**
 * Pointer event payload returned and emitted by mouse handlers on
 * {@link IStandaloneCodeEditor}.
 */
export interface IEditorMouseEvent {
  /** Editor-relative horizontal coordinate in logical pixels. */
  readonly x: number;
  /** Editor-relative vertical coordinate in logical pixels. */
  readonly y: number;
  /** Hit-tested 1-based document position, or `null` when detached. */
  readonly position: Position | null;
  /** Pointer button index (`0` = primary). */
  readonly button: number;
  /** Whether the Alt / Option modifier was held. */
  readonly altKey: boolean;
  /** Whether the Control modifier was held. */
  readonly ctrlKey: boolean;
  /** Whether the Shift modifier was held. */
  readonly shiftKey: boolean;
  /** Whether the Meta / Command modifier was held. */
  readonly metaKey: boolean;
  /** Click multiplicity (`1` = single, `2` = double, `3` = triple). */
  readonly detail: number;
}

/**
 * Optional injectable service container passed to {@link CodeEditor} and
 * {@link createEditor}. Any omitted service falls back to its lazy default
 * singleton (or an in-memory clipboard adapter).
 */
export interface CodeEditorServices {
  /** Model registry used for creating implicit models and resolving workspace edits. */
  readonly models?: ModelRegistry;
  /** Theme service supplying syntax token styles, bracket colors, and CSS variables. */
  readonly themes?: ThemeService;
  /** Language registry supplying grammars, configurations, and intelligence providers. */
  readonly languages?: LanguageRegistry;
  /** Diagnostic marker service for squiggles, hover aggregation, and F8 navigation. */
  readonly markers?: MarkerService;
  /** Clipboard storage adapter for copy/cut/paste commands. */
  readonly clipboard?: ClipboardAdapter;
}

/**
 * Options accepted by {@link IStandaloneCodeEditor.getValue}.
 */
export interface EditorGetValueOptions {
  /** Whether to preserve a leading UTF-8 BOM if present on the model. */
  readonly preserveBOM?: boolean;
  /** Optional explicit line ending override (`"\n"` or `"\r\n"`). */
  readonly lineEnding?: string;
}

/**
 * Monaco-compatible standalone code editor interface exposing document access,
 * multi-cursor manipulation, edits, actions, commands, configuration, layout,
 * scrolling/revealing, view state, widgets, input handlers, rendering, and
 * typed lifecycle events.
 */
export interface IStandaloneCodeEditor extends EditorDisposable {
  /** Returns the deterministic unique editor identifier (e.g. `"editor-1"`). */
  getId(): string;
  /** Returns the full text of the attached model, or `""` when detached. */
  getValue(options?: EditorGetValueOptions): string;
  /** Replaces the entire text of the attached model (no-op when detached or disposed). */
  setValue(newValue: string): void;
  /** Returns the currently attached {@link ITextModel}, or `null` if detached. */
  getModel(): ITextModel | null;
  /** Attaches `model` (or detaches when `null`), updating all model-scoped controllers. */
  setModel(model: ITextModel | null): void;
  /** Returns the primary cursor {@link Position}, or `null` when detached. */
  getPosition(): Position | null;
  /** Moves the primary cursor to `position`, collapsing to a single cursor. */
  setPosition(position: IPosition, source?: string): void;
  /** Returns the primary {@link Selection}, or `null` when detached. */
  getSelection(): Selection | null;
  /** Replaces all cursors with a single selection or range. */
  setSelection(selection: ISelection | IRange, source?: string): void;
  /** Returns all active selections with the primary selection first, or `null` when detached. */
  getSelections(): Selection[] | null;
  /** Replaces all active selections, normalizing and merging overlaps. */
  setSelections(selections: readonly ISelection[], source?: string): void;
  /**
   * Applies undoable `edits` to the attached model if editable, optionally
   * computing post-edit cursor selections. Returns `true` if applied.
   */
  executeEdits(
    source: string | null | undefined,
    edits: readonly IIdentifiedSingleEditOperation[],
    endCursorState?: readonly Selection[] | CursorStateComputer,
  ): boolean;
  /** Inserts an explicit undo stack boundary on the attached model. */
  pushUndoStop(): boolean;
  /** Triggers a registered command/action handler or `"type"` text insertion. */
  trigger(
    source: string | null | undefined,
    handlerId: string,
    payload?: unknown,
  ): void;
  /** Executes a registered command by `commandId` with optional `args`. */
  executeCommand(
    source: string | null | undefined,
    commandId: string,
    ...args: unknown[]
  ): unknown;
  /** Registers an editor action along with its command and optional keybindings. */
  addAction(descriptor: IActionDescriptor): EditorDisposable;
  /** Registers an anonymous command optionally bound to `keybinding` under `context`. */
  addCommand(
    keybinding: number,
    handler: CommandHandler,
    context?: string,
  ): string | null;
  /** Creates a typed {@link IContextKey} handle on this editor's context key service. */
  createContextKey<T extends ContextKeyValue>(
    key: string,
    defaultValue: T,
  ): IContextKey<T>;
  /** Looks up a registered editor action by `id`, or returns `null`. */
  getAction(id: string): IEditorAction | null;
  /** Returns all registered actions whose preconditions currently hold. */
  getSupportedActions(): IEditorAction[];
  /** Merges `newOptions`, refreshes affected subsystems, and emits {@link onDidChangeConfiguration}. */
  updateOptions(newOptions: IEditorOptions): void;
  /** Returns the current fully resolved {@link ComputedEditorOptions} snapshot. */
  getOptions(): ComputedEditorOptions;
  /** Returns a single resolved option value by key. */
  getOption<K extends keyof ComputedEditorOptions>(
    id: K,
  ): ComputedEditorOptions[K];
  /** Returns a shallow copy of the raw partial {@link IEditorOptions} configured on this editor. */
  getRawOptions(): IEditorOptions;
  /** Runs layout, optionally resizing to `dimension`, and syncs viewport geometry. */
  layout(dimension?: EditorDimension): void;
  /** Returns the latest computed {@link EditorLayoutInfo}. */
  getLayoutInfo(): EditorLayoutInfo;
  /** Focuses this editor and emits text/widget focus events. */
  focus(): void;
  /** Removes focus from this editor and emits text/widget blur events. */
  blur(): void;
  /** Returns `true` while this editor's text surface holds focus. */
  hasTextFocus(): boolean;
  /** Returns `true` while this editor or an attached editor widget holds focus. */
  hasWidgetFocus(): boolean;
  /** Atomically replaces `oldDecorations` with `newDecorations` scoped to this editor. */
  deltaDecorations(
    oldDecorations: readonly string[],
    newDecorations: readonly IModelDeltaDecoration[],
  ): string[];
  /** Creates a scoped {@link IEditorDecorationsCollection} bound to the current model. */
  createDecorationsCollection(
    decorations?: readonly IModelDeltaDecoration[],
  ): IEditorDecorationsCollection;
  /** Returns visible model {@link Range}s currently intersecting the viewport. */
  getVisibleRanges(): Range[];
  /** Minimally scrolls vertically so `lineNumber` is visible. */
  revealLine(lineNumber: number, scrollType?: ScrollType): void;
  /** Scrolls vertically so `lineNumber` is centered in the viewport. */
  revealLineInCenter(lineNumber: number, scrollType?: ScrollType): void;
  /** Centers `lineNumber` vertically only when outside the current viewport. */
  revealLineInCenterIfOutsideViewport(
    lineNumber: number,
    scrollType?: ScrollType,
  ): void;
  /** Minimally scrolls vertically and horizontally so `position` is visible. */
  revealPosition(position: IPosition, scrollType?: ScrollType): void;
  /** Centers `position` vertically and ensures its column is visible horizontally. */
  revealPositionInCenter(position: IPosition, scrollType?: ScrollType): void;
  /** Minimally scrolls vertically and horizontally so `range` is visible. */
  revealRange(range: IRange, scrollType?: ScrollType): void;
  /** Centers `range` vertically and ensures its columns are visible horizontally. */
  revealRangeInCenter(range: IRange, scrollType?: ScrollType): void;
  /** Returns the current vertical scroll offset in logical pixels. */
  getScrollTop(): number;
  /** Sets the vertical scroll offset in logical pixels. */
  setScrollTop(newScrollTop: number, scrollType?: ScrollType): void;
  /** Returns the current horizontal scroll offset in logical pixels. */
  getScrollLeft(): number;
  /** Sets the horizontal scroll offset in logical pixels. */
  setScrollLeft(newScrollLeft: number, scrollType?: ScrollType): void;
  /** Returns the total vertical scrollable height in logical pixels. */
  getScrollHeight(): number;
  /** Returns the total horizontal scrollable width in logical pixels. */
  getScrollWidth(): number;
  /** Atomically updates vertical and/or horizontal scroll offsets. */
  setScrollPosition(
    position: ScrollPositionInput,
    scrollType?: ScrollType,
  ): void;
  /** Captures cursor, scroll, and collapsed folding state, or `null` when detached. */
  saveViewState(): ICodeEditorViewState | null;
  /** Restores previously captured view state onto the attached model and viewport. */
  restoreViewState(state: ICodeEditorViewState | null): void;
  /** Registers an anchored {@link IContentWidget}. */
  addContentWidget(widget: IContentWidget): void;
  /** Requests a layout refresh for a registered {@link IContentWidget}. */
  layoutContentWidget(widget: IContentWidget): void;
  /** Removes a registered {@link IContentWidget}. */
  removeContentWidget(widget: IContentWidget): void;
  /** Registers a viewport-relative {@link IOverlayWidget}. */
  addOverlayWidget(widget: IOverlayWidget): void;
  /** Requests a layout refresh for a registered {@link IOverlayWidget}. */
  layoutOverlayWidget(widget: IOverlayWidget): void;
  /** Removes a registered {@link IOverlayWidget}. */
  removeOverlayWidget(widget: IOverlayWidget): void;
  /** Executes a batched inline view zone update transaction. */
  changeViewZones(callback: (accessor: IViewZoneChangeAccessor) => void): void;
  /** Processes a key-down event through keybindings or printable text input. Returns `true` if handled. */
  handleKeyDown(event: KeyEventLike): boolean;
  /** Processes a key-up event and emits {@link onKeyUp}. */
  handleKeyUp(event: KeyEventLike): void;
  /** Processes a pointer-down event at editor-relative `(x, y)` coordinates. */
  handleMouseDown(
    x: number,
    y: number,
    opts?: EditorMouseEventOptions,
  ): IEditorMouseEvent;
  /** Processes a pointer-move event at editor-relative `(x, y)` coordinates. */
  handleMouseMove(
    x: number,
    y: number,
    opts?: EditorMouseEventOptions,
  ): IEditorMouseEvent;
  /** Processes a pointer-up event at editor-relative `(x, y)` coordinates. */
  handleMouseUp(
    x: number,
    y: number,
    opts?: EditorMouseEventOptions,
  ): IEditorMouseEvent;
  /** Scrolls the viewport by `(deltaX, deltaY)` logical pixels. */
  handleWheel(deltaX: number, deltaY: number): void;
  /** Inserts typed text honoring read-only mode, auto-closing pairs, and electric outdent. */
  type(text: string): void;
  /** Builds a virtualized {@link EditorViewSnapshot}, renders it to any mounted DOM host, and notifies skins. */
  renderSnapshot(): EditorViewSnapshot | null;
  /** Returns `true` if this editor has been disposed. */
  isDisposed(): boolean;
  /** Disposes this editor, owned model (if any), controllers, DOM mount, and listeners. */
  dispose(): void;

  /** Event fired when the attached model's content changes. */
  readonly onDidChangeModelContent: IEvent<IModelContentChangedEvent>;
  /** Event fired when the attached model is replaced or detached. */
  readonly onDidChangeModel: IEvent<IModelChangedEvent>;
  /** Event fired when the attached model's language identifier changes. */
  readonly onDidChangeModelLanguage: IEvent<IModelLanguageChangedEvent>;
  /** Event fired when the attached model's formatting options change. */
  readonly onDidChangeModelOptions: IEvent<IModelOptionsChangedEvent>;
  /** Event fired when decorations on the attached model change. */
  readonly onDidChangeModelDecorations: IEvent<IModelDecorationsChangedEvent>;
  /** Event fired when one or more cursor active positions change. */
  readonly onDidChangeCursorPosition: IEvent<ICursorPositionChangedEvent>;
  /** Event fired when one or more cursor selections change. */
  readonly onDidChangeCursorSelection: IEvent<ICursorSelectionChangedEvent>;
  /** Event fired when viewport scroll offsets or scroll extents change. */
  readonly onDidScrollChange: IEvent<IScrollEvent>;
  /** Event fired when computed {@link EditorLayoutInfo} changes. */
  readonly onDidLayoutChange: IEvent<EditorLayoutInfo>;
  /** Event fired when the editor text surface gains focus. */
  readonly onDidFocusEditorText: IEvent<void>;
  /** Event fired when the editor text surface loses focus. */
  readonly onDidBlurEditorText: IEvent<void>;
  /** Event fired when the editor or an editor widget gains focus. */
  readonly onDidFocusEditorWidget: IEvent<void>;
  /** Event fired when the editor and its widgets lose focus. */
  readonly onDidBlurEditorWidget: IEvent<void>;
  /** Event fired when resolved editor options change via {@link updateOptions}. */
  readonly onDidChangeConfiguration: IEvent<IConfigurationChangedEvent>;
  /** Event fired on every key-down event received by {@link handleKeyDown}. */
  readonly onKeyDown: IEvent<KeyEventLike>;
  /** Event fired on every key-up event received by {@link handleKeyUp}. */
  readonly onKeyUp: IEvent<KeyEventLike>;
  /** Event fired on every pointer-down event received by {@link handleMouseDown}. */
  readonly onMouseDown: IEvent<IEditorMouseEvent>;
  /** Event fired on every pointer-move event received by {@link handleMouseMove}. */
  readonly onMouseMove: IEvent<IEditorMouseEvent>;
  /** Event fired on every pointer-up event received by {@link handleMouseUp}. */
  readonly onMouseUp: IEvent<IEditorMouseEvent>;
  /** Event fired immediately before this editor finishes disposing. */
  readonly onDidDispose: IEvent<void>;
}

/** Shared no-op disposable returned after editor disposal. */
export const NOOP_DISPOSABLE: EditorDisposable = {
  dispose(): void {},
};

/** Returns an empty decorations collection used when an editor is detached. */
export function createEmptyDecorationsCollection(): IEditorDecorationsCollection {
  return {
    get length(): number {
      return 0;
    },
    set(): string[] {
      return [];
    },
    append(): string[] {
      return [];
    },
    clear(): void {},
    getRange(): Range | null {
      return null;
    },
    getRanges(): Range[] {
      return [];
    },
    has(): boolean {
      return false;
    },
  };
}

/** Extracts mutable {@link IEditorOptions} from standalone construction options. */
export function extractRawEditorOptions(
  options: IStandaloneEditorConstructionOptions | undefined,
): IEditorOptions {
  if (!options) {
    return {};
  }
  const {
    value: _value,
    language: _language,
    model: _model,
    theme: _theme,
    uri: _uri,
    ...rest
  } = options;
  return rest;
}

/** Builds a fallback {@link EditorLayoutInfo} when no model/viewport is attached. */
export function createDetachedLayoutInfo(
  width: number,
  height: number,
  options: ComputedEditorOptions,
): EditorLayoutInfo {
  const safeW = Math.max(0, width);
  const safeH = Math.max(0, height);
  const charWidth = options.fontInfo.typicalHalfwidthCharacterWidth;
  return {
    width: safeW,
    height: safeH,
    glyphMarginLeft: 0,
    glyphMarginWidth: 0,
    lineNumbersLeft: 0,
    lineNumbersWidth: 0,
    decorationsLeft: 0,
    decorationsWidth: 0,
    contentLeft: 0,
    contentWidth: safeW,
    minimapLeft: safeW,
    minimapWidth: 0,
    verticalScrollbarWidth: 0,
    horizontalScrollbarHeight: 0,
    overviewRulerLeft: safeW,
    overviewRulerWidth: 0,
    viewportColumn: Math.max(1, Math.floor(safeW / charWidth)),
  };
}

/** Returns `true` when `event` represents a printable single character or surrogate pair. */
export function isPrintableKeyEvent(event: KeyEventLike): boolean {
  if (event.modifiers.ctrl || event.modifiers.meta || event.modifiers.alt) {
    return false;
  }
  const key = event.key;
  if (key.length === 0) {
    return false;
  }
  if (key.length === 1) {
    const code = key.charCodeAt(0);
    return code >= 0x20 && code !== 0x7f;
  }
  if (key.length === 2) {
    const hi = key.charCodeAt(0);
    const lo = key.charCodeAt(1);
    return hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff;
  }
  return false;
}

/** Type guard for `"type"` trigger payloads containing a `text` string. */
export function isTypePayload(
  value: unknown,
): value is { readonly text: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "text" in value &&
    typeof (value as { readonly text?: unknown }).text === "string"
  );
}
