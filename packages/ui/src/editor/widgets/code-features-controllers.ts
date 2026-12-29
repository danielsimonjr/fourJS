/**
 * Interactive code feature widget controllers (`CodeActionController`,
 * `CodeLensController`, `InlayHintsController`) for the `@fourjs/ui` code
 * editor subsystem.
 */

import type { CommandRegistry } from "../interaction/keybindings.js";
import type { LanguageRegistry } from "../language/language-registry.js";
import {
  CodeActionTriggerType,
  InlayHintKind,
  type CodeAction,
  type CodeActionContext,
  type CodeLens,
  type InlayHint,
} from "../language/provider-types.js";
import type {
  IEditorDecorationsCollection,
  IModelDeltaDecoration,
  InjectedTextOptions,
} from "../model/decorations.js";
import type { MarkerService } from "../model/markers.js";
import type { ModelRegistry } from "../model/model-registry.js";
import { Range, type IRange } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  CancellationTokenSource,
  EventSignal,
  TrackedRangeStickiness,
  type EditorDisposable,
  type IEvent,
  type IMarkdownString,
} from "../model/uri-events.js";
import {
  applyWorkspaceEditInternal,
  extractInlayHintText,
  matchesCodeActionKind,
  type ViewZoneManager,
} from "./widget-managers.js";

/** CSS class name applied to type inlay hint decorations. */
const INLAY_HINT_TYPE_CLASS = "four-editor-inlay-hint-type";

/** CSS class name applied to parameter inlay hint decorations. */
const INLAY_HINT_PARAMETER_CLASS = "four-editor-inlay-hint-parameter";

// ---------------------------------------------------------------------------
// 6. Code Action Controller
// ---------------------------------------------------------------------------

/**
 * Immutable UI state snapshot for the quick-fix lightbulb and code action
 * menu widget.
 */
export interface CodeActionWidgetState {
  /** Whether the code action picker menu is currently open. */
  readonly visible: boolean;
  /** Whether at least one code action is available at {@link range}. */
  readonly lightbulbVisible: boolean;
  /** Validated target range for the current actions, or `null`. */
  readonly range: Range | null;
  /** Available code actions at {@link range}. */
  readonly actions: readonly CodeAction[];
  /** Zero-based index of the highlighted action, or `-1` when empty. */
  readonly selectedIndex: number;
}

const EMPTY_CODE_ACTION_STATE: CodeActionWidgetState = {
  visible: false,
  lightbulbVisible: false,
  range: null,
  actions: [],
  selectedIndex: -1,
};

function chooseInitialCodeActionIndex(actions: readonly CodeAction[]): number {
  if (actions.length === 0) return -1;
  for (let i = 0; i < actions.length; i++) {
    if (actions[i].isPreferred && !actions[i].disabled) {
      return i;
    }
  }
  for (let i = 0; i < actions.length; i++) {
    if (!actions[i].disabled) {
      return i;
    }
  }
  return 0;
}

/**
 * Interactive quick-fix and refactoring controller aggregating intersecting
 * diagnostics from {@link MarkerService}, querying code action providers,
 * managing lightbulb/menu state, and applying workspace edits and commands.
 */
