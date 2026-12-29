/**
 * Interactive navigation, rename, and command palette widget controllers
 * (`PeekController`, `RenameController`, `CommandPaletteController`) for the
 * `@fourjs/ui` code editor subsystem.
 */

import type {
  CommandPaletteItem,
  CommandPaletteModel,
} from "../interaction/keybindings.js";
import type { LanguageRegistry } from "../language/language-registry.js";
import type { Location, LocationLink } from "../language/provider-types.js";
import type { ModelRegistry } from "../model/model-registry.js";
import { Range, type IPosition, type Position } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  CancellationTokenSource,
  EventSignal,
  type EditorDisposable,
  type IEvent,
  type Uri,
} from "../model/uri-events.js";
import {
  applyWorkspaceEditInternal,
  extractRejectReason,
  isLocationLink,
  type ViewZoneManager,
} from "./widget-managers.js";

/** Default inline peek view zone height in lines. */
const DEFAULT_PEEK_HEIGHT_IN_LINES = 10;

// ---------------------------------------------------------------------------
// 9. Peek Definition / References Controller
// ---------------------------------------------------------------------------

/**
 * Normalized navigation target item displayed in the inline peek widget.
 */
export interface PeekResultItem {
  /** Canonical {@link Uri} of the target document. */
  readonly uri: Uri;
  /** Target source {@link Range}. */
  readonly range: Range;
  /** Optional narrower selection {@link Range} (from {@link LocationLink}). */
  readonly targetSelectionRange?: Range;
  /** Optional source line preview fetched from the target model. */
  readonly previewLine?: string;
}

/**
 * Immutable UI state snapshot for the inline peek definition/references widget.
 */
export interface PeekWidgetState {
  /** Whether the inline peek widget is currently open. */
  readonly visible: boolean;
  /** Header title displayed by the peek widget (e.g. `"Definitions"` or `"References"`). */
  readonly title: string;
  /** Document anchor position where peek was opened, or `null`. */
  readonly anchorPosition: Position | null;
  /** Ordered navigation targets shown in the peek result list. */
  readonly results: readonly PeekResultItem[];
  /** Zero-based index of the currently selected result, or `-1` when empty. */
  readonly selectedIndex: number;
  /** Identifier of the managed inline {@link IViewZone}, or `null` when closed or unmanaged. */
  readonly viewZoneId: string | null;
}

const EMPTY_PEEK_STATE: PeekWidgetState = {
  visible: false,
  title: "",
  anchorPosition: null,
  results: [],
  selectedIndex: -1,
  viewZoneId: null,
};

/**
 * Interactive peek definition and references controller managing provider
 * queries, inline view zone placement, result list navigation, and direct
 * go-to-definition resolution.
 */
