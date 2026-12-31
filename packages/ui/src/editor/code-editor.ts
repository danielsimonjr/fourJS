/**
 * Standalone Monaco-compatible code editor widget (`CodeEditor` /
 * `IStandaloneCodeEditor`) and {@link createEditor} factory for `@fourjs/ui`.
 *
 * Original native TypeScript implementation for fourJS extending
 * {@link UIWidget} so code editors participate directly in the unified fourJS
 * scene graph, layout engine, focus/keyboard routing, and `WidgetSkin`
 * visual contract while wiring all Monaco-compatible editor subsystems.
 */

import type { Vector2 } from "@fourjs/math";

import { UIWidget } from "../widget.js";

import { registerDefaultEditorActions } from "./code-editor-actions.js";
import {
  CodeEditorDOMBridge,
  createEditorWidgetsCallbacks,
} from "./code-editor-dom-bridge.js";
import { CodeEditorModelSession } from "./code-editor-session.js";
import {
  DEFAULT_EDITOR_HEIGHT,
  DEFAULT_EDITOR_WIDTH,
  createDetachedLayoutInfo,
  createEmptyDecorationsCollection,
  extractRawEditorOptions,
  isPrintableKeyEvent,
  isTypePayload,
  type CodeEditorServices,
  type EditorDimension,
  type EditorGetValueOptions,
  type EditorMouseEventOptions,
  type ICodeEditorViewState,
  type IConfigurationChangedEvent,
  type IEditorMouseEvent,
  type IModelChangedEvent,
  type IStandaloneCodeEditor,
} from "./code-editor-types.js";
import { EditorAccessibilityController } from "./interaction/accessibility.js";
import {
  ClipboardController,
  type IMEController,
} from "./interaction/clipboard-ime.js";
import {
  ContextKeyService,
  type ContextKeyValue,
  type IContextKey,
} from "./interaction/context-keys.js";
import type { CursorController } from "./interaction/cursor.js";
import type {
  ICursorPositionChangedEvent,
  ICursorSelectionChangedEvent,
} from "./interaction/cursor-helpers.js";
import type { FindController } from "./interaction/find-replace.js";
import {
  ActionRegistry,
  CommandPaletteModel,
  CommandRegistry,
  KeybindingService,
  type CommandHandler,
  type IActionDescriptor,
  type IEditorAction,
  type KeyEventLike,
} from "./interaction/keybindings.js";
import {
  diffComputedOptions,
  mergeEditorOptions,
  resolveEditorOptions,
} from "./interaction/options.js";
import type {
  ComputedEditorOptions,
  IEditorOptions,
  IStandaloneEditorConstructionOptions,
} from "./interaction/options-types.js";
import {
  AutoClosingController,
  AutoIndentController,
} from "./language/auto-edit.js";
import { BracketController } from "./language/brackets.js";
import type { FoldingController } from "./language/folding.js";
import type { LanguageRegistry } from "./language/language-registry.js";
import { getDefaultLanguageRegistry } from "./language/languages-facade.js";
import { SemanticTokensController } from "./language/semantic-tokens.js";
import { SnippetController } from "./language/snippets.js";
import { ThemeService, getDefaultThemeService } from "./language/themes.js";
import type { TokenizationController } from "./language/tokenization-controller.js";
import type {
  IEditorDecorationsCollection,
  IModelDecorationsChangedEvent,
  IModelDeltaDecoration,
} from "./model/decorations.js";
import { MarkerService, getDefaultMarkerService } from "./model/markers.js";
import {
  ModelRegistry,
  getDefaultModelRegistry,
} from "./model/model-registry.js";
import {
  Position,
  Range,
  Selection,
  type IPosition,
  type IRange,
  type ISelection,
} from "./model/primitives.js";
import type {
  IModelLanguageChangedEvent,
  IModelOptionsChangedEvent,
  ITextModel,
} from "./model/text-model-types.js";
import {
  EndOfLinePreference,
  EventSignal,
  NOOP_DISPOSABLE,
  type CursorStateComputer,
  type EditorDisposable,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IModelContentChangedEvent,
} from "./model/uri-events.js";
import { EditorDOMRenderer, type EditorDOMHost } from "./view/dom-renderer.js";
import { MinimapModel } from "./view/minimap.js";
import type { EditorViewSnapshot } from "./view/view-snapshot.js";
import type { ViewportManager } from "./view/viewport.js";
import {
  ScrollType,
  type EditorLayoutInfo,
  type IScrollEvent,
  type ScrollPositionInput,
} from "./view/word-wrap.js";
import type {
  CodeActionController,
  CodeLensController,
  InlayHintsController,
} from "./widgets/code-features-controllers.js";
import { ContextMenuController } from "./widgets/context-menu.js";
import {
  EditorWidgetsHost,
  type EditorWidgetSurfaceMap,
} from "./widgets/editor-widgets-host.js";
import type {
  HoverController,
  SignatureHelpController,
  SuggestController,
} from "./widgets/intellisense-controllers.js";
import {
  CommandPaletteController,
  type PeekController,
  type PeekResultItem,
  type RenameController,
} from "./widgets/navigation-controllers.js";
import {
  ContentWidgetManager,
  OverlayWidgetManager,
  ViewZoneManager,
  type IContentWidget,
  type IOverlayWidget,
  type IViewZoneChangeAccessor,
} from "./widgets/widget-managers.js";