export class CodeActionController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #languages: LanguageRegistry;
  readonly #markers?: MarkerService;
  readonly #models?: ModelRegistry;
  readonly #commands?: CommandRegistry;
  readonly #onDidChangeState = new EventSignal<CodeActionWidgetState>();

  #activeCts: CancellationTokenSource | null = null;
  #requestSeq = 0;
  #state: CodeActionWidgetState = EMPTY_CODE_ACTION_STATE;
  #readOnly = false;
  #disposed = false;

  /**
   * Event fired whenever code action availability, menu visibility, or active
   * selection changes.
   */
  readonly onDidChangeState: IEvent<CodeActionWidgetState> =
    this.#onDidChangeState.event;

  /**
   * Creates a {@link CodeActionController} bound to `model`, `languages`, and
   * optional marker, model, and command services.
   */
  constructor(
    model: ITextModel,
    languages: LanguageRegistry,
    markers?: MarkerService,
    models?: ModelRegistry,
    commands?: CommandRegistry,
  ) {
    this.#model = model;
    this.#languages = languages;
    this.#markers = markers;
    this.#models = models;
    this.#commands = commands;
  }

  /** Cancels pending edits when this editor becomes read-only. */
  setReadOnly(value: boolean): void {
    if (this.#disposed || this.#readOnly === value) return;
    this.#readOnly = value;
    if (!value) return;
    this.#cancelInFlight();
    this.#state = EMPTY_CODE_ACTION_STATE;
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Refreshes available code actions for `range`, collecting overlapping
   * diagnostic markers and setting `lightbulbVisible` when actions exist.
   */
  async refresh(
    range: IRange,
    trigger: CodeActionTriggerType = CodeActionTriggerType.Auto,
    only?: string,
  ): Promise<CodeActionWidgetState> {
    if (this.#disposed || this.#readOnly || this.#model.isDisposed()) {
      return this.getState();
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const validRange = this.#model.validateRange(range);
    const overlappingMarkers =
      this.#markers
        ?.getModelMarkers({ resource: this.#model.uri })
        .filter((marker) =>
          Range.areIntersectingOrTouching(marker, validRange),
        ) ?? [];

    const context: CodeActionContext = {
      markers: overlappingMarkers,
      trigger,
      ...(only !== undefined ? { only } : {}),
    };

    const rawActions = await this.#languages.provideCodeActions(
      this.#model,
      validRange,
      context,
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

    const actions = rawActions.filter((action) =>
      matchesCodeActionKind(action.kind, only),
    );
    const lightbulbVisible = actions.length > 0;
    const visible =
      trigger === CodeActionTriggerType.Invoke && actions.length > 0;

    this.#state = {
      visible,
      lightbulbVisible,
      range: validRange,
      actions,
      selectedIndex: chooseInitialCodeActionIndex(actions),
    };
    this.#onDidChangeState.fire(this.getState());
    return this.getState();
  }

  /**
   * Opens the code action picker menu when at least one action is available.
   */
  openMenu(): void {
    if (this.#disposed || this.#state.actions.length === 0) return;
    if (this.#state.visible) return;
    this.#state = { ...this.#state, visible: true };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Closes the code action picker menu while retaining lightbulb availability.
   */
  closeMenu(): void {
    if (this.#disposed || !this.#state.visible) return;
    this.#state = { ...this.#state, visible: false };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Moves selection to the next code action, wrapping around.
   */
  selectNext(): void {
    if (this.#disposed || this.#state.actions.length === 0) return;
    const nextIdx =
      (this.#state.selectedIndex + 1) % this.#state.actions.length;
    this.#state = { ...this.#state, selectedIndex: nextIdx };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Moves selection to the previous code action, wrapping around.
   */
  selectPrev(): void {
    if (this.#disposed || this.#state.actions.length === 0) return;
    const len = this.#state.actions.length;
    const prevIdx = (this.#state.selectedIndex - 1 + len) % len;
    this.#state = { ...this.#state, selectedIndex: prevIdx };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Resolves (if needed) and applies the code action at `index` (defaulting to
   * the currently selected action), applying its {@link CodeAction.edit} via
   * workspace edits and executing its {@link CodeAction.command} if present.
   */
  async applyAction(index?: number): Promise<boolean> {
    if (this.#disposed || this.#model.isDisposed()) return false;

    const request = this.#requestSeq;
    const targetIdx = index ?? this.#state.selectedIndex;
    if (targetIdx < 0 || targetIdx >= this.#state.actions.length) {
      return false;
    }

    let action = this.#state.actions[targetIdx];
    if (action.disabled) {
      return false;
    }

    if (!action.edit && !action.command) {
      const providers = this.#languages.getCodeActionProviders(
        this.#model.getLanguageId(),
      );
      const cts = new CancellationTokenSource();
      try {
        for (let i = 0; i < providers.length; i++) {
          const provider = providers[i];
          if (!provider.resolveCodeAction) continue;
          const resolved = await provider.resolveCodeAction(action, cts.token);
          if (
            this.#disposed ||
            cts.token.isCancellationRequested ||
            request !== this.#requestSeq
          ) {
            return false;
          }
          if (resolved) {
            action = resolved;
            break;
          }
        }
      } finally {
        cts.dispose();
      }
    }

    let didApply = false;

    if (action.edit) {
      const appliedCount = applyWorkspaceEditInternal(
        action.edit,
        this.#models,
        this.#model,
      );
      if (appliedCount > 0) {
        didApply = true;
      }
    }

    if (
      action.command &&
      this.#commands &&
      this.#commands.hasCommand(action.command.id)
    ) {
      const args = action.command.arguments ?? [];
      await Promise.resolve(
        this.#commands.executeCommand(action.command.id, ...args),
      );
      didApply = true;
    }

    if (this.#state.visible && !this.#disposed) {
      this.#state = { ...this.#state, visible: false };
      this.#onDidChangeState.fire(this.getState());
    }

    return didApply;
  }

  /**
   * Returns a snapshot of the current {@link CodeActionWidgetState}.
   */
  getState(): CodeActionWidgetState {
    return {
      ...this.#state,
      actions: [...this.#state.actions],
    };
  }

  /**
   * Cancels pending requests and disposes internal listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelInFlight();
    this.#state = EMPTY_CODE_ACTION_STATE;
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
// 7. CodeLens Controller
// ---------------------------------------------------------------------------

/**
 * Interactive CodeLens controller querying and resolving document code lenses,
 * projecting inline view zones above target lines, and invoking lens commands.
 */
export class CodeLensController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #languages: LanguageRegistry;
  readonly #viewZones?: ViewZoneManager;
  readonly #commands?: CommandRegistry;
  readonly #onDidChangeLenses = new EventSignal<readonly CodeLens[]>();

  #lenses: CodeLens[] = [];
  #zoneIds: string[] = [];
  #activeCts: CancellationTokenSource | null = null;
  #requestSeq = 0;
  #disposed = false;

  /**
   * Event fired whenever the resolved code lenses list changes.
   */
  readonly onDidChangeLenses: IEvent<readonly CodeLens[]> =
    this.#onDidChangeLenses.event;

  /**
   * Creates a {@link CodeLensController} bound to `model`, `languages`, and
   * optional view zone and command services.
   */
  constructor(
    model: ITextModel,
    languages: LanguageRegistry,
    viewZones?: ViewZoneManager,
    commands?: CommandRegistry,
  ) {
    this.#model = model;
    this.#languages = languages;
    this.#viewZones = viewZones;
    this.#commands = commands;
  }

  /**
   * Queries registered {@link CodeLensProvider}s, resolves unresolved lenses,
   * updates view zones above target lines (`afterLineNumber = Math.max(0, startLineNumber - 1)`),
   * and emits {@link onDidChangeLenses}.
   */
  async refresh(): Promise<readonly CodeLens[]> {
    if (this.#disposed || this.#model.isDisposed()) {
      return this.getLenses();
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const resolvedLenses: CodeLens[] = [];

    try {
      const rawLenses = await this.#languages.provideCodeLenses(
        this.#model,
        cts.token,
      );

      if (
        this.#disposed ||
        this.#model.isDisposed() ||
        cts.token.isCancellationRequested ||
        seq !== this.#requestSeq
      ) {
        return this.getLenses();
      }

      const providers = this.#languages.getCodeLensProviders(
        this.#model.getLanguageId(),
      );

      for (let i = 0; i < rawLenses.length; i++) {
        let lens = rawLenses[i];
        if (!lens.command) {
          for (let p = 0; p < providers.length; p++) {
            const provider = providers[p];
            if (!provider.resolveCodeLens) continue;
            const resolved = await provider.resolveCodeLens(
              this.#model,
              lens,
              cts.token,
            );
            if (
              this.#disposed ||
              this.#model.isDisposed() ||
              cts.token.isCancellationRequested ||
              seq !== this.#requestSeq
            ) {
              return this.getLenses();
            }
            if (resolved) {
              lens = resolved;
              break;
            }
          }
        }
        resolvedLenses.push(lens);
      }
    } finally {
      if (this.#activeCts === cts) {
        this.#activeCts = null;
      }
      cts.dispose();
    }

    this.#lenses = resolvedLenses;
    this.#syncViewZones();
    this.#onDidChangeLenses.fire(this.getLenses());
    return this.getLenses();
  }

  /**
   * Returns a snapshot array of the current code lenses.
   */
  getLenses(): readonly CodeLens[] {
    return [...this.#lenses];
  }

  /**
   * Invokes the command attached to `lens` via the configured
   * {@link CommandRegistry}, returning `true` if executed.
   */
  invokeLens(lens: CodeLens): boolean {
    if (
      this.#disposed ||
      !lens.command ||
      !this.#commands ||
      !this.#commands.hasCommand(lens.command.id)
    ) {
      return false;
    }
    const args = lens.command.arguments ?? [];
    this.#commands.executeCommand(lens.command.id, ...args);
    return true;
  }

  /**
   * Clears all code lenses and removes all managed view zones.
   */
  clear(): void {
    this.#cancelInFlight();
    const hadLenses = this.#lenses.length > 0;
    this.#lenses = [];
    this.#removeViewZones();
    if (hadLenses && !this.#disposed) {
      this.#onDidChangeLenses.fire([]);
    }
  }

  /**
   * Clears code lenses, removes view zones, and disposes internal listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelInFlight();
    this.#lenses = [];
    this.#removeViewZones();
    this.#onDidChangeLenses.dispose();
  }

  #syncViewZones(): void {
    if (!this.#viewZones) return;

    const byLine = new Map<number, CodeLens[]>();
    for (let i = 0; i < this.#lenses.length; i++) {
      const lens = this.#lenses[i];
      const afterLineNumber = Math.max(0, lens.range.startLineNumber - 1);
      let group = byLine.get(afterLineNumber);
      if (!group) {
        group = [];
        byLine.set(afterLineNumber, group);
      }
      group.push(lens);
    }

    const oldIds = this.#zoneIds;
    const nextIds: string[] = [];

    this.#viewZones.changeViewZones((accessor) => {
      for (let i = 0; i < oldIds.length; i++) {
        accessor.removeZone(oldIds[i]);
      }
      for (const [afterLineNumber, lenses] of byLine) {
        const id = accessor.addZone({
          afterLineNumber,
          heightInLines: 1,
          suppressMouseDown: true,
          domNode: { type: "codelens", lenses },
        });
        nextIds.push(id);
      }
    });

    this.#zoneIds = nextIds;
  }

  #removeViewZones(): void {
    if (!this.#viewZones || this.#zoneIds.length === 0) {
      this.#zoneIds = [];
      return;
    }
    const oldIds = this.#zoneIds;
    this.#zoneIds = [];
    this.#viewZones.changeViewZones((accessor) => {
      for (let i = 0; i < oldIds.length; i++) {
        accessor.removeZone(oldIds[i]);
      }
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
// 8. Inlay Hints Controller
// ---------------------------------------------------------------------------

/**
 * Interactive inlay hints controller querying registered
 * {@link InlayHintsProvider}s for a range and projecting type and parameter
 * hints onto the model via injected-text decorations.
 */
export class InlayHintsController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #languages: LanguageRegistry;
  readonly #decorations: IEditorDecorationsCollection;
  readonly #onDidChangeHints = new EventSignal<readonly InlayHint[]>();

  #hints: InlayHint[] = [];
  #activeCts: CancellationTokenSource | null = null;
  #requestSeq = 0;
  #disposed = false;

  /**
   * Event fired whenever the projected inlay hints list changes.
   */
  readonly onDidChangeHints: IEvent<readonly InlayHint[]> =
    this.#onDidChangeHints.event;

  /**
   * Creates an {@link InlayHintsController} bound to `model` and `languages`.
   */
  constructor(model: ITextModel, languages: LanguageRegistry) {
    this.#model = model;
    this.#languages = languages;
    this.#decorations = model.createDecorationsCollection([]);
  }

  /**
   * Queries inlay hints within `range`, projects them onto `model` using
   * `before` (parameter) / `after` (type) {@link InjectedTextOptions}, and
   * emits {@link onDidChangeHints}.
   */
  async refresh(range: IRange): Promise<readonly InlayHint[]> {
    if (this.#disposed || this.#model.isDisposed()) {
      return this.getHints();
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const validRange = this.#model.validateRange(range);
    const rawHints = await this.#languages.provideInlayHints(
      this.#model,
      validRange,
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
      return this.getHints();
    }

    this.#hints = [...rawHints];
    const deltas: IModelDeltaDecoration[] = this.#hints.map((hint) => {
      const pos = this.#model.validatePosition(hint.position);
      const isParameter = hint.kind === InlayHintKind.Parameter;
      const injected: InjectedTextOptions = {
        content: extractInlayHintText(hint),
        inlineClassName: isParameter
          ? INLAY_HINT_PARAMETER_CLASS
          : INLAY_HINT_TYPE_CLASS,
        attachedData: hint,
        cursorStops: "none",
      };

      const hoverMessage: IMarkdownString | undefined =
        hint.tooltip === undefined
          ? undefined
          : typeof hint.tooltip === "string"
            ? { value: hint.tooltip }
            : hint.tooltip;

      return {
        range: Range.fromPositions(pos, pos),
        options: {
          ...(isParameter ? { before: injected } : { after: injected }),
          ...(hoverMessage !== undefined ? { hoverMessage } : {}),
          stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          showIfCollapsed: true,
          description: "inlay-hint",
        },
      };
    });

    this.#decorations.set(deltas);
    this.#onDidChangeHints.fire(this.getHints());
    return this.getHints();
  }

  /**
   * Returns a snapshot array of currently active inlay hints.
   */
  getHints(): readonly InlayHint[] {
    return [...this.#hints];
  }

  /**
   * Removes all projected inlay hint decorations and clears cached hints.
   */
  clear(): void {
    this.#cancelInFlight();
    const hadHints = this.#hints.length > 0;
    this.#hints = [];
    if (!this.#model.isDisposed()) {
      this.#decorations.clear();
    }
    if (hadHints && !this.#disposed) {
      this.#onDidChangeHints.fire([]);
    }
  }

  /**
   * Clears projected inlay hints and disposes internal listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelInFlight();
    this.#hints = [];
    if (!this.#model.isDisposed()) {
      this.#decorations.clear();
    }
    this.#onDidChangeHints.dispose();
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
