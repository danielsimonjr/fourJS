/**
 * Standalone Monaco-compatible code editor widget (`CodeEditor` /
 * `IStandaloneCodeEditor`) and {@link createEditor} factory for `@fourjs/ui`.
 *
 * Original native TypeScript implementation for fourJS extending
 * {@link UIWidget} so code editors participate directly in the unified fourJS
 * scene graph, layout engine, focus/keyboard routing, and {@link WidgetSkin}
 * visual contract while wiring all Monaco-compatible editor subsystems
 * (text model, piece-tree undo/redo, multi-cursor, viewport virtualization,
 * minimap, DOM renderer, themes, Monarch & semantic tokenization, folding,
 * brackets/auto-closing/auto-indent, find/replace, markers, language providers,
 * snippets, interactive widgets, and accessibility).
 *
 * Public API shape, action identifiers, and controller orchestration are
 * inspired by the MIT-licensed Monaco Editor / VS Code standalone code editor
 * architecture.
 */

import type { Vector2 } from "@fourjs/math";

import { UIWidget } from "../widget.js";

import { EditorAccessibilityController } from "./accessibility.js";
import {
  AutoClosingController,
  AutoIndentController,
  BracketController,
  type BracketTokenScopeChecker,
} from "./brackets-indent.js";
import {
  ClipboardController,
  IMEController,
  type ClipboardAdapter,
} from "./clipboard-ime.js";
import type {
  IEditorDecorationsCollection,
  IModelDecorationsChangedEvent,
  IModelDeltaDecoration,
} from "./decorations.js";
import {
  CursorChangeReason,
  CursorController,
  type ICursorPositionChangedEvent,
  type ICursorSelectionChangedEvent,
} from "./cursor.js";
import { FindController } from "./find-replace.js";
import { FoldingController } from "./folding.js";
import {
  ActionRegistry,
  CommandPaletteModel,
  CommandRegistry,
  ContextKeyService,
  KeyCode,
  KeyMod,
  KeybindingService,
  type CommandHandler,
  type ContextKeyValue,
  type IActionDescriptor,
  type IContextKey,
  type IEditorAction,
  type KeyEventLike,
} from "./keybindings.js";
import {
  LanguageRegistry,
  SnippetController,
  getDefaultLanguageRegistry,
} from "./languages.js";
import { MarkerService, getDefaultMarkerService } from "./markers.js";
import { MinimapModel } from "./minimap.js";
import { SemanticTokensController, TokenizationController } from "./monarch.js";
import {
  diffComputedOptions,
  mergeEditorOptions,
  resolveEditorOptions,
  type ComputedEditorOptions,
  type IEditorOptions,
  type IStandaloneEditorConstructionOptions,
} from "./options.js";
import {
  ModelRegistry,
  getDefaultModelRegistry,
  type IModelLanguageChangedEvent,
  type IModelOptionsChangedEvent,
  type ITextModel,
} from "./text-model.js";
import { ThemeService, getDefaultThemeService } from "./themes.js";
import {
  EndOfLinePreference,
  EventSignal,
  Position,
  Range,
  Selection,
  type CursorStateComputer,
  type EditorDisposable,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IModelContentChangedEvent,
  type IPosition,
  type IRange,
  type ISelection,
  type Uri,
} from "./types.js";
import {
  EditorDOMRenderer,
  buildEditorViewSnapshot,
  type EditorDOMHost,
  type EditorViewSnapshot,
  type FoldGutterState,
  type RenderTokenSpan,
} from "./view-renderer.js";
import {
  ScrollType,
  ViewportManager,
  type EditorLayoutInfo,
  type IScrollEvent,
  type ScrollPositionInput,
} from "./viewport.js";
import {
  CodeActionController,
  CodeLensController,
  CommandPaletteController,
  ContentWidgetManager,
  HoverController,
  InlayHintsController,
  OverlayWidgetManager,
  PeekController,
  RenameController,
  SignatureHelpController,
  SuggestController,
  ViewZoneManager,
  type IContentWidget,
  type IOverlayWidget,
  type IViewZoneChangeAccessor,
} from "./widgets.js";

/** Default intrinsic editor width in logical pixels when none is specified. */
const DEFAULT_EDITOR_WIDTH = 640;

/** Default intrinsic editor height in logical pixels when none is specified. */
const DEFAULT_EDITOR_HEIGHT = 400;

/** Monotonic deterministic counter for editor IDs and decoration owner IDs. */
let nextEditorSequence = 1;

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

const NOOP_DISPOSABLE: EditorDisposable = {
  dispose(): void {},
};