/** Monotonic deterministic counter for editor IDs and decoration owner IDs. */
let nextEditorSequence = 1;

/**
 * Full-featured Monaco-compatible code editor widget extending {@link UIWidget}
 * and implementing {@link IStandaloneCodeEditor}.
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
  readonly #contextMenu: ContextMenuController;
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
  readonly #widgetsHost: EditorWidgetsHost;
  readonly #domBridge: CodeEditorDOMBridge | null;
  #renderingDOM = false;

  #rawOptions: IEditorOptions;
  #options: ComputedEditorOptions;
  #defaultWidth: number;
  #defaultHeight: number;
  #viewportWidth: number;
  #viewportHeight: number;

  #model: ITextModel | null = null;
  #ownsModel = false;
  #session: CodeEditorModelSession | null = null;

  readonly #editorDisposables: EditorDisposable[] = [];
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

  /** Constructs a new {@link CodeEditor} mounted into `container` (or headless when `null`). */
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
    this.#contextMenu = new ContextMenuController(
      this.#actions,
      this.#keybindings,
    );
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

    this.#widgetsHost = this.#createWidgetsHost(editorId);
    const surfaces = this.#widgetsHost.getSurfaces();
    this.add(
      surfaces.suggest,
      surfaces.hover,
      surfaces["signature-help"],
      surfaces.find,
      surfaces["command-palette"],
      surfaces.peek,
      surfaces["context-menu"],
      surfaces.rename,
      surfaces["code-actions"],
    );
    this.#domBridge = this.#createDOMBridge();

    this.#initContextKeys();
    registerDefaultEditorActions({
      actions: this.#actions,
      clipboard: this.#clipboard,
      contextKeys: this.#contextKeys,
      languages: this.#languages,
      markers: this.#markers,
      autoClosing: this.#autoClosing,
      autoIndent: this.#autoIndent,
      snippets: this.#snippets,
      commandPalette: this.#commandPalette,
      contextMenu: this.#contextMenu,
      isDisposed: () => this.#editorDisposed,
      getModel: () => this.#model,
      getOptions: () => this.#options,
      getCursor: () => this.#session?.cursor ?? null,
      getFolding: () => this.#session?.folding ?? null,
      getFind: () => this.#session?.find ?? null,
      getSuggest: () => this.#session?.suggest ?? null,
      getHover: () => this.#session?.hover ?? null,
      getSignatureHelp: () => this.#session?.signatureHelp ?? null,
      getCodeActions: () => this.#session?.codeActions ?? null,
      getCodeLens: () => this.#session?.codeLens ?? null,
      getPeek: () => this.#session?.peek ?? null,
      getRename: () => this.#session?.rename ?? null,
      getPageLineCount: () => this.#getPageLineCount(),
      getFindSeedString: () => this.#getFindSeedString(),
      acceptSelectedSuggestion: () => this.#acceptSelectedSuggestion(),
      openContextMenuAtCursor: () => this.#openContextMenuAtCursor(),
      navigateToPeekSelected: () => {
        const peek = this.#session?.peek;
        if (!peek) return;
        const st = peek.getState();
        if (
          st.visible &&
          st.selectedIndex >= 0 &&
          st.selectedIndex < st.results.length
        ) {
          this.#navigateToPeekItem(st.results[st.selectedIndex]);
        }
      },
      revealPositionInCenter: (pos) => this.revealPositionInCenter(pos),
    });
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

    if (this.#domRenderer !== null) {
      this.#syncInteractiveDOM();
    }
  }

  // --- Subsystem Getters -----------------------------------------------------

  /** Active multi-cursor controller, or `null` when detached. */
  get cursor(): CursorController | null {
    return this.#session?.cursor ?? null;
  }

  /** Active viewport virtualization manager, or `null` when detached. */
  get viewport(): ViewportManager | null {
    return this.#session?.viewport ?? null;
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
    return this.#session?.ime ?? null;
  }

  /** Active incremental syntax tokenization controller, or `null` when detached. */
  get tokenization(): TokenizationController | null {
    return this.#session?.tokenization ?? null;
  }

  /** Semantic tokens delta decoder and syntax overlay controller. */
  get semanticTokens(): SemanticTokensController {
    return this.#semanticTokens;
  }

  /** Active code folding controller, or `null` when detached. */
  get folding(): FoldingController | null {
    return this.#session?.folding ?? null;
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
    return this.#session?.find ?? null;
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
    return this.#session?.suggest ?? null;
  }

  /** Active contextual hover tooltip controller, or `null` when detached. */
  get hover(): HoverController | null {
    return this.#session?.hover ?? null;
  }

  /** Active callable signature help controller, or `null` when detached. */
  get signatureHelp(): SignatureHelpController | null {
    return this.#session?.signatureHelp ?? null;
  }

  /** Active quick-fix / refactoring code action controller, or `null` when detached. */
  get codeActions(): CodeActionController | null {
    return this.#session?.codeActions ?? null;
  }

  /** Active CodeLens controller, or `null` when detached. */
  get codeLens(): CodeLensController | null {
    return this.#session?.codeLens ?? null;
  }

  /** Active inlay hints controller, or `null` when detached. */
  get inlayHints(): InlayHintsController | null {
    return this.#session?.inlayHints ?? null;
  }

  /** Active peek definition/references controller, or `null` when detached. */
  get peek(): PeekController | null {
    return this.#session?.peek ?? null;
  }

  /** Active inline symbol rename controller, or `null` when detached. */
  get rename(): RenameController | null {
    return this.#session?.rename ?? null;
  }

  /** Interactive command palette controller. */
  get commandPalette(): CommandPaletteController {
    return this.#commandPalette;
  }

  /** Interactive editor context menu controller. */
  get contextMenu(): ContextMenuController {
    return this.#contextMenu;
  }

  /**
   * FourJS scene-graph {@link EditorPopupSurfaceWidget} children for attaching
   * custom `WidgetSkin` instances to interactive editor popups (suggest, hover,
   * signature help, find, command palette, peek, context menu, rename, code actions).
   */
  get widgetSurfaces(): EditorWidgetSurfaceMap {
    return this.#widgetsHost.getSurfaces();
  }

  /** Editor accessibility controller (ARIA, paged screen-reader, high contrast). */
  get accessibilityController(): EditorAccessibilityController {
    return this.#accessibilityController;
  }

  /** Mounted pooled virtualized DOM renderer, or `null` in headless mode. */
  get domRenderer(): EditorDOMRenderer | null {
    return this.#domRenderer;
  }

  // --- UIWidget Layout Overrides ---------------------------------------------

  /** Reports intrinsic editor dimensions when explicit bounds are unset. */
  override measureIntrinsic(out: Vector2): void {
    out.set(this.#defaultWidth, this.#defaultHeight);
  }

  /** Synchronizes the internal {@link ViewportManager} with resolved dimensions. */
  override arrange(): void {
    this.#syncViewportSize();
  }

  /** Runs layout for this editor widget, optionally resizing to `dimension` first. */
  override layout(dimension?: EditorDimension): void {
    if (this.#editorDisposed) return;
    if (dimension !== undefined) {
      this.width = Math.max(0, dimension.width);
      this.height = Math.max(0, dimension.height);
    }
    super.layout();
    this.#syncViewportSize();
    if (this.#domRenderer !== null) {
      this.#syncInteractiveDOM();
    }
  }

  // --- Identity & Model API --------------------------------------------------

  /** Returns the deterministic unique editor identifier. */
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
   * Attaches a new model, or clears the view when passed null. Replacing an
   * editor-created model releases it. Caller-provided models remain shared.
   */
  setModel(model: ITextModel | null): void {
    if (this.#editorDisposed || model === this.#model) {
      return;
    }
    const ownedModel = this.#ownsModel ? this.#model : null;
    const oldModelUrl = this.#model ? this.#model.uri : null;
    this.#detachModel();
    this.#model = model;
    this.#ownsModel = false;
    if (model !== null) {
      this.#attachModel(model);
    }
    this.#syncInteractiveDOM();
    const newModelUrl = model ? model.uri : null;
    this.#onDidChangeModel.fire({ oldModelUrl, newModelUrl });
    ownedModel?.dispose();
    this.notifyContentChange();
  }

  // --- Cursor & Selection API ------------------------------------------------

  /** Returns the primary cursor {@link Position}, or `null` when detached. */
  getPosition(): Position | null {
    return this.#session ? this.#session.cursor.getPosition() : null;
  }

  /** Collapses to a single cursor at `position`. */
  setPosition(position: IPosition, source = "api"): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.cursor.setPosition(position, source);
  }

  /** Returns the primary {@link Selection}, or `null` when detached. */
  getSelection(): Selection | null {
    return this.#session ? this.#session.cursor.getSelection() : null;
  }

  /** Replaces all cursors with a single validated selection or range. */
  setSelection(selection: ISelection | IRange, source = "api"): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.cursor.setSelection(selection, source);
  }

  /** Returns all active selections, or `null` when detached. */
  getSelections(): Selection[] | null {
    return this.#session ? this.#session.cursor.getSelections() : null;
  }

  /** Replaces all active selections, normalizing and merging overlaps. */
  setSelections(selections: readonly ISelection[], source = "api"): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.cursor.setSelections(selections, source);
  }

  // --- Editing & Commands API ------------------------------------------------

  /** Applies undoable `edits` to the attached model when editable. */
  executeEdits(
    source: string | null | undefined,
    edits: readonly IIdentifiedSingleEditOperation[],
    endCursorState?: readonly Selection[] | CursorStateComputer,
  ): boolean {
    if (
      this.#editorDisposed ||
      this.#model === null ||
      this.#session === null ||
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
      this.#session.cursor.getSelections(),
      edits,
      computer,
      source ?? undefined,
    );
    if (computed !== null && computed.length > 0) {
      this.#session.cursor.setSelections(computed, source ?? "api");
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

  /** Triggers a built-in `"type"` text edit or executes a registered command. */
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

  /** Registers an anonymous command optionally bound to `keybinding` under `context`. */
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

  /** Returns all registered actions whose preconditions currently hold. */
  getSupportedActions(): IEditorAction[] {
    return this.#actions.getSupportedActions();
  }

  // --- Configuration API -----------------------------------------------------

  /** Merges `newOptions`, propagates changes to subsystems, and emits configuration event. */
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

    this.#session?.updateOptions(next);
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
    if (this.#session !== null) {
      return this.#session.viewport.getLayoutInfo();
    }
    return createDetachedLayoutInfo(
      this.#viewportWidth,
      this.#viewportHeight,
      this.#options,
    );
  }

  // --- Focus & Decorations API -----------------------------------------------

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

  // --- Viewport, Scroll, Reveal & View State API -----------------------------

  /** Returns the visible model ranges currently intersecting the viewport. */
  getVisibleRanges(): Range[] {
    return this.#session ? this.#session.viewport.getVisibleRanges() : [];
  }

  /** Minimally scrolls vertically so `lineNumber` is visible. */
  revealLine(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.folding.unfoldIfHidden(lineNumber);
    this.#session.viewport.revealLine(lineNumber, scrollType);
  }

  /** Scrolls vertically so `lineNumber` is centered in the viewport. */
  revealLineInCenter(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.folding.unfoldIfHidden(lineNumber);
    this.#session.viewport.revealLineInCenter(lineNumber, scrollType);
  }

  /** Centers `lineNumber` vertically only when outside the viewport. */
  revealLineInCenterIfOutsideViewport(
    lineNumber: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.folding.unfoldIfHidden(lineNumber);
    this.#session.viewport.revealLineInCenterIfOutsideViewport(
      lineNumber,
      scrollType,
    );
  }

  /** Minimally scrolls vertically and horizontally so `position` is visible. */
  revealPosition(
    position: IPosition,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.folding.unfoldIfHidden(position.lineNumber);
    this.#session.viewport.revealPosition(position, scrollType);
  }

  /** Centers `position` vertically and ensures its column is visible horizontally. */
  revealPositionInCenter(
    position: IPosition,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.folding.unfoldIfHidden(position.lineNumber);
    this.#session.viewport.revealPositionInCenter(position, scrollType);
  }

  /** Minimally scrolls vertically and horizontally so `range` is visible. */
  revealRange(
    range: IRange,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.folding.unfoldIfHidden(range.startLineNumber);
    this.#session.viewport.revealRange(range, scrollType);
  }

  /** Centers `range` vertically and ensures its columns are visible horizontally. */
  revealRangeInCenter(
    range: IRange,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.folding.unfoldIfHidden(range.startLineNumber);
    this.#session.viewport.revealRangeInCenter(range, scrollType);
  }

  /** Returns the current vertical scroll offset in logical pixels. */
  getScrollTop(): number {
    return this.#session ? this.#session.viewport.getScrollTop() : 0;
  }

  /** Sets the vertical scroll offset in logical pixels. */
  setScrollTop(
    newScrollTop: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.viewport.setScrollTop(newScrollTop, scrollType);
  }

  /** Returns the current horizontal scroll offset in logical pixels. */
  getScrollLeft(): number {
    return this.#session ? this.#session.viewport.getScrollLeft() : 0;
  }

  /** Sets the horizontal scroll offset in logical pixels. */
  setScrollLeft(
    newScrollLeft: number,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.viewport.setScrollLeft(newScrollLeft, scrollType);
  }

  /** Returns the total vertical scrollable height in logical pixels. */
  getScrollHeight(): number {
    return this.#session ? this.#session.viewport.getScrollHeight() : 0;
  }

  /** Returns the total horizontal scrollable width in logical pixels. */
  getScrollWidth(): number {
    return this.#session ? this.#session.viewport.getScrollWidth() : 0;
  }

  /** Atomically updates vertical and/or horizontal scroll offsets. */
  setScrollPosition(
    position: ScrollPositionInput,
    scrollType: ScrollType = ScrollType.Immediate,
  ): void {
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.viewport.setScrollPosition(position, scrollType);
  }

  /** Captures current cursor selections, scroll offsets, and collapsed folds. */
  saveViewState(): ICodeEditorViewState | null {
    if (this.#editorDisposed || this.#session === null) {
      return null;
    }

    const collapsedFoldLines = this.#session.folding
      .getRegions()
      .filter((region) => region.isCollapsed)
      .map((region) => region.startLineNumber);

    return {
      cursorState: this.#session.cursor.getSelections(),
      scrollTop: this.#session.viewport.getScrollTop(),
      scrollLeft: this.#session.viewport.getScrollLeft(),
      collapsedFoldLines,
    };
  }

  /** Restores previously saved view state onto the attached model and viewport. */
  restoreViewState(state: ICodeEditorViewState | null): void {
    if (this.#editorDisposed || state === null || this.#session === null) {
      return;
    }

    this.#session.folding.unfoldAll();
    for (let i = 0; i < state.collapsedFoldLines.length; i++) {
      this.#session.folding.fold(state.collapsedFoldLines[i]);
    }

    if (state.cursorState.length > 0) {
      this.#session.cursor.setSelections(state.cursorState, "restoreViewState");
    }

    this.#session.viewport.setScrollPosition({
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

  /** Routes a keyboard event through keybindings or printable character typing. */
  handleKeyDown(event: KeyEventLike): boolean {
    return this.#dispatchKeyDown(event, false);
  }

  #dispatchKeyDown(event: KeyEventLike, nativeClipboard: boolean): boolean {
    if (this.#editorDisposed) return false;
    this.#onKeyDown.fire(event);

    const resolution = this.#keybindings.resolveKeyEvent(
      event,
      this.#contextKeys,
    );
    if (resolution.status === "matched" && resolution.commandId !== undefined) {
      // For the default DOM adapter let the browser send the real clipboard
      // event. Resolving first preserves custom keybindings and chords.
      if (
        nativeClipboard &&
        (resolution.commandId === "editor.action.clipboardCopyAction" ||
          resolution.commandId === "editor.action.clipboardCutAction" ||
          resolution.commandId === "editor.action.clipboardPasteAction")
      )
        return false;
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

  /** Inserts typed `text`, honoring read-only mode, auto-closing pairs, and electric outdent. */
  type(text: string): void {
    if (
      this.#editorDisposed ||
      this.#model === null ||
      this.#session === null ||
      this.#options.readOnly ||
      text.length === 0
    ) {
      return;
    }

    const model = this.#model;
    const cursor = this.#session.cursor;

    if (text.length === 1) {
      const langConfig = this.#languages.getLanguageConfiguration(
        model.getLanguageId(),
      );
      const scopeChecker = this.#session.createTokenScopeChecker();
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
      this.#session?.triggerProvidersOnChar(text, this.#options);
      return;
    }

    cursor.type(text, "keyboard");
  }

  /**
   * Opens the editor context menu at editor-relative `(x, y)` coordinates.
   */
  handleContextMenu(x: number, y: number): void {
    if (this.#editorDisposed) return;
    const pos = this.#session
      ? this.#session.viewport.getPositionAtCoordinates(x, y)
      : null;
    this.#contextMenu.open(x, y, pos);
  }

  /** Handles pointer-down at editor-relative `(x, y)` coordinates. */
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
    const cursor = this.#session?.cursor ?? null;
    if (pos !== null && cursor !== null && mouseEvent.button === 0) {
      const isMultiCursorModifier =
        this.#options.multiCursorModifier === "alt"
          ? mouseEvent.altKey
          : mouseEvent.ctrlKey || mouseEvent.metaKey;

      if (mouseEvent.detail >= 3) {
        cursor.setPosition(pos, "mouse");
        cursor.expandLineSelection();
      } else if (mouseEvent.detail === 2) {
        cursor.setPosition(pos, "mouse");
        cursor.selectWordAtCursor();
      } else if (mouseEvent.shiftKey) {
        const anchor = cursor.getSelection().getSelectionStart();
        cursor.setSelection(Selection.fromPositions(anchor, pos), "mouse");
      } else if (
        isMultiCursorModifier ||
        mouseEvent.altKey ||
        mouseEvent.ctrlKey
      ) {
        const existing = cursor.getSelections();
        cursor.setSelections(
          [...existing, Selection.fromPositions(pos, pos)],
          "mouse",
        );
      } else {
        cursor.setPosition(pos, "mouse");
      }

      this.#mouseDragging = true;
      this.#mouseDragAnchor = cursor.getSelection().getSelectionStart();
    }

    this.#onMouseDown.fire(mouseEvent);
    return mouseEvent;
  }

  /** Handles pointer-move at editor-relative `(x, y)`. */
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
      this.#session !== null &&
      this.#mouseDragAnchor !== null
    ) {
      this.#session.cursor.setSelection(
        Selection.fromPositions(this.#mouseDragAnchor, mouseEvent.position),
        "mouse",
      );
    }

    this.#onMouseMove.fire(mouseEvent);
    return mouseEvent;
  }

  /** Handles pointer-up at editor-relative `(x, y)`. */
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
    if (this.#editorDisposed || this.#session === null) return;
    this.#session.viewport.scrollBy(deltaX, deltaY);
  }

  // --- Rendering Snapshot & Lifecycle ----------------------------------------

  /** Builds a virtualized {@link EditorViewSnapshot}, renders to DOM if mounted, and notifies skins. */
  renderSnapshot(): EditorViewSnapshot | null {
    if (this.#editorDisposed || this.#session === null) {
      return null;
    }

    const snapshot = this.#session.buildSnapshot(this.#options);
    if (this.#domRenderer !== null) {
      this.#domRenderer.render(snapshot);
    }
    this.#syncWidgetsOnly();
    this.notifyContentChange();
    return snapshot;
  }

  /** Returns `true` if {@link dispose} has run on this editor. */
  isDisposed(): boolean {
    return this.#editorDisposed;
  }

  /** Releases all subsystems, subscriptions, mounted DOM layers, and owned models. */
  override dispose(): void {
    if (this.#editorDisposed) {
      return;
    }

    this.#editorDisposed = true;
    this.#onDidDispose.fire();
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

    this.#domBridge?.dispose();
    this.#widgetsHost.dispose();
    this.#domRenderer?.dispose();
    this.#accessibilityController.dispose();
    this.#contextMenu.dispose();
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
        if (this.#session !== null) {
          this.#session.viewport.setViewZoneHeightProvider(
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
          this.#syncInteractiveDOM();
        }
        this.notifyContentChange();
      }),
      this.#commandPalette.onDidChangeState(() => {
        this.#syncWidgetsOnly();
        this.notifyContentChange();
      }),
      this.#contextMenu.onDidChangeState(() => {
        this.#syncWidgetsOnly();
        this.notifyContentChange();
      }),
      this.#contentWidgets.onDidChangeWidgets(() => {
        this.#syncWidgetsOnly();
      }),
      this.#overlayWidgets.onDidChangeWidgets(() => {
        this.#syncWidgetsOnly();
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
    this.#session = new CodeEditorModelSession(
      model,
      this.#options,
      this.#viewportWidth,
      this.#viewportHeight,
      {
        ownerId: this.#ownerId,
        models: this.#models,
        themes: this.#themes,
        languages: this.#languages,
        markers: this.#markers,
        contextKeys: this.#contextKeys,
        commands: this.#commands,
        minimap: this.#minimap,
        brackets: this.#brackets,
        snippets: this.#snippets,
        semanticTokens: this.#semanticTokens,
        viewZones: this.#viewZones,
        onCursorPosition: (e) => this.#onDidChangeCursorPosition.fire(e),
        onCursorSelection: (e) => this.#onDidChangeCursorSelection.fire(e),
        onScroll: (e) => this.#onDidScrollChange.fire(e),
        onLayout: (info) => this.#onDidLayoutChange.fire(info),
        onContent: (e) => this.#onDidChangeModelContent.fire(e),
        onLanguage: (e) => this.#onDidChangeModelLanguage.fire(e),
        onModelOptions: (e) => this.#onDidChangeModelOptions.fire(e),
        onDecorations: (e) => this.#onDidChangeModelDecorations.fire(e),
        onModelWillDispose: (m) => {
          if (this.#model === m && !this.#editorDisposed) {
            this.setModel(null);
          }
        },
        onContentChanged: () => {
          this.notifyContentChange();
          if (this.#domRenderer !== null) {
            this.#syncInteractiveDOM();
          }
        },
        onInteractiveWidgetChange: () => {
          this.#syncWidgetsOnly();
        },
      },
    );
  }

  #detachModel(): void {
    const session = this.#session;
    this.#session = null;
    session?.dispose();
    this.#domRenderer?.clearModel();
  }

  #syncViewportSize(): void {
    const width = this.measuredWidth;
    const height = this.measuredHeight;
    if (width <= 0 && height <= 0) {
      return;
    }
    this.#viewportWidth = width;
    this.#viewportHeight = height;
    this.#session?.viewport.layout(width, height);
  }

  #buildMouseEvent(
    x: number,
    y: number,
    opts: EditorMouseEventOptions,
  ): IEditorMouseEvent {
    return {
      x,
      y,
      position: this.#session
        ? this.#session.viewport.getPositionAtCoordinates(x, y)
        : null,
      button: opts.button ?? 0,
      altKey: opts.altKey ?? false,
      ctrlKey: opts.ctrlKey ?? false,
      shiftKey: opts.shiftKey ?? false,
      metaKey: opts.metaKey ?? false,
      detail: opts.detail ?? 1,
    };
  }

  #getPageLineCount(): number {
    const info = this.getLayoutInfo();
    const lineHeight = this.#options.fontInfo.lineHeight;
    return Math.max(1, Math.floor(info.height / lineHeight));
  }

  #getFindSeedString(): string | undefined {
    if (this.#model === null || this.#session === null) {
      return undefined;
    }
    const mode = this.#options.find.seedSearchStringFromSelection;
    if (mode === "never") {
      return undefined;
    }
    const sel = this.#session.cursor.getSelection();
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
    const session = this.#session;
    if (session === null) return;
    const result = await session.suggest.acceptSelected(
      session.cursor.getSelection(),
    );
    if (!this.#editorDisposed && result.inserted && this.#session === session) {
      if (result.selections.length > 0) {
        this.#session.cursor.setSelections(result.selections, "suggest");
      }
      this.#contextKeys.setContext("inSnippetMode", this.#snippets.isActive());
    }
  }

  #createWidgetsHost(editorId: string): EditorWidgetsHost {
    return new EditorWidgetsHost(
      editorId,
      this.#domRenderer,
      this.#models,
      createEditorWidgetsCallbacks({
        commandPalette: this.#commandPalette,
        paletteModel: this.#paletteModel,
        contextMenu: this.#contextMenu,
        clipboard: this.#clipboard,
        isDisposed: () => this.#editorDisposed,
        getModel: () => this.#model,
        getSession: () => this.#session,
        getOptions: () => this.#options,
        focus: () => this.focus(),
        revealRangeInCenter: (range) => this.revealRangeInCenter(range),
        acceptSelectedSuggestion: () => this.#acceptSelectedSuggestion(),
        navigateToPeekItem: (item) => this.#navigateToPeekItem(item),
        syncInteractiveDOM: () => this.#syncInteractiveDOM(),
      }),
    );
  }

  #createDOMBridge(): CodeEditorDOMBridge | null {
    if (this.#domRenderer === null) return null;
    return new CodeEditorDOMBridge(this.#domRenderer, {
      isDisposed: () => this.#editorDisposed,
      getOptions: () => this.#options,
      getSession: () => this.#session,
      isWidgetTarget: (target) => this.#widgetsHost.containsDOMTarget(target),
      handleKeyDown: (ev) => {
        const handled = this.#dispatchKeyDown(
          ev,
          this.#clipboard.usesDefaultAdapter(),
        );
        this.#syncInteractiveDOM();
        return handled;
      },
      handleKeyUp: (ev) => this.handleKeyUp(ev),
      handleMouseDown: (x, y, opts) => {
        const res = this.handleMouseDown(x, y, opts);
        this.#syncInteractiveDOM();
        return res;
      },
      handleMouseMove: (x, y, opts) => this.handleMouseMove(x, y, opts),
      handleMouseUp: (x, y, opts) => {
        const res = this.handleMouseUp(x, y, opts);
        this.#syncInteractiveDOM();
        return res;
      },
      handleWheel: (dx, dy) => {
        this.handleWheel(dx, dy);
        this.#syncInteractiveDOM();
      },
      handleContextMenu: (x, y) => {
        this.handleContextMenu(x, y);
      },
      handleHoverAtPosition: (pos) => {
        if (pos !== null && this.#session !== null) {
          void this.#session.hover.showAtPosition(pos);
        }
      },
      handleDOMFocus: () => {
        if (!this.#textFocused) {
          this.#textFocused = true;
          this.#widgetFocused = true;
          this.#contextKeys.setContext("editorTextFocus", true);
          this.#contextKeys.setContext("editorFocus", true);
          this.#onDidFocusEditorText.fire();
          this.#onDidFocusEditorWidget.fire();
        }
      },
      handleDOMBlur: () => {
        if (this.#textFocused) {
          this.#textFocused = false;
          this.#widgetFocused = false;
          this.#contextKeys.setContext("editorTextFocus", false);
          this.#contextKeys.setContext("editorFocus", false);
          this.#onDidBlurEditorText.fire();
          this.#onDidBlurEditorWidget.fire();
        }
      },
      handleDOMPaste: (text) => {
        if (!this.#model || !this.#session || this.#options.readOnly) return;
        const { edits, afterSelections } = this.#clipboard.computePasteEdits(
          this.#model,
          this.#session.cursor.getSelections(),
          text,
        );
        this.pushUndoStop();
        this.executeEdits("paste", edits, afterSelections);
        this.pushUndoStop();
        this.#syncInteractiveDOM();
      },
      getSelectionTextForCopy: () => {
        if (!this.#model || !this.#session) return "";
        return this.#clipboard.capture(
          this.#model,
          this.#session.cursor.getSelections(),
        ).text;
      },
      handleDOMCut: (write) => {
        if (!this.#model || !this.#session) return;
        const selections = this.#session.cursor.getSelections();
        if (this.#options.readOnly) {
          write(this.#clipboard.capture(this.#model, selections).text);
          return;
        }
        const cut = this.#clipboard.captureCut(this.#model, selections);
        write(cut.text);
        if (cut.edits.length > 0) {
          this.pushUndoStop();
          this.executeEdits("cut", cut.edits, cut.selections);
          this.pushUndoStop();
          this.#syncInteractiveDOM();
        }
      },
      type: (text) => {
        this.type(text);
        this.#syncInteractiveDOM();
      },
      closeContextMenu: () => {
        this.#contextMenu.close();
      },
      handleFoldGutterClick: (lineNumber) => {
        const session = this.#session;
        if (!session) return;
        session.folding.toggleFold(lineNumber);
        this.focus();
        this.#syncInteractiveDOM();
      },
      handleStickyLineClick: (lineNumber) => {
        const session = this.#session;
        if (!session || !this.#model) return;
        const clamped = Math.max(
          1,
          Math.min(this.#model.getLineCount(), lineNumber),
        );
        session.folding.unfoldIfHidden(clamped);
        session.cursor.setPosition(new Position(clamped, 1), "sticky-scroll");
        session.viewport.setScrollTop(
          session.viewport.getTopForLineNumber(clamped),
        );
        this.focus();
        this.#syncInteractiveDOM();
      },
      handleMinimapScroll: (localY) => {
        const session = this.#session;
        if (!session || !this.#model) return;
        const vp = session.viewport;
        const ranges = vp.getVisibleRanges();
        const firstLine = ranges.length > 0 ? ranges[0].startLineNumber : 1;
        const lastLine =
          ranges.length > 0 ? ranges[ranges.length - 1].endLineNumber : 1;
        const nextTop = this.#minimap.scrollTopForMinimapY(
          localY,
          this.#options.minimap,
          {
            scrollTop: vp.getScrollTop(),
            scrollHeight: vp.getScrollHeight(),
            viewportHeight: vp.getLayoutInfo().height,
            lineHeight: this.#options.fontInfo.lineHeight,
            totalLines: this.#model.getLineCount(),
            firstVisibleLine: firstLine,
            lastVisibleLine: lastLine,
          },
        );
        vp.setScrollTop(nextTop);
        this.#syncInteractiveDOM();
      },
      handleVerticalScrollbarScroll: (ratio) => {
        const session = this.#session;
        if (!session) return;
        const vp = session.viewport;
        const maxScrollTop = Math.max(
          0,
          vp.getScrollHeight() - vp.getLayoutInfo().height,
        );
        vp.setScrollTop(ratio * maxScrollTop);
        this.#syncInteractiveDOM();
      },
      handleHorizontalScrollbarScroll: (ratio) => {
        const session = this.#session;
        if (!session) return;
        const vp = session.viewport;
        const maxScrollLeft = Math.max(
          0,
          vp.getScrollWidth() - vp.getLayoutInfo().contentWidth,
        );
        vp.setScrollLeft(ratio * maxScrollLeft);
        this.#syncInteractiveDOM();
      },
      handleLightbulbClick: () => {
        const session = this.#session;
        if (!session) return;
        session.codeActions.openMenu();
        this.focus();
        this.#syncWidgetsOnly();
      },
    });
  }

  #syncWidgetsOnly(): void {
    if (this.#editorDisposed) return;
    const codeActionState = this.#session?.codeActions.getState() ?? null;
    if (this.#domRenderer !== null) {
      let bulbTop: number | null = null;
      if (
        codeActionState !== null &&
        codeActionState.lightbulbVisible &&
        codeActionState.range !== null &&
        this.#session !== null
      ) {
        const coords = this.#session.viewport.getCoordinatesForPosition(
          codeActionState.range.getStartPosition(),
        );
        if (coords.top >= 0 && coords.top < this.#viewportHeight) {
          bulbTop = coords.top;
        }
      }
      this.#domRenderer.renderLightbulb(
        bulbTop,
        this.#options.fontInfo.lineHeight,
      );
    }
    this.#widgetsHost.sync({
      viewport: this.#session?.viewport ?? null,
      lineHeight: this.#options.fontInfo.lineHeight,
      viewportWidth: this.#viewportWidth,
      viewportHeight: this.#viewportHeight,
      suggest: this.#session?.suggest.getState() ?? null,
      hover: this.#session?.hover.getState() ?? null,
      signatureHelp: this.#session?.signatureHelp.getState() ?? null,
      find: this.#session?.find.getState() ?? null,
      commandPalette: this.#commandPalette.getState(),
      peek: this.#session?.peek.getState() ?? null,
      contextMenu: this.#contextMenu.getState(),
      rename: this.#session?.rename.getState() ?? null,
      codeActions: codeActionState,
      contentWidgets: this.#contentWidgets,
      overlayWidgets: this.#overlayWidgets,
      viewZones: this.#viewZones,
    });
  }

  #syncInteractiveDOM(): void {
    if (this.#editorDisposed || this.#renderingDOM) return;
    this.#renderingDOM = true;
    try {
      if (this.#domRenderer !== null && this.#session !== null) {
        const snapshot = this.#session.buildSnapshot(this.#options);
        this.#domRenderer.render(snapshot);
      }
      this.#syncWidgetsOnly();
    } finally {
      this.#renderingDOM = false;
    }
  }

  #openContextMenuAtCursor(): void {
    if (this.#editorDisposed) return;
    const pos = this.#session?.cursor.getPosition() ?? null;
    const coords =
      pos !== null && this.#session !== null
        ? this.#session.viewport.getCoordinatesForPosition(pos)
        : null;
    this.#contextMenu.open(
      coords ? coords.left : 48,
      coords ? coords.top + coords.height : 24,
      pos,
    );
  }

  #navigateToPeekItem(item: PeekResultItem): void {
    this.#session?.peek.close();
    if (
      !this.#editorDisposed &&
      this.#model !== null &&
      this.#session !== null &&
      item.uri.equals(this.#model.uri)
    ) {
      const targetRange = item.targetSelectionRange ?? item.range;
      const pos = targetRange.getStartPosition();
      this.#session.cursor.setPosition(pos, "peek");
      this.revealPositionInCenter(pos);
    }
    this.focus();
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