export class PeekController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #languages: LanguageRegistry;
  readonly #viewZones?: ViewZoneManager;
  readonly #models?: ModelRegistry;
  readonly #onDidChangeState = new EventSignal<PeekWidgetState>();

  #activeCts: CancellationTokenSource | null = null;
  #requestSeq = 0;
  #state: PeekWidgetState = EMPTY_PEEK_STATE;
  #disposed = false;

  /**
   * Event fired whenever the peek widget opens, navigates, or closes.
   */
  readonly onDidChangeState: IEvent<PeekWidgetState> =
    this.#onDidChangeState.event;

  /**
   * Creates a {@link PeekController} bound to `model`, `languages`, and
   * optional view zone and model registry services.
   */
  constructor(
    model: ITextModel,
    languages: LanguageRegistry,
    viewZones?: ViewZoneManager,
    models?: ModelRegistry,
  ) {
    this.#model = model;
    this.#languages = languages;
    this.#viewZones = viewZones;
    this.#models = models;
  }

  /**
   * Queries definition providers at `position` and opens the inline peek
   * widget with all discovered targets.
   */
  async peekDefinition(position: IPosition): Promise<PeekWidgetState> {
    if (this.#disposed || this.#model.isDisposed()) {
      return this.getState();
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const pos = this.#model.validatePosition(position);
    const rawDefs = await this.#languages.provideDefinition(
      this.#model,
      pos,
      cts.token,
    );

    if (this.#activeCts === cts) {
      this.#activeCts = null;
    }
    cts.dispose();

    if (
      this.#disposed ||
      this.#model.isDisposed() ||
      cts.token.isCancellationRequested ||
      seq !== this.#requestSeq
    ) {
      return this.getState();
    }

    const results = rawDefs.map((item) => this.#toPeekResultItem(item));
    return this.#openWithResults("Definitions", pos, results);
  }

  /**
   * Queries reference providers at `position` and opens the inline peek
   * widget with all discovered reference locations.
   */
  async peekReferences(
    position: IPosition,
    includeDeclaration = true,
  ): Promise<PeekWidgetState> {
    if (this.#disposed || this.#model.isDisposed()) {
      return this.getState();
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const pos = this.#model.validatePosition(position);
    const rawRefs = await this.#languages.provideReferences(
      this.#model,
      pos,
      { includeDeclaration },
      cts.token,
    );

    if (this.#activeCts === cts) {
      this.#activeCts = null;
    }
    cts.dispose();

    if (
      this.#disposed ||
      this.#model.isDisposed() ||
      cts.token.isCancellationRequested ||
      seq !== this.#requestSeq
    ) {
      return this.getState();
    }

    const results = rawRefs.map((item) => this.#toPeekResultItem(item));
    return this.#openWithResults("References", pos, results);
  }

  /**
   * Resolves definition target(s) at `position`. Returns `null` when none
   * exist, returns the sole target directly (without opening peek) for a
   * single definition, or opens the inline peek widget and returns the first
   * target when multiple definitions exist.
   */
  async revealDefinition(position: IPosition): Promise<PeekResultItem | null> {
    if (this.#disposed || this.#model.isDisposed()) {
      return null;
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const pos = this.#model.validatePosition(position);
    const rawDefs = await this.#languages.provideDefinition(
      this.#model,
      pos,
      cts.token,
    );

    if (this.#activeCts === cts) {
      this.#activeCts = null;
    }
    cts.dispose();

    if (
      this.#disposed ||
      this.#model.isDisposed() ||
      cts.token.isCancellationRequested ||
      seq !== this.#requestSeq
    ) {
      return null;
    }

    const results = rawDefs.map((item) => this.#toPeekResultItem(item));
    if (results.length === 0) {
      return null;
    }

    if (results.length === 1) {
      this.close();
      return results[0];
    }

    this.#openWithResults("Definitions", pos, results);
    return results[0];
  }

  /**
   * Moves selection to the next peek result, wrapping around.
   */
  selectNext(): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.results.length === 0
    ) {
      return;
    }
    const nextIdx =
      (this.#state.selectedIndex + 1) % this.#state.results.length;
    this.#state = { ...this.#state, selectedIndex: nextIdx };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Moves selection to the previous peek result, wrapping around.
   */
  selectPrev(): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.results.length === 0
    ) {
      return;
    }
    const len = this.#state.results.length;
    const prevIdx = (this.#state.selectedIndex - 1 + len) % len;
    this.#state = { ...this.#state, selectedIndex: prevIdx };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Selects the peek result at `index` if within bounds.
   */
  selectIndex(index: number): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      index < 0 ||
      index >= this.#state.results.length ||
      index === this.#state.selectedIndex
    ) {
      return;
    }
    this.#state = { ...this.#state, selectedIndex: index };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Returns the currently selected {@link PeekResultItem}, or `null` when
   * closed or empty.
   */
  getSelectedResult(): PeekResultItem | null {
    if (
      !this.#state.visible ||
      this.#state.selectedIndex < 0 ||
      this.#state.selectedIndex >= this.#state.results.length
    ) {
      return null;
    }
    return this.#state.results[this.#state.selectedIndex];
  }

  /**
   * Cancels any in-flight peek request, removes the inline peek view zone, and
   * hides the widget.
   */
  close(): void {
    this.#cancelInFlight();
    const hadZone = this.#state.viewZoneId !== null;
    const wasVisible = this.#state.visible;
    this.#removeViewZone();
    this.#state = EMPTY_PEEK_STATE;
    if ((wasVisible || hadZone) && !this.#disposed) {
      this.#onDidChangeState.fire(this.getState());
    }
  }

  /**
   * Returns a snapshot of the current {@link PeekWidgetState}.
   */
  getState(): PeekWidgetState {
    return {
      ...this.#state,
      results: [...this.#state.results],
    };
  }

  /**
   * Closes the peek widget, removes its view zone, and disposes listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelInFlight();
    this.#removeViewZone();
    this.#state = EMPTY_PEEK_STATE;
    this.#onDidChangeState.dispose();
  }

  #openWithResults(
    title: string,
    anchorPosition: Position,
    results: readonly PeekResultItem[],
  ): PeekWidgetState {
    this.#removeViewZone();

    if (results.length === 0) {
      const wasVisible = this.#state.visible;
      this.#state = EMPTY_PEEK_STATE;
      if (wasVisible) {
        this.#onDidChangeState.fire(this.getState());
      }
      return this.getState();
    }

    let viewZoneId: string | null = null;
    if (this.#viewZones) {
      this.#viewZones.changeViewZones((accessor) => {
        viewZoneId = accessor.addZone({
          afterLineNumber: anchorPosition.lineNumber,
          heightInLines: DEFAULT_PEEK_HEIGHT_IN_LINES,
          suppressMouseDown: true,
          domNode: { type: "peek", title, results },
        });
      });
    }

    this.#state = {
      visible: true,
      title,
      anchorPosition,
      results,
      selectedIndex: 0,
      viewZoneId,
    };
    this.#onDidChangeState.fire(this.getState());
    return this.getState();
  }

  #toPeekResultItem(item: Location | LocationLink): PeekResultItem {
    const range = Range.lift(item.range);
    const targetSelectionRange =
      isLocationLink(item) && item.targetSelectionRange !== undefined
        ? Range.lift(item.targetSelectionRange)
        : undefined;
    const previewLine = this.#readPreviewLine(item.uri, range);

    return {
      uri: item.uri,
      range,
      ...(targetSelectionRange !== undefined ? { targetSelectionRange } : {}),
      ...(previewLine !== undefined ? { previewLine } : {}),
    };
  }

  #readPreviewLine(uri: Uri, range: Range): string | undefined {
    let targetModel: ITextModel | null = this.#models?.getModel(uri) ?? null;
    if (targetModel === null && uri.equals(this.#model.uri)) {
      targetModel = this.#model;
    }
    if (targetModel === null || targetModel.isDisposed()) {
      return undefined;
    }
    const lineCount = targetModel.getLineCount();
    const clampedLine = Math.max(1, Math.min(range.startLineNumber, lineCount));
    return targetModel.getLineContent(clampedLine);
  }

  #removeViewZone(): void {
    const zoneId = this.#state.viewZoneId;
    if (zoneId === null || !this.#viewZones) return;
    this.#viewZones.changeViewZones((accessor) => {
      accessor.removeZone(zoneId);
    });
  }

  #cancelInFlight(): void {
    this.#requestSeq++;
    if (this.#activeCts !== null) {
      const cts = this.#activeCts;
      this.#activeCts = null;
      cts.cancel();
      cts.dispose();
    }
  }
}

// ---------------------------------------------------------------------------
// 10. Rename Symbol Controller
// ---------------------------------------------------------------------------

/**
 * Immutable UI state snapshot for the inline symbol rename input widget.
 */
export interface RenameWidgetState {
  /** Whether the rename input box is currently visible. */
  readonly visible: boolean;
  /** Document anchor position where rename was started, or `null`. */
  readonly position: Position | null;
  /** Document range of the symbol being renamed, or `null`. */
  readonly range: Range | null;
  /** Current text value inside the rename input box. */
  readonly currentName: string;
  /** Validation or provider rejection message, or `null` when clear. */
  readonly errorMessage: string | null;
}

/**
 * Outcome returned by {@link RenameController.commit}.
 */
export interface RenameCommitResult {
  /** `true` if at least one rename edit was applied. */
  readonly applied: boolean;
  /** Total number of text edits applied across all affected models. */
  readonly editCount: number;
  /** Error or provider rejection message when commit failed, or `null`. */
  readonly errorMessage: string | null;
}

const EMPTY_RENAME_STATE: RenameWidgetState = {
  visible: false,
  position: null,
  range: null,
  currentName: "",
  errorMessage: null,
};

/**
 * Interactive symbol rename controller handling rename location resolution
 * (with word fallback and rejection messages), input updates, and multi-file
 * workspace edit commits.
 */
export class RenameController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #languages: LanguageRegistry;
  readonly #models?: ModelRegistry;
  readonly #onDidChangeState = new EventSignal<RenameWidgetState>();

  #activeCts: CancellationTokenSource | null = null;
  #requestSeq = 0;
  #state: RenameWidgetState = EMPTY_RENAME_STATE;
  #readOnly = false;
  #disposed = false;

  /**
   * Event fired whenever the rename widget opens, updates, errors, or closes.
   */
  readonly onDidChangeState: IEvent<RenameWidgetState> =
    this.#onDidChangeState.event;

  /**
   * Creates a {@link RenameController} bound to `model`, `languages`, and an
   * optional {@link ModelRegistry} for multi-file rename edits.
   */
  constructor(
    model: ITextModel,
    languages: LanguageRegistry,
    models?: ModelRegistry,
  ) {
    this.#model = model;
    this.#languages = languages;
    this.#models = models;
  }

  /** Cancels pending edits when this editor becomes read-only. */
  setReadOnly(value: boolean): void {
    if (this.#disposed || this.#readOnly === value) return;
    this.#readOnly = value;
    if (!value) return;
    this.cancel();
  }

  /**
   * Prepares a symbol rename session at `position`, querying
   * {@link LanguageRegistry.resolveRenameLocation}, handling any
   * `rejectReason`, and falling back to {@link ITextModel.getWordAtPosition}.
   */
  async startRename(position: IPosition): Promise<RenameWidgetState> {
    if (this.#disposed || this.#readOnly || this.#model.isDisposed()) {
      return this.getState();
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const pos = this.#model.validatePosition(position);
    const resolved = await this.#languages.resolveRenameLocation(
      this.#model,
      pos,
      cts.token,
    );

    if (this.#activeCts === cts) {
      this.#activeCts = null;
    }
    cts.dispose();

    if (
      this.#disposed ||
      this.#model.isDisposed() ||
      cts.token.isCancellationRequested ||
      seq !== this.#requestSeq
    ) {
      return this.getState();
    }

    if (resolved !== null) {
      const rejectReason = extractRejectReason(resolved);
      if (rejectReason !== null) {
        this.#state = {
          visible: false,
          position: null,
          range: null,
          currentName: "",
          errorMessage: rejectReason,
        };
        this.#onDidChangeState.fire(this.getState());
        return this.getState();
      }

      const validRange = this.#model.validateRange(resolved.range);
      this.#state = {
        visible: true,
        position: pos,
        range: validRange,
        currentName: resolved.text,
        errorMessage: null,
      };
      this.#onDidChangeState.fire(this.getState());
      return this.getState();
    }

    const word = this.#model.getWordAtPosition(pos);
    if (word === null) {
      this.#state = {
        visible: false,
        position: null,
        range: null,
        currentName: "",
        errorMessage: "No renameable symbol at cursor.",
      };
      this.#onDidChangeState.fire(this.getState());
      return this.getState();
    }

    this.#state = {
      visible: true,
      position: pos,
      range: new Range(
        pos.lineNumber,
        word.startColumn,
        pos.lineNumber,
        word.endColumn,
      ),
      currentName: word.word,
      errorMessage: null,
    };
    this.#onDidChangeState.fire(this.getState());
    return this.getState();
  }

  /**
   * Updates the pending new symbol name inside the active rename input box.
   */
  setInputValue(newName: string): void {
    if (this.#disposed || !this.#state.visible) return;
    this.#state = {
      ...this.#state,
      currentName: newName,
      errorMessage: null,
    };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Requests rename edits from registered {@link RenameProvider}s for the
   * current input value and applies them across models via workspace edits.
   */
  async commit(): Promise<RenameCommitResult> {
    if (
      this.#disposed ||
      this.#model.isDisposed() ||
      !this.#state.visible ||
      this.#state.position === null
    ) {
      return {
        applied: false,
        editCount: 0,
        errorMessage: "Rename is not active.",
      };
    }

    const newName = this.#state.currentName;
    if (newName.trim().length === 0) {
      const errorMessage = "New name cannot be empty.";
      this.#state = { ...this.#state, errorMessage };
      this.#onDidChangeState.fire(this.getState());
      return { applied: false, editCount: 0, errorMessage };
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;
    const pos = this.#state.position;

    const edit = await this.#languages.provideRenameEdits(
      this.#model,
      pos,
      newName,
      cts.token,
    );

    if (this.#activeCts === cts) {
      this.#activeCts = null;
    }
    cts.dispose();

    if (
      this.#disposed ||
      this.#model.isDisposed() ||
      cts.token.isCancellationRequested ||
      seq !== this.#requestSeq
    ) {
      return { applied: false, editCount: 0, errorMessage: null };
    }

    if (edit === null) {
      const errorMessage = "No rename edits provided.";
      this.#state = { ...this.#state, errorMessage };
      this.#onDidChangeState.fire(this.getState());
      return { applied: false, editCount: 0, errorMessage };
    }

    const rejectReason = extractRejectReason(edit);
    if (rejectReason !== null) {
      this.#state = { ...this.#state, errorMessage: rejectReason };
      this.#onDidChangeState.fire(this.getState());
      return { applied: false, editCount: 0, errorMessage: rejectReason };
    }

    const editCount = applyWorkspaceEditInternal(
      edit,
      this.#models,
      this.#model,
    );
    this.#state = EMPTY_RENAME_STATE;
    this.#onDidChangeState.fire(this.getState());
    return { applied: editCount > 0, editCount, errorMessage: null };
  }

  /**
   * Cancels any active rename session or in-flight request and hides the
   * rename input widget.
   */
  cancel(): void {
    this.#cancelInFlight();
    const hadState = this.#state.visible || this.#state.errorMessage !== null;
    this.#state = EMPTY_RENAME_STATE;
    if (hadState && !this.#disposed) {
      this.#onDidChangeState.fire(this.getState());
    }
  }

  /**
   * Returns a snapshot of the current {@link RenameWidgetState}.
   */
  getState(): RenameWidgetState {
    return { ...this.#state };
  }

  /**
   * Cancels pending requests and disposes internal listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelInFlight();
    this.#state = EMPTY_RENAME_STATE;
    this.#onDidChangeState.dispose();
  }

  #cancelInFlight(): void {
    this.#requestSeq++;
    if (this.#activeCts !== null) {
      const cts = this.#activeCts;
      this.#activeCts = null;
      cts.cancel();
      cts.dispose();
    }
  }
}

// ---------------------------------------------------------------------------
// 11. Command Palette Controller
// ---------------------------------------------------------------------------

/**
 * Immutable UI state snapshot for the quick-open command palette widget.
 */
export interface CommandPaletteWidgetState {
  /** Whether the command palette overlay is currently open. */
  readonly visible: boolean;
  /** Active filter query typed into the palette input. */
  readonly query: string;
  /** Scored and sorted {@link CommandPaletteItem}s matching {@link query}. */
  readonly items: readonly CommandPaletteItem[];
  /** Zero-based index of the highlighted item, or `-1` when empty. */
  readonly selectedIndex: number;
}

const EMPTY_PALETTE_STATE: CommandPaletteWidgetState = {
  visible: false,
  query: "",
  items: [],
  selectedIndex: -1,
};

/**
 * Interactive UI controller wrapping {@link CommandPaletteModel} with open/close
 * lifecycle, live query filtering, wrap-around keyboard navigation, and action
 * execution.
 */
export class CommandPaletteController implements EditorDisposable {
  readonly #paletteModel: CommandPaletteModel;
  readonly #onDidChangeState = new EventSignal<CommandPaletteWidgetState>();

  #state: CommandPaletteWidgetState = EMPTY_PALETTE_STATE;
  #disposed = false;

  /**
   * Event fired whenever the command palette opens, filters, navigates, or
   * closes.
   */
  readonly onDidChangeState: IEvent<CommandPaletteWidgetState> =
    this.#onDidChangeState.event;

  /**
   * Creates a {@link CommandPaletteController} backed by `paletteModel`.
   */
  constructor(paletteModel: CommandPaletteModel) {
    this.#paletteModel = paletteModel;
  }

  /**
   * Opens the command palette populated with actions matching `initialQuery`.
   */
  open(initialQuery = ""): void {
    if (this.#disposed) return;
    const items = this.#paletteModel.filter(initialQuery);
    this.#state = {
      visible: true,
      query: initialQuery,
      items,
      selectedIndex: items.length > 0 ? 0 : -1,
    };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Closes the command palette and resets its query and item list.
   */
  close(): void {
    if (this.#disposed || !this.#state.visible) return;
    this.#state = EMPTY_PALETTE_STATE;
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Updates the active filter query and refreshes scored palette items.
   */
  setQuery(query: string): void {
    if (this.#disposed || !this.#state.visible) return;
    const items = this.#paletteModel.filter(query);
    this.#state = {
      visible: true,
      query,
      items,
      selectedIndex: items.length > 0 ? 0 : -1,
    };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Moves selection to the next palette item, wrapping to the top.
   */
  selectNext(): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.items.length === 0
    ) {
      return;
    }
    const nextIdx = (this.#state.selectedIndex + 1) % this.#state.items.length;
    this.#state = { ...this.#state, selectedIndex: nextIdx };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Moves selection to the previous palette item, wrapping to the bottom.
   */
  selectPrev(): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.items.length === 0
    ) {
      return;
    }
    const len = this.#state.items.length;
    const prevIdx = (this.#state.selectedIndex - 1 + len) % len;
    this.#state = { ...this.#state, selectedIndex: prevIdx };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Closes the palette and executes the currently highlighted action,
   * returning `true` when an action was invoked.
   */
  async acceptSelected(): Promise<boolean> {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.selectedIndex < 0 ||
      this.#state.selectedIndex >= this.#state.items.length
    ) {
      return false;
    }

    const selected = this.#state.items[this.#state.selectedIndex];
    this.close();
    await Promise.resolve(this.#paletteModel.execute(selected.id));
    return true;
  }

  /**
   * Returns a snapshot of the current {@link CommandPaletteWidgetState}.
   */
  getState(): CommandPaletteWidgetState {
    return {
      ...this.#state,
      items: [...this.#state.items],
    };
  }

  /**
   * Closes the palette and disposes internal event listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#state = EMPTY_PALETTE_STATE;
    this.#onDidChangeState.dispose();
  }
}