function createEmptyDecorationsCollection(): IEditorDecorationsCollection {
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

function extractRawEditorOptions(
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

function createDetachedLayoutInfo(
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

function isPrintableKeyEvent(event: KeyEventLike): boolean {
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
  // Support single surrogate pair emoji / non-BMP characters.
  if (key.length === 2) {
    const hi = key.charCodeAt(0);
    const lo = key.charCodeAt(1);
    return hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff;
  }
  return false;
}

function isTypePayload(value: unknown): value is { readonly text: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "text" in value &&
    typeof (value as { readonly text?: unknown }).text === "string"
  );
}

/**
 * Full-featured Monaco-compatible code editor widget extending {@link UIWidget}
 * and implementing {@link IStandaloneCodeEditor}.
 *
 * Works both headlessly (inside a `@fourjs/ui` scene graph with `Panel`,
 * `WidgetSkin`, and `@fourjs/input`) and mounted onto any duck-typed
 * {@link EditorDOMHost} via {@link EditorDOMRenderer}.
 */
export class CodeEditor extends UIWidget implements IStandaloneCodeEditor {
  readonly #id: string;
  readonly #ownerId: number;
  readonly #models: ModelRegistry;
  readonly #themes: ThemeService;
  readonly #languages: LanguageRegistry;
  readonly #markers: MarkerService;

  readonly #contextKeys: ContextKeyService;
  readonly #commands: CommandRegistry;
  readonly #keybindings: KeybindingService;
  readonly #actions: ActionRegistry;
  readonly #paletteModel: CommandPaletteModel;
  readonly #commandPalette: CommandPaletteController;
  readonly #clipboard: ClipboardController;
  readonly #minimap: MinimapModel;
  readonly #brackets: BracketController;
  readonly #autoClosing: AutoClosingController;
  readonly #autoIndent: AutoIndentController;
  readonly #snippets: SnippetController;
  readonly #semanticTokens: SemanticTokensController;
  readonly #contentWidgets: ContentWidgetManager;
  readonly #overlayWidgets: OverlayWidgetManager;
  readonly #viewZones: ViewZoneManager;
  readonly #accessibilityController: EditorAccessibilityController;
  readonly #domRenderer: EditorDOMRenderer | null;

  #rawOptions: IEditorOptions;
  #options: ComputedEditorOptions;
  #defaultWidth: number;
  #defaultHeight: number;
  #viewportWidth: number;
  #viewportHeight: number;

  #model: ITextModel | null = null;
  #ownsModel = false;
  #cursor: CursorController | null = null;
  #viewport: ViewportManager | null = null;
  #ime: IMEController | null = null;
  #tokenization: TokenizationController | null = null;
  #folding: FoldingController | null = null;
  #find: FindController | null = null;
  #suggest: SuggestController | null = null;
  #hover: HoverController | null = null;
  #signatureHelp: SignatureHelpController | null = null;
  #codeActions: CodeActionController | null = null;
  #codeLens: CodeLensController | null = null;
  #inlayHints: InlayHintsController | null = null;
  #peek: PeekController | null = null;
  #rename: RenameController | null = null;

  readonly #editorDisposables: EditorDisposable[] = [];
  readonly #modelDisposables: EditorDisposable[] = [];
  #nextCommandId = 1;
  #textFocused = false;
  #widgetFocused = false;
  #mouseDragging = false;
  #mouseDragAnchor: Position | null = null;
  #editorDisposed = false;

  readonly #onDidChangeModelContent =
    new EventSignal<IModelContentChangedEvent>();
  readonly #onDidChangeModel = new EventSignal<IModelChangedEvent>();
  readonly #onDidChangeModelLanguage =
    new EventSignal<IModelLanguageChangedEvent>();
  readonly #onDidChangeModelOptions =
    new EventSignal<IModelOptionsChangedEvent>();
  readonly #onDidChangeModelDecorations =
    new EventSignal<IModelDecorationsChangedEvent>();
  readonly #onDidChangeCursorPosition =
    new EventSignal<ICursorPositionChangedEvent>();
  readonly #onDidChangeCursorSelection =
    new EventSignal<ICursorSelectionChangedEvent>();
  readonly #onDidScrollChange = new EventSignal<IScrollEvent>();
  readonly #onDidLayoutChange = new EventSignal<EditorLayoutInfo>();
  readonly #onDidFocusEditorText = new EventSignal<void>();
  readonly #onDidBlurEditorText = new EventSignal<void>();
  readonly #onDidFocusEditorWidget = new EventSignal<void>();
  readonly #onDidBlurEditorWidget = new EventSignal<void>();
  readonly #onDidChangeConfiguration =
    new EventSignal<IConfigurationChangedEvent>();
  readonly #onKeyDown = new EventSignal<KeyEventLike>();
  readonly #onKeyUp = new EventSignal<KeyEventLike>();
  readonly #onMouseDown = new EventSignal<IEditorMouseEvent>();
  readonly #onMouseMove = new EventSignal<IEditorMouseEvent>();
  readonly #onMouseUp = new EventSignal<IEditorMouseEvent>();
  readonly #onDidDispose = new EventSignal<void>();

  /** Event fired when the attached model's content changes. */
  readonly onDidChangeModelContent: IEvent<IModelContentChangedEvent> =
    this.#onDidChangeModelContent.event;
  /** Event fired when the attached model is replaced or detached. */
  readonly onDidChangeModel: IEvent<IModelChangedEvent> =
    this.#onDidChangeModel.event;
  /** Event fired when the attached model's language identifier changes. */
  readonly onDidChangeModelLanguage: IEvent<IModelLanguageChangedEvent> =
    this.#onDidChangeModelLanguage.event;
  /** Event fired when the attached model's formatting options change. */
  readonly onDidChangeModelOptions: IEvent<IModelOptionsChangedEvent> =
    this.#onDidChangeModelOptions.event;
  /** Event fired when decorations on the attached model change. */
  readonly onDidChangeModelDecorations: IEvent<IModelDecorationsChangedEvent> =
    this.#onDidChangeModelDecorations.event;
  /** Event fired when one or more cursor active positions change. */
  readonly onDidChangeCursorPosition: IEvent<ICursorPositionChangedEvent> =
    this.#onDidChangeCursorPosition.event;
  /** Event fired when one or more cursor selections change. */
  readonly onDidChangeCursorSelection: IEvent<ICursorSelectionChangedEvent> =
    this.#onDidChangeCursorSelection.event;
  /** Event fired when viewport scroll offsets or scroll extents change. */
  readonly onDidScrollChange: IEvent<IScrollEvent> =
    this.#onDidScrollChange.event;
  /** Event fired when computed {@link EditorLayoutInfo} changes. */
  readonly onDidLayoutChange: IEvent<EditorLayoutInfo> =
    this.#onDidLayoutChange.event;
  /** Event fired when the editor text surface gains focus. */
  readonly onDidFocusEditorText: IEvent<void> =
    this.#onDidFocusEditorText.event;
  /** Event fired when the editor text surface loses focus. */
  readonly onDidBlurEditorText: IEvent<void> = this.#onDidBlurEditorText.event;
  /** Event fired when the editor or an editor widget gains focus. */
  readonly onDidFocusEditorWidget: IEvent<void> =
    this.#onDidFocusEditorWidget.event;
  /** Event fired when the editor and its widgets lose focus. */
  readonly onDidBlurEditorWidget: IEvent<void> =
    this.#onDidBlurEditorWidget.event;
  /** Event fired when resolved editor options change via {@link updateOptions}. */
  readonly onDidChangeConfiguration: IEvent<IConfigurationChangedEvent> =
    this.#onDidChangeConfiguration.event;
  /** Event fired on every key-down event received by {@link handleKeyDown}. */
  readonly onKeyDown: IEvent<KeyEventLike> = this.#onKeyDown.event;
  /** Event fired on every key-up event received by {@link handleKeyUp}. */
  readonly onKeyUp: IEvent<KeyEventLike> = this.#onKeyUp.event;
  /** Event fired on every pointer-down event received by {@link handleMouseDown}. */
  readonly onMouseDown: IEvent<IEditorMouseEvent> = this.#onMouseDown.event;
  /** Event fired on every pointer-move event received by {@link handleMouseMove}. */
  readonly onMouseMove: IEvent<IEditorMouseEvent> = this.#onMouseMove.event;
  /** Event fired on every pointer-up event received by {@link handleMouseUp}. */
  readonly onMouseUp: IEvent<IEditorMouseEvent> = this.#onMouseUp.event;
  /** Event fired immediately before this editor finishes disposing. */
  readonly onDidDispose: IEvent<void> = this.#onDidDispose.event;

  /**
   * Constructs a new {@link CodeEditor} optionally mounted into `container`,
   * configured with `options`, and backed by optional injected `services`.
   */
  constructor(
    container: EditorDOMHost | null,
    options: IStandaloneEditorConstructionOptions = {},
    services: CodeEditorServices = {},
  ) {
    const seq = nextEditorSequence++;
    const editorId = `editor-${seq}`;
    const rawOptions = extractRawEditorOptions(options);
    const computed = resolveEditorOptions(rawOptions);
    const initialWidth =
      container?.clientWidth && container.clientWidth > 0
        ? container.clientWidth
        : DEFAULT_EDITOR_WIDTH;
    const initialHeight =
      container?.clientHeight && container.clientHeight > 0
        ? container.clientHeight
        : DEFAULT_EDITOR_HEIGHT;

    const themes = services.themes ?? getDefaultThemeService();
    const accessibilityController = new EditorAccessibilityController(
      {
        accessibilitySupport: computed.accessibilitySupport,
        ariaLabel: computed.ariaLabel,
        readOnly: computed.readOnly,
      },
      themes,
    );

    super({
      id: editorId,
      focusable: true,
      interactive: true,
      accessibility: accessibilityController.toWidgetAccessibility(),
    });

    this.#id = editorId;
    this.#ownerId = seq;
    this.#models = services.models ?? getDefaultModelRegistry();
    this.#themes = themes;
    this.#languages = services.languages ?? getDefaultLanguageRegistry();
    this.#markers = services.markers ?? getDefaultMarkerService();

    if (options.theme !== undefined) {
      this.#themes.setTheme(options.theme);
    }

    this.#rawOptions = rawOptions;
    this.#options = computed;
    this.#defaultWidth = initialWidth;
    this.#defaultHeight = initialHeight;
    this.#viewportWidth = initialWidth;
    this.#viewportHeight = initialHeight;

    this.#contextKeys = new ContextKeyService();
    this.#commands = new CommandRegistry();
    this.#keybindings = new KeybindingService();
    this.#actions = new ActionRegistry(
      this.#commands,
      this.#keybindings,
      this.#contextKeys,
    );
    this.#paletteModel = new CommandPaletteModel(
      this.#actions,
      this.#keybindings,
    );
    this.#commandPalette = new CommandPaletteController(this.#paletteModel);
    this.#clipboard = new ClipboardController(services.clipboard);
    this.#minimap = new MinimapModel();
    this.#brackets = new BracketController();
    this.#autoClosing = new AutoClosingController();
    this.#autoIndent = new AutoIndentController();
    this.#snippets = new SnippetController();
    this.#semanticTokens = new SemanticTokensController();
    this.#contentWidgets = new ContentWidgetManager();
    this.#overlayWidgets = new OverlayWidgetManager();
    this.#viewZones = new ViewZoneManager();
    this.#accessibilityController = accessibilityController;

    this.#domRenderer =
      container !== null
        ? new EditorDOMRenderer(container, { ariaLabel: computed.ariaLabel })
        : null;
    if (this.#domRenderer !== null) {
      this.#domRenderer.applyThemeVariables(this.#themes.toCssVariables());
    }

    this.#initContextKeys();
    this.#registerDefaultActions();
    this.#wireEditorSubscriptions();

    if (options.model !== undefined) {
      this.#ownsModel = false;
      if (options.model !== null) {
        this.#model = options.model;
        this.#attachModel(options.model);
      }
    } else {
      const created = this.#models.createModel(
        options.value ?? "",
        options.language ?? "plaintext",
        options.uri,
        {
          tabSize: computed.tabSize,
          insertSpaces: computed.insertSpaces,
          trimAutoWhitespace: computed.trimAutoWhitespace,
        },
      );
      this.#ownsModel = true;
      this.#model = created;
      this.#attachModel(created);
    }
  }

  // --- Subsystem Getters -----------------------------------------------------

  /** Active multi-cursor controller, or `null` when no model is attached. */
  get cursor(): CursorController | null {
    return this.#cursor;
  }

  /** Active viewport virtualization manager, or `null` when no model is attached. */
  get viewport(): ViewportManager | null {
    return this.#viewport;
  }

  /** Stateless minimap and overview ruler computation model. */
  get minimap(): MinimapModel {
    return this.#minimap;
  }

  /** Keybinding resolution service for this editor. */
  get keybindings(): KeybindingService {
    return this.#keybindings;
  }

  /** Command bus registry for this editor. */
  get commands(): CommandRegistry {
    return this.#commands;
  }

  /** Editor action registry wired to commands, keybindings, and context keys. */
  get actions(): ActionRegistry {
    return this.#actions;
  }

  /** Reactive context-key store and `when`-clause evaluator for this editor. */
  get contextKeys(): ContextKeyService {
    return this.#contextKeys;
  }

  /** Clipboard controller handling copy, cut, and paste semantics. */
  get clipboard(): ClipboardController {
    return this.#clipboard;
  }

  /** Active IME composition controller, or `null` when detached. */
  get ime(): IMEController | null {
    return this.#ime;
  }

  /** Active incremental syntax tokenization controller, or `null` when detached. */
  get tokenization(): TokenizationController | null {
    return this.#tokenization;
  }

  /** Semantic tokens delta decoder and syntax overlay controller. */
  get semanticTokens(): SemanticTokensController {
    return this.#semanticTokens;
  }

  /** Active code folding controller, or `null` when detached. */
  get folding(): FoldingController | null {
    return this.#folding;
  }

  /** Stateless bracket matching, colorization, and guide controller. */
  get brackets(): BracketController {
    return this.#brackets;
  }

  /** Stateless auto-closing bracket/quote and paired-backspace controller. */
  get autoClosing(): AutoClosingController {
    return this.#autoClosing;
  }

  /** Stateless Enter auto-indent, electric outdent, and formatting controller. */
  get autoIndent(): AutoIndentController {
    return this.#autoIndent;
  }

  /** Active find-and-replace controller, or `null` when detached. */
  get find(): FindController | null {
    return this.#find;
  }

  /** Interactive TextMate/Monaco snippet tabstop session controller. */
  get snippets(): SnippetController {
    return this.#snippets;
  }

  /** Content widget manager anchored to document positions. */
  get contentWidgets(): ContentWidgetManager {
    return this.#contentWidgets;
  }

  /** Overlay widget manager anchored to viewport corners. */
  get overlayWidgets(): OverlayWidgetManager {
    return this.#overlayWidgets;
  }

  /** Inline inter-line view zone manager. */
  get viewZones(): ViewZoneManager {
    return this.#viewZones;
  }

  /** Active IntelliSense autocomplete suggest controller, or `null` when detached. */
  get suggest(): SuggestController | null {
    return this.#suggest;
  }

  /** Active contextual hover tooltip controller, or `null` when detached. */
  get hover(): HoverController | null {
    return this.#hover;
  }

  /** Active callable signature help controller, or `null` when detached. */
  get signatureHelp(): SignatureHelpController | null {
    return this.#signatureHelp;
  }

  /** Active quick-fix / refactoring code action controller, or `null` when detached. */
  get codeActions(): CodeActionController | null {
    return this.#codeActions;
  }

  /** Active CodeLens controller, or `null` when detached. */
  get codeLens(): CodeLensController | null {
    return this.#codeLens;
  }

  /** Active inlay hints controller, or `null` when detached. */
  get inlayHints(): InlayHintsController | null {
    return this.#inlayHints;
  }

  /** Active peek definition/references controller, or `null` when detached. */
  get peek(): PeekController | null {
    return this.#peek;
  }

  /** Active inline symbol rename controller, or `null` when detached. */
  get rename(): RenameController | null {
    return this.#rename;
  }

  /** Interactive command palette controller. */
  get commandPalette(): CommandPaletteController {
    return this.#commandPalette;
  }

  /**
   * Editor accessibility controller (ARIA projection, paged screen-reader
   * textarea, live announcements, and high-contrast sync).
   *
   * Exposed as `accessibilityController` so {@link UIWidget.accessibility}
   * remains intact for `@fourjs/ui`'s accessibility mirror and Tab traversal.
   */
  get accessibilityController(): EditorAccessibilityController {
    return this.#accessibilityController;
  }

  /** Mounted pooled virtualized DOM renderer, or `null` in headless mode. */
  get domRenderer(): EditorDOMRenderer | null {
    return this.#domRenderer;
  }

  // --- UIWidget Layout Overrides ---------------------------------------------

  /**
   * Reports the editor's intrinsic dimensions (`640x400` by default or the
   * host container's initial client dimensions) when explicit `width`/`height`
   * are not set on the widget.
   */
  override measureIntrinsic(out: Vector2): void {
    out.set(this.#defaultWidth, this.#defaultHeight);
  }

  /**
   * Synchronizes the internal {@link ViewportManager} with this widget's
   * resolved `measuredWidth` and `measuredHeight` whenever a layout pass runs.
   */
  override arrange(): void {
    this.#syncViewportSize();
  }

  /**
   * Runs layout for this editor widget, optionally setting explicit
   * `dimension` bounds first, and syncs viewport geometry.
   */
  override layout(dimension?: EditorDimension): void {
    if (this.#editorDisposed) return;
    if (dimension !== undefined) {
      this.width = Math.max(0, dimension.width);
      this.height = Math.max(0, dimension.height);
    }
    super.layout();
    this.#syncViewportSize();
  }

  // --- Identity & Model API --------------------------------------------------

  /** Returns the deterministic unique editor identifier (e.g. `"editor-1"`). */
  getId(): string {
    return this.#id;
  }

  /** Returns the complete text of the attached model, or `""` when detached. */
  getValue(options?: EditorGetValueOptions): string {
    if (this.#editorDisposed || this.#model === null) {
      return "";
    }
    let eolPref = EndOfLinePreference.TextDefined;
    if (options?.lineEnding === "\r\n") {
      eolPref = EndOfLinePreference.CRLF;
    } else if (options?.lineEnding === "\n") {
      eolPref = EndOfLinePreference.LF;
    }
    return this.#model.getValue(eolPref, options?.preserveBOM ?? false);
  }

  /** Replaces the entire text of the attached model. */
  setValue(newValue: string): void {
    if (this.#editorDisposed || this.#model === null) {
      return;
    }
    this.#model.setValue(newValue);
  }

  /** Returns the currently attached {@link ITextModel}, or `null` if detached. */
  getModel(): ITextModel | null {
    return this.#model;
  }

  /**
   * Detaches listeners and controllers from the current model, attaches
   * `model` (or enters detached mode if `null`), and emits
   * {@link onDidChangeModel}.
   */
  setModel(model: ITextModel | null): void {
    if (this.#editorDisposed || model === this.#model) {
      return;
    }
    const oldModelUrl = this.#model ? this.#model.uri : null;
    this.#detachModel();
    this.#model = model;
    this.#ownsModel = false;
    if (model !== null) {
      this.#attachModel(model);
    }
    const newModelUrl = model ? model.uri : null;
    this.#onDidChangeModel.fire({ oldModelUrl, newModelUrl });
    this.notifyContentChange();
  }

  // --- Cursor & Selection API ------------------------------------------------

  /** Returns the primary cursor {@link Position}, or `null` when detached. */
  getPosition(): Position | null {
    return this.#cursor ? this.#cursor.getPosition() : null;
  }

  /** Collapses to a single cursor at `position`. */
  setPosition(position: IPosition, source = "api"): void {
    if (this.#editorDisposed || this.#cursor === null) return;
    this.#cursor.setPosition(position, source);
  }

  /** Returns the primary {@link Selection}, or `null` when detached. */
  getSelection(): Selection | null {
    return this.#cursor ? this.#cursor.getSelection() : null;
  }

  /** Replaces all cursors with a single validated selection or range. */
  setSelection(selection: ISelection | IRange, source = "api"): void {
    if (this.#editorDisposed || this.#cursor === null) return;
    this.#cursor.setSelection(selection, source);
  }

  /** Returns all active selections, or `null` when detached. */
  getSelections(): Selection[] | null {
    return this.#cursor ? this.#cursor.getSelections() : null;
  }

  /** Replaces all active selections, normalizing and merging overlaps. */
  setSelections(selections: readonly ISelection[], source = "api"): void {
    if (this.#editorDisposed || this.#cursor === null) return;
    this.#cursor.setSelections(selections, source);
  }

  // --- Editing & Commands API ------------------------------------------------

  /**
   * Applies undoable `edits` to the attached model when not read-only and
   * updates cursor selections if `endCursorState` is supplied.
   */
  executeEdits(
    source: string | null | undefined,
    edits: readonly IIdentifiedSingleEditOperation[],
    endCursorState?: readonly Selection[] | CursorStateComputer,
  ): boolean {
    if (
      this.#editorDisposed ||
      this.#model === null ||
      this.#cursor === null ||
      this.#options.readOnly
    ) {
      return false;
    }

    const computer: CursorStateComputer | null =
      typeof endCursorState === "function"
        ? endCursorState
        : endCursorState !== undefined
          ? () => endCursorState
          : null;

    const computed = this.#model.pushEditOperations(
      this.#cursor.getSelections(),
      edits,
      computer,
      source ?? undefined,
    );
    if (computed !== null && computed.length > 0) {
      this.#cursor.setSelections(computed, source ?? "api");
    }
    return true;
  }

  /** Closes the current undo coalescing group on the attached model. */
  pushUndoStop(): boolean {
    if (this.#editorDisposed || this.#model === null) {
      return false;
    }
    this.#model.pushStackElement();
    return true;
  }

  /**
   * Triggers a built-in `"type"` text edit or executes a registered command
   * handler by `handlerId`.
   */
  trigger(
    _source: string | null | undefined,
    handlerId: string,
    payload?: unknown,
  ): void {
    if (this.#editorDisposed) return;
    if (handlerId === "type" && isTypePayload(payload)) {
      this.type(payload.text);
      return;
    }
    if (this.#commands.hasCommand(handlerId)) {
      if (payload !== undefined) {
        this.#commands.executeCommand(handlerId, payload);
      } else {
        this.#commands.executeCommand(handlerId);
      }
    }
  }

  /** Executes a registered command on this editor's {@link CommandRegistry}. */
  executeCommand(
    _source: string | null | undefined,
    commandId: string,
    ...args: unknown[]
  ): unknown {
    if (this.#editorDisposed) return undefined;
    return this.#commands.executeCommand(commandId, ...args);
  }

  /** Registers an editor action, its command, and optional keybindings. */
  addAction(descriptor: IActionDescriptor): EditorDisposable {
    if (this.#editorDisposed) return NOOP_DISPOSABLE;
    return this.#actions.addAction(descriptor);
  }

  /**
   * Registers an anonymous command handler optionally bound to `keybinding`
   * guarded by `context`, returning its generated command identifier.
   */
  addCommand(
    keybinding: number,
    handler: CommandHandler,
    context?: string,
  ): string | null {
    if (this.#editorDisposed) return null;
    const id = `${this.#id}.cmd.${this.#nextCommandId++}`;
    this.#editorDisposables.push(this.#commands.registerCommand(id, handler));
    if (keybinding !== 0) {
      this.#editorDisposables.push(
        this.#keybindings.addKeybindingRule({
          keybinding,
          command: id,
          when: context,
        }),
      );
    }
    return id;
  }

  /** Creates a typed {@link IContextKey} on this editor's context key service. */
  createContextKey<T extends ContextKeyValue>(
    key: string,
    defaultValue: T,
  ): IContextKey<T> {
    return this.#contextKeys.createKey(key, defaultValue);
  }

  /** Looks up a registered editor action by `id`, or returns `null`. */
  getAction(id: string): IEditorAction | null {
    return this.#actions.getAction(id);
  }

  /** Returns all registered actions whose preconditions currently evaluate to `true`. */
  getSupportedActions(): IEditorAction[] {
    return this.#actions.getSupportedActions();
  }

  // --- Configuration API -----------------------------------------------------

  /**
   * Merges `newOptions` into this editor's configuration, propagates changes
   * to all subsystems, and emits {@link onDidChangeConfiguration}.
   */
  updateOptions(newOptions: IEditorOptions): void {
    if (this.#editorDisposed) return;
    const prev = this.#options;
    this.#rawOptions = mergeEditorOptions(this.#rawOptions, newOptions);
    const next = resolveEditorOptions(this.#rawOptions);
    const changedKeys = diffComputedOptions(prev, next);
    this.#options = next;

    if (changedKeys.length === 0) {
      return;
    }

    this.#cursor?.updateOptions({
      wordSeparators: next.wordSeparators,
      tabSize: next.tabSize,
      insertSpaces: next.insertSpaces,
      readOnly: next.readOnly,
    });
    this.#viewport?.updateOptions(next);
    if (this.#viewport !== null) {
      this.#viewport.setViewZoneHeightProvider(
        this.#viewZones.getHeightProvider(next.fontInfo.lineHeight),
      );
    }
    this.#ime?.setReadOnly(next.readOnly);
    this.#find?.setReadOnly(next.readOnly);
    this.#find?.setWordSeparators(next.wordSeparators);
    this.#find?.updateState({ loop: next.find.loop });
    this.#accessibilityController.updateOptions({
      accessibilitySupport: next.accessibilitySupport,
      ariaLabel: next.ariaLabel,
      readOnly: next.readOnly,
    });
    this.accessibility = this.#accessibilityController.toWidgetAccessibility();
    this.#contextKeys.setContext("editorReadonly", next.readOnly);
    if (this.#domRenderer !== null) {
      this.#domRenderer
        .getInputElement()
        .setAttribute("aria-label", next.ariaLabel);
    }

    this.#onDidChangeConfiguration.fire({ changedKeys });
    this.notifyContentChange();
  }

  /** Returns the current fully resolved {@link ComputedEditorOptions}. */
  getOptions(): ComputedEditorOptions {
    return this.#options;
  }

  /** Returns a single resolved option value by key `id`. */
  getOption<K extends keyof ComputedEditorOptions>(
    id: K,
  ): ComputedEditorOptions[K] {
    return this.#options[id];
  }

  /** Returns a shallow copy of the raw partial {@link IEditorOptions}. */
  getRawOptions(): IEditorOptions {
    return { ...this.#rawOptions };
  }

  /** Returns the latest computed {@link EditorLayoutInfo}. */
  getLayoutInfo(): EditorLayoutInfo {
    if (this.#viewport !== null) {
      return this.#viewport.getLayoutInfo();
    }
    return createDetachedLayoutInfo(
      this.#viewportWidth,
      this.#viewportHeight,
      this.#options,
    );
  }

  // --- Focus API -------------------------------------------------------------

  /** Focuses this editor widget and any mounted DOM `<textarea>` host. */
  override focus(): void {
    if (this.#editorDisposed) return;
    super.focus();
    this.#domRenderer?.getInputElement().focus?.();
  }

  /** Blurs this editor widget and any mounted DOM `<textarea>` host. */
  override blur(): void {
    if (this.#editorDisposed) return;
    super.blur();
    this.#domRenderer?.getInputElement().blur?.();
  }

  /** Returns `true` while this editor's text surface holds focus. */
  hasTextFocus(): boolean {
    return !this.#editorDisposed && this.#textFocused;
  }

  /** Returns `true` while this editor or any attached widget holds focus. */
  hasWidgetFocus(): boolean {
    return !this.#editorDisposed && this.#widgetFocused;
  }

  // --- Decorations API -------------------------------------------------------

  /** Atomically replaces `oldDecorations` with `newDecorations` scoped to this editor. */
  deltaDecorations(
    oldDecorations: readonly string[],
    newDecorations: readonly IModelDeltaDecoration[],
  ): string[] {
    if (this.#editorDisposed || this.#model === null) {
      return [];
    }
    return this.#model.deltaDecorations(
      oldDecorations,
      newDecorations,
      this.#ownerId,
    );
  }

  /** Creates a scoped {@link IEditorDecorationsCollection} on the current model. */
  createDecorationsCollection(
    decorations?: readonly IModelDeltaDecoration[],
  ): IEditorDecorationsCollection {
    if (this.#editorDisposed || this.#model === null) {
      return createEmptyDecorationsCollection();
    }
    return this.#model.createDecorationsCollection(decorations, this.#ownerId);
  }

  // --- Viewport, Scroll & Reveal API -----------------------------------------

  /** Returns the visible model ranges currently intersecting the viewport. */
  getVisibleRanges(): Range[] {
    return this.#viewport ? this.#viewport.getVisibleRanges() : [];
  }

  /** Minimally scrolls vertically so `lineNumber` is visible. */
  revealLine(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#folding?.unfoldIfHidden(lineNumber);
    this.#viewport.revealLine(lineNumber, scrollType);
  }

  /** Scrolls vertically so `lineNumber` is centered in the viewport. */
  revealLineInCenter(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#folding?.unfoldIfHidden(lineNumber);
    this.#viewport.revealLineInCenter(lineNumber, scrollType);
  }

  /** Centers `lineNumber` vertically only when it is outside the viewport. */
  revealLineInCenterIfOutsideViewport(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#folding?.unfoldIfHidden(lineNumber);
    this.#viewport.revealLineInCenterIfOutsideViewport(lineNumber, scrollType);
  }

  /** Minimally scrolls vertically and horizontally so `position` is visible. */
  revealPosition(
    position: IPosition,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#folding?.unfoldIfHidden(position.lineNumber);
    this.#viewport.revealPosition(position, scrollType);
  }

  /** Centers `position` vertically and ensures its column is visible horizontally. */
  revealPositionInCenter(
    position: IPosition,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#folding?.unfoldIfHidden(position.lineNumber);
    this.#viewport.revealPositionInCenter(position, scrollType);
  }

  /** Minimally scrolls vertically and horizontally so `range` is visible. */
  revealRange(
    range: IRange,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#folding?.unfoldIfHidden(range.startLineNumber);
    this.#viewport.revealRange(range, scrollType);
  }

  /** Centers `range` vertically and ensures its columns are visible horizontally. */
  revealRangeInCenter(
    range: IRange,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#folding?.unfoldIfHidden(range.startLineNumber);
    this.#viewport.revealRangeInCenter(range, scrollType);
  }

  /** Returns the current vertical scroll offset in logical pixels. */
  getScrollTop(): number {
    return this.#viewport ? this.#viewport.getScrollTop() : 0;
  }

  /** Sets the vertical scroll offset in logical pixels. */
  setScrollTop(
    newScrollTop: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#viewport.setScrollTop(newScrollTop, scrollType);
  }

  /** Returns the current horizontal scroll offset in logical pixels. */
  getScrollLeft(): number {
    return this.#viewport ? this.#viewport.getScrollLeft() : 0;
  }

  /** Sets the horizontal scroll offset in logical pixels. */
  setScrollLeft(
    newScrollLeft: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#viewport.setScrollLeft(newScrollLeft, scrollType);
  }

  /** Returns the total vertical scrollable height in logical pixels. */
  getScrollHeight(): number {
    return this.#viewport ? this.#viewport.getScrollHeight() : 0;
  }

  /** Returns the total horizontal scrollable width in logical pixels. */
  getScrollWidth(): number {
    return this.#viewport ? this.#viewport.getScrollWidth() : 0;
  }

  /** Atomically updates vertical and/or horizontal scroll offsets. */
  setScrollPosition(
    position: ScrollPositionInput,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#viewport.setScrollPosition(position, scrollType);
  }

  // --- View State API --------------------------------------------------------

  /**
   * Captures current cursor selections, scroll offsets, and collapsed folding
   * region start lines, or returns `null` when detached or disposed.
   */
  saveViewState(): ICodeEditorViewState | null {
    if (
      this.#editorDisposed ||
      this.#model === null ||
      this.#cursor === null ||
      this.#viewport === null
    ) {
      return null;
    }

    const collapsedFoldLines = this.#folding
      ? this.#folding
          .getRegions()
          .filter((region) => region.isCollapsed)
          .map((region) => region.startLineNumber)
      : [];

    return {
      cursorState: this.#cursor.getSelections(),
      scrollTop: this.#viewport.getScrollTop(),
      scrollLeft: this.#viewport.getScrollLeft(),
      collapsedFoldLines,
    };
  }

  /**
   * Restores a previously saved {@link ICodeEditorViewState} onto the attached
   * model, folding controller, cursor controller, and viewport.
   */
  restoreViewState(state: ICodeEditorViewState | null): void {
    if (
      this.#editorDisposed ||
      state === null ||
      this.#model === null ||
      this.#cursor === null ||
      this.#viewport === null
    ) {
      return;
    }

    if (this.#folding !== null) {
      this.#folding.unfoldAll();
      for (let i = 0; i < state.collapsedFoldLines.length; i++) {
        this.#folding.fold(state.collapsedFoldLines[i]);
      }
    }

    if (state.cursorState.length > 0) {
      this.#cursor.setSelections(state.cursorState, "restoreViewState");
    }

    this.#viewport.setScrollPosition({
      scrollTop: state.scrollTop,
      scrollLeft: state.scrollLeft,
    });
  }

  // --- Content Widgets, Overlay Widgets & View Zones -------------------------

  /** Registers an anchored {@link IContentWidget}. */
  addContentWidget(widget: IContentWidget): void {
    if (this.#editorDisposed) return;
    this.#contentWidgets.addContentWidget(widget);
    this.notifyContentChange();
  }

  /** Requests a layout refresh for a registered {@link IContentWidget}. */
  layoutContentWidget(widget: IContentWidget): void {
    if (this.#editorDisposed) return;
    this.#contentWidgets.layoutContentWidget(widget);
    this.notifyContentChange();
  }

  /** Removes a registered {@link IContentWidget}. */
  removeContentWidget(widget: IContentWidget): void {
    if (this.#editorDisposed) return;
    this.#contentWidgets.removeContentWidget(widget);
    this.notifyContentChange();
  }

  /** Registers a viewport-relative {@link IOverlayWidget}. */
  addOverlayWidget(widget: IOverlayWidget): void {
    if (this.#editorDisposed) return;
    this.#overlayWidgets.addOverlayWidget(widget);
    this.notifyContentChange();
  }

  /** Requests a layout refresh for a registered {@link IOverlayWidget}. */
  layoutOverlayWidget(widget: IOverlayWidget): void {
    if (this.#editorDisposed) return;
    this.#overlayWidgets.layoutOverlayWidget(widget);
    this.notifyContentChange();
  }

  /** Removes a registered {@link IOverlayWidget}. */
  removeOverlayWidget(widget: IOverlayWidget): void {
    if (this.#editorDisposed) return;
    this.#overlayWidgets.removeOverlayWidget(widget);
    this.notifyContentChange();
  }

  /** Executes a batched inline view zone mutation transaction. */
  changeViewZones(callback: (accessor: IViewZoneChangeAccessor) => void): void {
    if (this.#editorDisposed) return;
    this.#viewZones.changeViewZones(callback);
  }

  // --- Keyboard, Typing & Pointer Input --------------------------------------

  /**
   * Routes a keyboard event through {@link onKeyDown}, {@link KeybindingService},
   * and printable character typing. Returns `true` if handled.
   */
  handleKeyDown(event: KeyEventLike): boolean {
    if (this.#editorDisposed) return false;
    this.#onKeyDown.fire(event);

    const resolution = this.#keybindings.resolveKeyEvent(
      event,
      this.#contextKeys,
    );
    if (resolution.status === "matched" && resolution.commandId !== undefined) {
      if (this.#commands.hasCommand(resolution.commandId)) {
        this.#commands.executeCommand(
          resolution.commandId,
          ...(resolution.args ?? []),
        );
      }
      return true;
    }

    if (
      resolution.status === "chord-pending" ||
      resolution.status === "chord-cancelled"
    ) {
      return true;
    }

    if (isPrintableKeyEvent(event)) {
      this.type(event.key);
      return true;
    }

    return false;
  }

  /** Emits {@link onKeyUp} for a released key event. */
  handleKeyUp(event: KeyEventLike): void {
    if (this.#editorDisposed) return;
    this.#onKeyUp.fire(event);
  }

  /**
   * Inserts typed `text`, honoring read-only mode, auto-closing pairs /
   * auto-surround / overtype skip, and electric outdent on closing delimiters.
   */
  type(text: string): void {
    if (
      this.#editorDisposed ||
      this.#model === null ||
      this.#cursor === null ||
      this.#options.readOnly ||
      text.length === 0
    ) {
      return;
    }

    const model = this.#model;
    const cursor = this.#cursor;

    if (text.length === 1) {
      const langConfig = this.#languages.getLanguageConfiguration(
        model.getLanguageId(),
      );
      const scopeChecker = this.#createTokenScopeChecker();
      const autoClosePlan = this.#autoClosing.handleType(
        model,
        cursor.getSelections(),
        text,
        langConfig,
        this.#options,
        scopeChecker,
      );

      if (autoClosePlan.handled) {
        if (autoClosePlan.edits.length > 0) {
          model.pushEditOperations(
            cursor.getSelections(),
            autoClosePlan.edits,
            () => autoClosePlan.nextSelections,
            "type",
          );
        }
        cursor.setSelections(autoClosePlan.nextSelections, "type");
        return;
      }

      cursor.type(text, "keyboard");

      const currentSelections = cursor.getSelections();
      if (currentSelections.length === 1 && currentSelections[0].isEmpty()) {
        const curPos = currentSelections[0].getPosition();
        const outdentEdit = this.#autoIndent.computeElectricOutdent(
          model,
          curPos,
          text,
          langConfig,
          this.#options,
        );
        if (outdentEdit !== null) {
          const oldLen =
            outdentEdit.range.endColumn - outdentEdit.range.startColumn;
          const newLen = outdentEdit.text ? outdentEdit.text.length : 0;
          const newCol = Math.max(1, curPos.column - (oldLen - newLen));
          const nextSel = new Selection(
            curPos.lineNumber,
            newCol,
            curPos.lineNumber,
            newCol,
          );
          model.pushEditOperations(
            currentSelections,
            [outdentEdit],
            () => [nextSel],
            "electricOutdent",
          );
          cursor.setSelections([nextSel], "electricOutdent");
        }
      }
      return;
    }

    cursor.type(text, "keyboard");
  }

  /**
   * Handles pointer-down at editor-relative `(x, y)` coordinates: focuses the
   * editor, hit-tests the document position, and performs single-click,
   * Shift+click selection extension, Alt/Ctrl+click multi-cursor insertion,
   * double-click word selection, or triple-click line selection.
   */
  handleMouseDown(
    x: number,
    y: number,
    opts: EditorMouseEventOptions = {},
  ): IEditorMouseEvent {
    const mouseEvent = this.#buildMouseEvent(x, y, opts);
    if (this.#editorDisposed) {
      return mouseEvent;
    }

    this.focus();

    const pos = mouseEvent.position;
    if (pos !== null && this.#cursor !== null && mouseEvent.button === 0) {
      const isMultiCursorModifier =
        this.#options.multiCursorModifier === "alt"
          ? mouseEvent.altKey
          : mouseEvent.ctrlKey || mouseEvent.metaKey;

      if (mouseEvent.detail >= 3) {
        this.#cursor.setPosition(pos, "mouse");
        this.#cursor.expandLineSelection();
      } else if (mouseEvent.detail === 2) {
        this.#cursor.setPosition(pos, "mouse");
        this.#cursor.selectWordAtCursor();
      } else if (mouseEvent.shiftKey) {
        const anchor = this.#cursor.getSelection().getSelectionStart();
        this.#cursor.setSelection(
          Selection.fromPositions(anchor, pos),
          "mouse",
        );
      } else if (
        isMultiCursorModifier ||
        mouseEvent.altKey ||
        mouseEvent.ctrlKey
      ) {
        const existing = this.#cursor.getSelections();
        this.#cursor.setSelections(
          [...existing, Selection.fromPositions(pos, pos)],
          "mouse",
        );
      } else {
        this.#cursor.setPosition(pos, "mouse");
      }

      this.#mouseDragging = true;
      this.#mouseDragAnchor = this.#cursor.getSelection().getSelectionStart();
    }

    this.#onMouseDown.fire(mouseEvent);
    return mouseEvent;
  }

  /**
   * Handles pointer-move at editor-relative `(x, y)`, extending the active
   * selection while dragging and emitting {@link onMouseMove}.
   */
  handleMouseMove(
    x: number,
    y: number,
    opts: EditorMouseEventOptions = {},
  ): IEditorMouseEvent {
    const mouseEvent = this.#buildMouseEvent(x, y, opts);
    if (this.#editorDisposed) {
      return mouseEvent;
    }

    if (
      this.#mouseDragging &&
      mouseEvent.position !== null &&
      this.#cursor !== null &&
      this.#mouseDragAnchor !== null
    ) {
      this.#cursor.setSelection(
        Selection.fromPositions(this.#mouseDragAnchor, mouseEvent.position),
        "mouse",
      );
    }

    this.#onMouseMove.fire(mouseEvent);
    return mouseEvent;
  }

  /**
   * Handles pointer-up at editor-relative `(x, y)`, ending any active drag
   * selection and emitting {@link onMouseUp}.
   */
  handleMouseUp(
    x: number,
    y: number,
    opts: EditorMouseEventOptions = {},
  ): IEditorMouseEvent {
    const mouseEvent = this.#buildMouseEvent(x, y, opts);
    if (this.#editorDisposed) {
      return mouseEvent;
    }
    this.#mouseDragging = false;
    this.#mouseDragAnchor = null;
    this.#onMouseUp.fire(mouseEvent);
    return mouseEvent;
  }

  /** Scrolls the viewport by `(deltaX, deltaY)` logical pixels. */
  handleWheel(deltaX: number, deltaY: number): void {
    if (this.#editorDisposed || this.#viewport === null) return;
    this.#viewport.scrollBy(deltaX, deltaY);
  }

  // --- Rendering Snapshot ----------------------------------------------------

  /**
   * Builds a virtualized {@link EditorViewSnapshot} combining the active model,
   * viewport, options, selections, decorations, syntax + semantic +
   * bracket-colorized tokens, folding states, and minimap; pushes the snapshot
   * to any mounted {@link EditorDOMRenderer}; and notifies attached
   * {@link WidgetSkin}s via `notifyContentChange()`.
   */
  renderSnapshot(): EditorViewSnapshot | null {
    if (
      this.#editorDisposed ||
      this.#model === null ||
      this.#viewport === null ||
      this.#cursor === null
    ) {
      return null;
    }

    const model = this.#model;
    const viewport = this.#viewport;
    const options = this.#options;
    const theme = this.#themes.getTheme();

    const slice = viewport.getVisibleSlice(0);
    const langConfig = this.#languages.getLanguageConfiguration(
      model.getLanguageId(),
    );
    const scopeChecker = this.#createTokenScopeChecker();

    const bracketColorsByLine =
      options.bracketPairColorization.enabled &&
      slice.firstModelLine > 0 &&
      slice.lastModelLine >= slice.firstModelLine
        ? this.#brackets.computeLineBracketColorizations(
            model,
            slice.firstModelLine,
            slice.lastModelLine,
            langConfig,
            {
              independentColorPoolPerBracketType:
                options.bracketPairColorization
                  .independentColorPoolPerBracketType,
              scopeChecker,
            },
          )
        : null;

    const getLineTokens = (lineNumber: number): readonly RenderTokenSpan[] => {
      const lineLength = model.getLineLength(lineNumber);
      if (lineLength === 0) {
        return [];
      }

      const syntaxTokens = this.#tokenization?.getLineTokens(lineNumber) ?? [];
      const effectiveTokens = options.semanticHighlighting
        ? this.#semanticTokens.mergeWithSyntaxTokens(
            lineNumber,
            lineLength,
            syntaxTokens,
          )
        : syntaxTokens;

      const spans: RenderTokenSpan[] = [];
      for (let i = 0; i < effectiveTokens.length; i++) {
        const tok = effectiveTokens[i];
        const startColumn = tok.offset + 1;
        const endColumn =
          (i + 1 < effectiveTokens.length
            ? effectiveTokens[i + 1].offset
            : lineLength) + 1;
        if (startColumn >= endColumn) continue;

        const style = this.#themes.resolveTokenStyle(tok.type);
        spans.push({
          startColumn,
          endColumn,
          ...(style.foreground !== null
            ? { foreground: style.foreground }
            : {}),
          ...(style.background !== null
            ? { background: style.background }
            : {}),
          ...(style.fontStyle !== null ? { fontStyle: style.fontStyle } : {}),
          ...(tok.type.length > 0 ? { className: tok.type } : {}),
        });
      }

      const bracketTokens = bracketColorsByLine?.get(lineNumber);
      if (bracketTokens !== undefined) {
        const unexpectedColor =
          this.#themes.getColor("editorError.foreground") ?? "#f14c4c";
        for (let i = 0; i < bracketTokens.length; i++) {
          const bt = bracketTokens[i];
          const color = bt.isUnexpected
            ? unexpectedColor
            : this.#themes.getBracketColor(bt.colorIndex);
          spans.push({
            startColumn: bt.startColumn,
            endColumn: bt.endColumn,
            foreground: color,
            className: bt.isUnexpected
              ? "bracket-highlighting-unexpected"
              : `bracket-highlighting-${bt.colorIndex}`,
          });
        }
      }

      return spans;
    };

    const getFoldState = this.#folding
      ? (lineNumber: number): FoldGutterState =>
          this.#folding!.getFoldState(lineNumber)
      : undefined;

    const snapshot = buildEditorViewSnapshot({
      model,
      viewport,
      options,
      selections: this.#cursor.getSelections(),
      getLineTokens,
      getFoldState,
      minimapModel: this.#minimap,
      darkTheme: theme.isDark,
    });

    if (this.#domRenderer !== null) {
      this.#domRenderer.render(snapshot);
    }
    this.notifyContentChange();
    return snapshot;
  }

  // --- Lifecycle & Disposal --------------------------------------------------

  /** Returns `true` if {@link dispose} has run on this editor. */
  isDisposed(): boolean {
    return this.#editorDisposed;
  }

  /**
   * Releases all subsystems, subscriptions, mounted DOM layers, and any
   * implicitly owned model (leaving externally shared models intact).
   * Idempotent.
   */
  override dispose(): void {
    if (this.#editorDisposed) {
      return;
    }

    this.#onDidDispose.fire();
    this.#editorDisposed = true;
    this.#textFocused = false;
    this.#widgetFocused = false;
    this.#mouseDragging = false;
    this.#mouseDragAnchor = null;

    const ownedModel = this.#ownsModel ? this.#model : null;
    this.#detachModel();
    this.#model = null;
    this.#ownsModel = false;

    if (ownedModel !== null && !ownedModel.isDisposed()) {
      ownedModel.dispose();
    }

    for (let i = 0; i < this.#editorDisposables.length; i++) {
      this.#editorDisposables[i].dispose();
    }
    this.#editorDisposables.length = 0;

    this.#domRenderer?.dispose();
    this.#accessibilityController.dispose();
    this.#commandPalette.dispose();
    this.#actions.dispose();
    this.#keybindings.dispose();
    this.#commands.dispose();
    this.#contextKeys.dispose();
    this.#snippets.dispose();
    this.#contentWidgets.dispose();
    this.#overlayWidgets.dispose();
    this.#viewZones.dispose();

    this.#onDidChangeModelContent.dispose();
    this.#onDidChangeModel.dispose();
    this.#onDidChangeModelLanguage.dispose();
    this.#onDidChangeModelOptions.dispose();
    this.#onDidChangeModelDecorations.dispose();
    this.#onDidChangeCursorPosition.dispose();
    this.#onDidChangeCursorSelection.dispose();
    this.#onDidScrollChange.dispose();
    this.#onDidLayoutChange.dispose();
    this.#onDidFocusEditorText.dispose();
    this.#onDidBlurEditorText.dispose();
    this.#onDidFocusEditorWidget.dispose();
    this.#onDidBlurEditorWidget.dispose();
    this.#onDidChangeConfiguration.dispose();
    this.#onKeyDown.dispose();
    this.#onKeyUp.dispose();
    this.#onMouseDown.dispose();
    this.#onMouseMove.dispose();
    this.#onMouseUp.dispose();
    this.#onDidDispose.dispose();

    super.dispose();
  }

  // --- Internal Wiring & Helpers ---------------------------------------------

  #initContextKeys(): void {
    this.#contextKeys.setContext("editorTextFocus", false);
    this.#contextKeys.setContext("editorFocus", false);
    this.#contextKeys.setContext("editorReadonly", this.#options.readOnly);
    this.#contextKeys.setContext("editorHasSelection", false);
    this.#contextKeys.setContext("editorHasMultipleSelections", false);
    this.#contextKeys.setContext("editorLangId", "");
    this.#contextKeys.setContext("inSnippetMode", false);
    this.#contextKeys.setContext("findWidgetVisible", false);
    this.#contextKeys.setContext("suggestWidgetVisible", false);
    this.#contextKeys.setContext("parameterHintsVisible", false);
    this.#contextKeys.setContext("renameInputVisible", false);
    this.#contextKeys.setContext("inReferenceSearchEditor", false);
  }

  #wireEditorSubscriptions(): void {
    this.#editorDisposables.push(
      this.#viewZones.onDidChangeViewZones(() => {
        if (this.#viewport !== null) {
          this.#viewport.setViewZoneHeightProvider(
            this.#viewZones.getHeightProvider(
              this.#options.fontInfo.lineHeight,
            ),
          );
        }
        this.notifyContentChange();
      }),
      this.#themes.onDidChangeTheme(() => {
        if (this.#domRenderer !== null) {
          this.#domRenderer.applyThemeVariables(this.#themes.toCssVariables());
        }
        this.notifyContentChange();
      }),
    );

    this.addSubscription(
      this.on("focus", () => {
        if (this.#editorDisposed) return;
        this.#textFocused = true;
        this.#widgetFocused = true;
        this.#contextKeys.setContext("editorTextFocus", true);
        this.#contextKeys.setContext("editorFocus", true);
        this.#onDidFocusEditorText.fire();
        this.#onDidFocusEditorWidget.fire();
      }),
    );

    this.addSubscription(
      this.on("blur", () => {
        if (this.#editorDisposed) return;
        this.#textFocused = false;
        this.#widgetFocused = false;
        this.#contextKeys.setContext("editorTextFocus", false);
        this.#contextKeys.setContext("editorFocus", false);
        this.#onDidBlurEditorText.fire();
        this.#onDidBlurEditorWidget.fire();
      }),
    );

    this.addSubscription(
      this.on("keydown", (event) => {
        if (
          event.target !== this ||
          this.disabled ||
          !this.enabled ||
          this.#editorDisposed
        ) {
          return;
        }
        const handled = this.handleKeyDown(event);
        if (handled) {
          event.preventDefault();
        }
      }),
    );

    this.addSubscription(
      this.on("keyup", (event) => {
        if (
          event.target !== this ||
          this.disabled ||
          !this.enabled ||
          this.#editorDisposed
        ) {
          return;
        }
        this.handleKeyUp(event);
      }),
    );
  }

  #attachModel(model: ITextModel): void {
    const opts = this.#options;
    const langId = model.getLanguageId();
    this.#languages.triggerLanguageActivation(langId);

    const cursor = new CursorController(model, {
      wordSeparators: opts.wordSeparators,
      tabSize: opts.tabSize,
      insertSpaces: opts.insertSpaces,
      readOnly: opts.readOnly,
    });
    const viewport = new ViewportManager(
      model,
      opts,
      this.#viewportWidth,
      this.#viewportHeight,
    );
    viewport.setViewZoneHeightProvider(
      this.#viewZones.getHeightProvider(opts.fontInfo.lineHeight),
    );
    const ime = new IMEController(model, opts.readOnly);
    const tokenization = new TokenizationController(
      model,
      this.#languages.getTokensProvider(langId),
    );
    const foldingProvider =
      this.#languages.getFoldingRangeProviders(langId)[0] ?? null;
    const folding = new FoldingController(model, { provider: foldingProvider });
    const find = new FindController(model, {
      wordSeparators: opts.wordSeparators,
      loop: opts.find.loop,
      readOnly: opts.readOnly,
      ownerId: this.#ownerId,
    });
    const suggest = new SuggestController(
      model,
      this.#languages,
      this.#snippets,
    );
    const hover = new HoverController(model, this.#languages, this.#markers);
    const signatureHelp = new SignatureHelpController(model, this.#languages);
    const codeActions = new CodeActionController(
      model,
      this.#languages,
      this.#markers,
      this.#models,
      this.#commands,
    );
    const codeLens = new CodeLensController(
      model,
      this.#languages,
      this.#viewZones,
      this.#commands,
    );
    const inlayHints = new InlayHintsController(model, this.#languages);
    const peek = new PeekController(
      model,
      this.#languages,
      this.#viewZones,
      this.#models,
    );
    const rename = new RenameController(model, this.#languages, this.#models);

    this.#cursor = cursor;
    this.#viewport = viewport;
    this.#ime = ime;
    this.#tokenization = tokenization;
    this.#folding = folding;
    this.#find = find;
    this.#suggest = suggest;
    this.#hover = hover;
    this.#signatureHelp = signatureHelp;
    this.#codeActions = codeActions;
    this.#codeLens = codeLens;
    this.#inlayHints = inlayHints;
    this.#peek = peek;
    this.#rename = rename;

    viewport.setHiddenAreas(folding.getHiddenRanges());
    viewport.setStickyScopes(folding.getStickyScopes());

    this.#contextKeys.setContext("editorLangId", langId);
    this.#contextKeys.setContext("editorHasSelection", false);
    this.#contextKeys.setContext("editorHasMultipleSelections", false);

    this.#modelDisposables.push(
      cursor.onDidChangeCursorPosition((event) => {
        this.#onDidChangeCursorPosition.fire(event);
        this.notifyContentChange();
      }),
      cursor.onDidChangeCursorSelection((event) => {
        this.#contextKeys.setContext(
          "editorHasSelection",
          !event.selection.isEmpty() ||
            event.secondarySelections.some((s) => !s.isEmpty()),
        );
        this.#contextKeys.setContext(
          "editorHasMultipleSelections",
          event.secondarySelections.length > 0,
        );
        this.#onDidChangeCursorSelection.fire(event);
        this.notifyContentChange();
      }),
      viewport.onDidScrollChange((event) => {
        this.#onDidScrollChange.fire(event);
        this.notifyContentChange();
      }),
      viewport.onDidLayoutChange((info) => {
        this.#onDidLayoutChange.fire(info);
      }),
      folding.onDidChangeFolding(() => {
        viewport.setHiddenAreas(folding.getHiddenRanges());
        viewport.setStickyScopes(folding.getStickyScopes());
        this.notifyContentChange();
      }),
      find.onDidChangeFindState((state) => {
        this.#contextKeys.setContext("findWidgetVisible", state.isRevealed);
        this.notifyContentChange();
      }),
      suggest.onDidChangeState((state) => {
        this.#contextKeys.setContext("suggestWidgetVisible", state.visible);
        this.notifyContentChange();
      }),
      signatureHelp.onDidChangeState((state) => {
        this.#contextKeys.setContext("parameterHintsVisible", state.visible);
      }),
      peek.onDidChangeState((state) => {
        this.#contextKeys.setContext("inReferenceSearchEditor", state.visible);
      }),
      rename.onDidChangeState((state) => {
        this.#contextKeys.setContext("renameInputVisible", state.visible);
      }),
      model.onDidChangeContent((event) => {
        this.#onDidChangeModelContent.fire(event);
        this.notifyContentChange();
      }),
      model.onDidChangeLanguage((event) => {
        this.#languages.triggerLanguageActivation(event.newLanguage);
        tokenization.setTokensProvider(
          this.#languages.getTokensProvider(event.newLanguage),
        );
        folding.setProvider(
          this.#languages.getFoldingRangeProviders(event.newLanguage)[0] ??
            null,
        );
        this.#semanticTokens.clear();
        this.#contextKeys.setContext("editorLangId", event.newLanguage);
        this.#onDidChangeModelLanguage.fire(event);
        this.notifyContentChange();
      }),
      model.onDidChangeOptions((event) => {
        this.#onDidChangeModelOptions.fire(event);
        this.notifyContentChange();
      }),
      model.onDidChangeDecorations((event) => {
        this.#onDidChangeModelDecorations.fire(event);
        this.notifyContentChange();
      }),
      model.onWillDispose(() => {
        if (this.#model === model && !this.#editorDisposed) {
          this.setModel(null);
        }
      }),
    );
  }

  #detachModel(): void {
    for (let i = 0; i < this.#modelDisposables.length; i++) {
      this.#modelDisposables[i].dispose();
    }
    this.#modelDisposables.length = 0;

    this.#snippets.cancel();
    this.#semanticTokens.clear();

    this.#cursor?.dispose();
    this.#viewport?.dispose();
    this.#ime?.dispose();
    this.#tokenization?.dispose();
    this.#folding?.dispose();
    this.#find?.dispose();
    this.#suggest?.dispose();
    this.#hover?.dispose();
    this.#signatureHelp?.dispose();
    this.#codeActions?.dispose();
    this.#codeLens?.dispose();
    this.#inlayHints?.dispose();
    this.#peek?.dispose();
    this.#rename?.dispose();

    this.#cursor = null;
    this.#viewport = null;
    this.#ime = null;
    this.#tokenization = null;
    this.#folding = null;
    this.#find = null;
    this.#suggest = null;
    this.#hover = null;
    this.#signatureHelp = null;
    this.#codeActions = null;
    this.#codeLens = null;
    this.#inlayHints = null;
    this.#peek = null;
    this.#rename = null;

    this.#contextKeys.setContext("editorLangId", "");
    this.#contextKeys.setContext("editorHasSelection", false);
    this.#contextKeys.setContext("editorHasMultipleSelections", false);
    this.#contextKeys.setContext("inSnippetMode", false);
    this.#contextKeys.setContext("findWidgetVisible", false);
    this.#contextKeys.setContext("suggestWidgetVisible", false);
    this.#contextKeys.setContext("parameterHintsVisible", false);
    this.#contextKeys.setContext("renameInputVisible", false);
    this.#contextKeys.setContext("inReferenceSearchEditor", false);
  }

  #syncViewportSize(): void {
    const width = this.measuredWidth;
    const height = this.measuredHeight;
    if (width <= 0 && height <= 0) {
      return;
    }
    this.#viewportWidth = width;
    this.#viewportHeight = height;
    this.#viewport?.layout(width, height);
  }

  #buildMouseEvent(
    x: number,
    y: number,
    opts: EditorMouseEventOptions,
  ): IEditorMouseEvent {
    return {
      x,
      y,
      position: this.#viewport
        ? this.#viewport.getPositionAtCoordinates(x, y)
        : null,
      button: opts.button ?? 0,
      altKey: opts.altKey ?? false,
      ctrlKey: opts.ctrlKey ?? false,
      shiftKey: opts.shiftKey ?? false,
      metaKey: opts.metaKey ?? false,
      detail: opts.detail ?? 1,
    };
  }

  #createTokenScopeChecker(): BracketTokenScopeChecker | undefined {
    const tokenization = this.#tokenization;
    if (tokenization === null) {
      return undefined;
    }
    return (lineNumber: number, column: number): string | null => {
      const tokens = tokenization.getLineTokens(lineNumber);
      if (tokens.length === 0) return null;
      const offset = column - 1;
      let tokenType = "";
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].offset <= offset) {
          tokenType = tokens[i].type;
        } else {
          break;
        }
      }
      if (tokenType.includes("comment")) return "comment";
      if (tokenType.includes("string")) return "string";
      return null;
    };
  }

  #getPageLineCount(): number {
    const info = this.getLayoutInfo();
    const lineHeight = this.#options.fontInfo.lineHeight;
    return Math.max(1, Math.floor(info.height / lineHeight));
  }

  #getFindSeedString(): string | undefined {
    if (this.#model === null || this.#cursor === null) {
      return undefined;
    }
    const mode = this.#options.find.seedSearchStringFromSelection;
    if (mode === "never") {
      return undefined;
    }
    const sel = this.#cursor.getSelection();
    if (!sel.isEmpty() && sel.startLineNumber === sel.endLineNumber) {
      return this.#model.getValueInRange(sel);
    }
    if (mode === "always") {
      const word = this.#model.getWordAtPosition(sel.getPosition());
      return word ? word.word : undefined;
    }
    return undefined;
  }

  async #acceptSelectedSuggestion(): Promise<void> {
    if (this.#suggest === null || this.#cursor === null) return;
    const result = await this.#suggest.acceptSelected(
      this.#cursor.getSelection(),
    );
    if (!this.#editorDisposed && result.inserted && this.#cursor !== null) {
      if (result.selections.length > 0) {
        this.#cursor.setSelections(result.selections, "suggest");
      }
      this.#contextKeys.setContext("inSnippetMode", this.#snippets.isActive());
    }
  }

  #registerDefaultActions(): void {
    const add = (descriptor: IActionDescriptor): void => {
      this.#actions.addAction(descriptor);
    };

    // --- Navigation ---
    add({
      id: "cursorLeft",
      label: "Cursor Left",
      keybindings: [KeyCode.LeftArrow],
      run: () => this.#cursor?.moveLeft(false),
    });
    add({
      id: "cursorLeftSelect",
      label: "Select Left",
      keybindings: [KeyMod.Shift | KeyCode.LeftArrow],
      run: () => this.#cursor?.moveLeft(true),
    });
    add({
      id: "cursorRight",
      label: "Cursor Right",
      keybindings: [KeyCode.RightArrow],
      run: () => this.#cursor?.moveRight(false),
    });
    add({
      id: "cursorRightSelect",
      label: "Select Right",
      keybindings: [KeyMod.Shift | KeyCode.RightArrow],
      run: () => this.#cursor?.moveRight(true),
    });
    add({
      id: "cursorUp",
      label: "Cursor Up",
      keybindings: [KeyCode.UpArrow],
      run: () => {
        if (this.#suggest?.getState().visible) {
          this.#suggest.selectPrev();
          return;
        }
        this.#cursor?.moveUp(false);
      },
    });
    add({
      id: "cursorUpSelect",
      label: "Select Up",
      keybindings: [KeyMod.Shift | KeyCode.UpArrow],
      run: () => this.#cursor?.moveUp(true),
    });
    add({
      id: "cursorDown",
      label: "Cursor Down",
      keybindings: [KeyCode.DownArrow],
      run: () => {
        if (this.#suggest?.getState().visible) {
          this.#suggest.selectNext();
          return;
        }
        this.#cursor?.moveDown(false);
      },
    });
    add({
      id: "cursorDownSelect",
      label: "Select Down",
      keybindings: [KeyMod.Shift | KeyCode.DownArrow],
      run: () => this.#cursor?.moveDown(true),
    });
    add({
      id: "cursorWordLeft",
      label: "Cursor Word Left",
      keybindings: [KeyMod.CtrlCmd | KeyCode.LeftArrow],
      run: () => this.#cursor?.moveWordLeft(false),
    });
    add({
      id: "cursorWordLeftSelect",
      label: "Select Word Left",
      keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.LeftArrow],
      run: () => this.#cursor?.moveWordLeft(true),
    });
    add({
      id: "cursorWordRight",
      label: "Cursor Word Right",
      keybindings: [KeyMod.CtrlCmd | KeyCode.RightArrow],
      run: () => this.#cursor?.moveWordRight(false),
    });
    add({
      id: "cursorWordRightSelect",
      label: "Select Word Right",
      keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.RightArrow],
      run: () => this.#cursor?.moveWordRight(true),
    });
    add({
      id: "cursorHome",
      label: "Cursor Line Start",
      keybindings: [KeyCode.Home],
      run: () => this.#cursor?.moveLineStart(false),
    });
    add({
      id: "cursorHomeSelect",
      label: "Select to Line Start",
      keybindings: [KeyMod.Shift | KeyCode.Home],
      run: () => this.#cursor?.moveLineStart(true),
    });
    add({
      id: "cursorEnd",
      label: "Cursor Line End",
      keybindings: [KeyCode.End],
      run: () => this.#cursor?.moveLineEnd(false),
    });
    add({
      id: "cursorEndSelect",
      label: "Select to Line End",
      keybindings: [KeyMod.Shift | KeyCode.End],
      run: () => this.#cursor?.moveLineEnd(true),
    });
    add({
      id: "cursorTop",
      label: "Cursor Document Start",
      keybindings: [KeyMod.CtrlCmd | KeyCode.Home],
      run: () => this.#cursor?.moveTop(false),
    });
    add({
      id: "cursorTopSelect",
      label: "Select to Document Start",
      keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Home],
      run: () => this.#cursor?.moveTop(true),
    });
    add({
      id: "cursorBottom",
      label: "Cursor Document End",
      keybindings: [KeyMod.CtrlCmd | KeyCode.End],
      run: () => this.#cursor?.moveBottom(false),
    });
    add({
      id: "cursorBottomSelect",
      label: "Select to Document End",
      keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.End],
      run: () => this.#cursor?.moveBottom(true),
    });
    add({
      id: "cursorPageUp",
      label: "Cursor Page Up",
      keybindings: [KeyCode.PageUp],
      run: () => this.#cursor?.moveUp(false, this.#getPageLineCount()),
    });
    add({
      id: "cursorPageUpSelect",
      label: "Select Page Up",
      keybindings: [KeyMod.Shift | KeyCode.PageUp],
      run: () => this.#cursor?.moveUp(true, this.#getPageLineCount()),
    });
    add({
      id: "cursorPageDown",
      label: "Cursor Page Down",
      keybindings: [KeyCode.PageDown],
      run: () => this.#cursor?.moveDown(false, this.#getPageLineCount()),
    });
    add({
      id: "cursorPageDownSelect",
      label: "Select Page Down",
      keybindings: [KeyMod.Shift | KeyCode.PageDown],
      run: () => this.#cursor?.moveDown(true, this.#getPageLineCount()),
    });
    add({
      id: "editor.action.selectAll",
      label: "Select All",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyA],
      run: () => this.#cursor?.selectAll(),
    });

    // --- Editing ---
    add({
      id: "deleteLeft",
      label: "Delete Left",
      keybindings: [KeyCode.Backspace],
      run: () => {
        if (
          this.#model === null ||
          this.#cursor === null ||
          this.#options.readOnly
        ) {
          return;
        }
        const langConfig = this.#languages.getLanguageConfiguration(
          this.#model.getLanguageId(),
        );
        const plan = this.#autoClosing.handleBackspace(
          this.#model,
          this.#cursor.getSelections(),
          langConfig,
          this.#options,
        );
        if (plan.handled) {
          this.#model.pushEditOperations(
            this.#cursor.getSelections(),
            plan.edits,
            () => plan.nextSelections,
            "deleteLeft",
          );
          this.#cursor.setSelections(plan.nextSelections, "deleteLeft");
          return;
        }
        this.#cursor.deleteLeft();
      },
    });
    add({
      id: "deleteRight",
      label: "Delete Right",
      keybindings: [KeyCode.Delete],
      run: () => this.#cursor?.deleteRight(),
    });
    add({
      id: "deleteWordLeft",
      label: "Delete Word Left",
      keybindings: [KeyMod.CtrlCmd | KeyCode.Backspace],
      run: () => this.#cursor?.deleteWordLeft(),
    });
    add({
      id: "deleteWordRight",
      label: "Delete Word Right",
      keybindings: [KeyMod.CtrlCmd | KeyCode.Delete],
      run: () => this.#cursor?.deleteWordRight(),
    });
    add({
      id: "enter",
      label: "Insert Line Break",
      keybindings: [KeyCode.Enter],
      run: async () => {
        if (this.#commandPalette.getState().visible) {
          await this.#commandPalette.acceptSelected();
          return;
        }
        if (this.#rename?.getState().visible) {
          await this.#rename.commit();
          return;
        }
        if (
          this.#suggest?.getState().visible &&
          this.#options.acceptSuggestionOnEnter !== "off"
        ) {
          await this.#acceptSelectedSuggestion();
          return;
        }
        if (
          this.#model === null ||
          this.#cursor === null ||
          this.#options.readOnly
        ) {
          return;
        }
        const selections = this.#cursor.getSelections();
        if (selections.length === 1) {
          const langConfig = this.#languages.getLanguageConfiguration(
            this.#model.getLanguageId(),
          );
          const enterPlan = this.#autoIndent.computeEnterEdit(
            this.#model,
            selections[0],
            langConfig,
            this.#options,
          );
          this.#model.pushEditOperations(
            selections,
            enterPlan.edits,
            () => [enterPlan.nextSelection],
            "enter",
          );
          this.#cursor.setSelections([enterPlan.nextSelection], "enter");
          return;
        }
        this.#cursor.enter();
      },
    });
    add({
      id: "tab",
      label: "Indent or Next Tabstop",
      keybindings: [KeyCode.Tab],
      run: async () => {
        if (this.#snippets.isActive()) {
          const next = this.#snippets.nextTabstop();
          this.#contextKeys.setContext(
            "inSnippetMode",
            this.#snippets.isActive(),
          );
          if (next !== null && next.length > 0 && this.#cursor !== null) {
            this.#cursor.setSelections(next, "snippet");
          }
          return;
        }
        if (this.#suggest?.getState().visible) {
          await this.#acceptSelectedSuggestion();
          return;
        }
        this.#cursor?.tab();
      },
    });
    add({
      id: "outdent",
      label: "Outdent or Previous Tabstop",
      keybindings: [KeyMod.Shift | KeyCode.Tab],
      run: () => {
        if (this.#snippets.isActive()) {
          const prev = this.#snippets.prevTabstop();
          if (prev !== null && prev.length > 0 && this.#cursor !== null) {
            this.#cursor.setSelections(prev, "snippet");
          }
          return;
        }
        this.#cursor?.outdentLines();
      },
    });

    // --- Undo / Redo ---
    add({
      id: "undo",
      label: "Undo",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyZ],
      run: () => {
        this.#cursor?.undo();
      },
    });
    add({
      id: "redo",
      label: "Redo",
      keybindings: [
        KeyMod.CtrlCmd | KeyCode.KeyY,
        KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyZ,
      ],
      run: () => {
        this.#cursor?.redo();
      },
    });

    // --- Clipboard ---
    add({
      id: "editor.action.clipboardCopyAction",
      label: "Copy",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyC],
      run: async () => {
        if (this.#model === null || this.#cursor === null) return;
        await this.#clipboard.copy(this.#model, this.#cursor.getSelections());
      },
    });
    add({
      id: "editor.action.clipboardCutAction",
      label: "Cut",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyX],
      run: async () => {
        if (this.#model === null || this.#cursor === null) return;
        const next = await this.#clipboard.cutAndApply(
          this.#model,
          this.#cursor.getSelections(),
          this.#options.readOnly,
        );
        if (!this.#editorDisposed && this.#cursor !== null && next.length > 0) {
          this.#cursor.setSelections(next, "cut");
        }
      },
    });
    add({
      id: "editor.action.clipboardPasteAction",
      label: "Paste",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyV],
      run: async () => {
        if (this.#model === null || this.#cursor === null) return;
        const next = await this.#clipboard.paste(
          this.#model,
          this.#cursor.getSelections(),
          undefined,
          this.#options.readOnly,
        );
        if (!this.#editorDisposed && this.#cursor !== null && next.length > 0) {
          this.#cursor.setSelections(next, "paste", CursorChangeReason.Paste);
        }
      },
    });

    // --- Multi-Cursor & Line Operations ---
    add({
      id: "editor.action.addSelectionToNextFindMatch",
      label: "Add Selection to Next Find Match",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyD],
      run: () => {
        this.#cursor?.addSelectionToNextFindMatch();
      },
    });
    add({
      id: "editor.action.selectHighlights",
      label: "Select All Occurrences of Find Match",
      keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyL],
      run: () => {
        this.#cursor?.selectAllOccurrences();
      },
    });
    add({
      id: "editor.action.moveLinesUpAction",
      label: "Move Line Up",
      keybindings: [KeyMod.Alt | KeyCode.UpArrow],
      run: () => this.#cursor?.moveLines("up"),
    });
    add({
      id: "editor.action.moveLinesDownAction",
      label: "Move Line Down",
      keybindings: [KeyMod.Alt | KeyCode.DownArrow],
      run: () => this.#cursor?.moveLines("down"),
    });
    add({
      id: "editor.action.copyLinesUpAction",
      label: "Copy Line Up",
      keybindings: [KeyMod.Shift | KeyMod.Alt | KeyCode.UpArrow],
      run: () => this.#cursor?.duplicateLines("up"),
    });
    add({
      id: "editor.action.copyLinesDownAction",
      label: "Copy Line Down",
      keybindings: [KeyMod.Shift | KeyMod.Alt | KeyCode.DownArrow],
      run: () => this.#cursor?.duplicateLines("down"),
    });
    add({
      id: "editor.action.deleteLines",
      label: "Delete Line",
      keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyK],
      run: () => this.#cursor?.deleteLines(),
    });
    add({
      id: "editor.action.commentLine",
      label: "Toggle Line Comment",
      keybindings: [KeyMod.CtrlCmd | KeyCode.Slash],
      run: () => {
        if (this.#model === null || this.#cursor === null) return;
        const langConfig = this.#languages.getLanguageConfiguration(
          this.#model.getLanguageId(),
        );
        const token = langConfig.comments?.lineComment ?? "//";
        this.#cursor.toggleLineComment(token);
      },
    });

    // --- Find, Palette & Language Features ---
    add({
      id: "actions.find",
      label: "Find",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyF],
      run: () => {
        this.#find?.open(this.#getFindSeedString(), false);
      },
    });
    add({
      id: "editor.action.startFindReplaceAction",
      label: "Replace",
      keybindings: [KeyMod.CtrlCmd | KeyCode.KeyH],
      run: () => {
        this.#find?.open(this.#getFindSeedString(), true);
      },
    });
    add({
      id: "editor.action.quickCommand",
      label: "Command Palette",
      keybindings: [KeyCode.F1, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyP],
      run: () => {
        this.#commandPalette.open();
      },
    });
    add({
      id: "editor.action.triggerSuggest",
      label: "Trigger Suggest",
      keybindings: [KeyMod.CtrlCmd | KeyCode.Space],
      run: async () => {
        if (this.#suggest === null || this.#cursor === null) return;
        await this.#suggest.trigger(this.#cursor.getPosition());
      },
    });
    add({
      id: "editor.action.rename",
      label: "Rename Symbol",
      keybindings: [KeyCode.F2],
      run: async () => {
        if (this.#rename === null || this.#cursor === null) return;
        await this.#rename.startRename(this.#cursor.getPosition());
      },
    });
    add({
      id: "editor.action.marker.next",
      label: "Go to Next Problem",
      keybindings: [KeyCode.F8],
      run: () => {
        if (this.#model === null || this.#cursor === null) return;
        const marker = this.#markers.getNextMarker(
          this.#model,
          this.#cursor.getPosition(),
        );
        if (marker !== null) {
          const pos = new Position(marker.startLineNumber, marker.startColumn);
          this.#cursor.setPosition(pos, "markerNav");
          this.revealPositionInCenter(pos);
        }
      },
    });
    add({
      id: "editor.action.marker.prev",
      label: "Go to Previous Problem",
      keybindings: [KeyMod.Shift | KeyCode.F8],
      run: () => {
        if (this.#model === null || this.#cursor === null) return;
        const marker = this.#markers.getPreviousMarker(
          this.#model,
          this.#cursor.getPosition(),
        );
        if (marker !== null) {
          const pos = new Position(marker.startLineNumber, marker.startColumn);
          this.#cursor.setPosition(pos, "markerNav");
          this.revealPositionInCenter(pos);
        }
      },
    });
    add({
      id: "editor.action.revealDefinition",
      label: "Go to Definition",
      keybindings: [KeyCode.F12],
      run: async () => {
        if (
          this.#model === null ||
          this.#cursor === null ||
          this.#peek === null
        ) {
          return;
        }
        const target = await this.#peek.revealDefinition(
          this.#cursor.getPosition(),
        );
        if (
          !this.#editorDisposed &&
          target !== null &&
          this.#model !== null &&
          this.#cursor !== null &&
          target.uri.equals(this.#model.uri)
        ) {
          const pos = target.range.getStartPosition();
          this.#cursor.setPosition(pos, "revealDefinition");
          this.revealPositionInCenter(pos);
        }
      },
    });

    // --- Folding ---
    add({
      id: "editor.fold",
      label: "Fold",
      keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketLeft],
      run: () => {
        if (this.#folding === null || this.#cursor === null) return;
        this.#folding.fold(this.#cursor.getPosition().lineNumber);
      },
    });
    add({
      id: "editor.unfold",
      label: "Unfold",
      keybindings: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketRight],
      run: () => {
        if (this.#folding === null || this.#cursor === null) return;
        this.#folding.unfold(this.#cursor.getPosition().lineNumber);
      },
    });

    // --- Escape / Cancel ---
    add({
      id: "cancelSelection",
      label: "Cancel Selection or Active Widget",
      keybindings: [KeyCode.Escape],
      run: () => {
        if (this.#commandPalette.getState().visible) {
          this.#commandPalette.close();
          return;
        }
        if (this.#rename?.getState().visible) {
          this.#rename.cancel();
          return;
        }
        if (this.#suggest?.getState().visible) {
          this.#suggest.cancel();
          return;
        }
        if (this.#signatureHelp?.getState().visible) {
          this.#signatureHelp.hide();
          return;
        }
        if (this.#hover?.getState().visible) {
          this.#hover.hide();
          return;
        }
        if (this.#codeActions?.getState().visible) {
          this.#codeActions.closeMenu();
          return;
        }
        if (this.#peek?.getState().visible) {
          this.#peek.close();
          return;
        }
        if (this.#find?.getState().isRevealed) {
          this.#find.close();
          return;
        }
        if (this.#snippets.isActive()) {
          this.#snippets.cancel();
          this.#contextKeys.setContext("inSnippetMode", false);
          return;
        }
        if (this.#cursor !== null) {
          const selections = this.#cursor.getSelections();
          if (selections.length > 1) {
            this.#cursor.resetToPrimaryCursor("escape");
          } else if (!selections[0].isEmpty()) {
            const pos = selections[0].getPosition();
            this.#cursor.setPosition(pos, "escape");
          }
        }
      },
    });
  }
}

/**
 * Factory function creating a standalone {@link CodeEditor} mounted into
 * `container` (or headless when `container` is `null`), configured with
 * `options` and optional injectable `services`.
 */
export function createEditor(
  container: EditorDOMHost | null,
  options?: IStandaloneEditorConstructionOptions,
  services?: CodeEditorServices,
): CodeEditor {
  return new CodeEditor(container, options, services);
}
