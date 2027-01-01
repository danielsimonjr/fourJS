/**
 * Interactive IntelliSense widget controllers (`SuggestController`,
 * `HoverController`, `SignatureHelpController`) for the `@fourjs/ui` code
 * editor subsystem.
 */

import type { TextEdit } from "../language/language-config.js";
import type { LanguageRegistry } from "../language/language-registry.js";
import {
  CompletionItemInsertTextRule,
  CompletionTriggerKind,
  SignatureHelpTriggerKind,
  type CompletionContext,
  type CompletionItem,
  type CompletionList,
  type SignatureHelp,
  type SignatureHelpContext,
  type SignatureHelpResult,
} from "../language/provider-types.js";
import type { SnippetController } from "../language/snippets.js";
import type { MarkerService } from "../model/markers.js";
import {
  Range,
  Selection,
  type IPosition,
  type Position,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  CancellationTokenSource,
  EventSignal,
  type EditorDisposable,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IMarkdownString,
} from "../model/uri-events.js";
import {
  clampActiveParameter,
  compareStringsDeterministic,
  formatMarkerMarkdown,
  fuzzyMatch,
  getCompletionLabelText,
  isCompletionItemRanges,
  shiftPositionAfterTextEdit,
} from "./widget-managers.js";

// ---------------------------------------------------------------------------
// 3. Suggest Controller
// ---------------------------------------------------------------------------

/**
 * Scored and filtered autocomplete suggestion entry displayed by
 * {@link SuggestController}.
 */
export interface SuggestItemModel {
  /** Underlying {@link CompletionItem} from the language provider. */
  readonly item: CompletionItem;
  /** Plain display label extracted from {@link CompletionItem.label}. */
  readonly label: string;
  /** Deterministic relevance score (higher ranks earlier). */
  readonly score: number;
  /** Zero-based matched character indices within {@link label} for highlighting. */
  readonly matchIndices: readonly number[];
}

/**
 * Immutable UI state snapshot for the autocomplete suggest popup widget.
 */
export interface SuggestWidgetState {
  /** Whether the suggest popup is currently visible. */
  readonly visible: boolean;
  /** Document anchor position where completion was triggered, or `null`. */
  readonly position: Position | null;
  /** Filtered and sorted completion items. */
  readonly items: readonly SuggestItemModel[];
  /** Zero-based index of the highlighted item, or `-1` when empty. */
  readonly selectedIndex: number;
  /** Whether any contributing provider reported an incomplete completion list. */
  readonly isIncomplete: boolean;
  /** Active prefix string used to filter and score {@link items}. */
  readonly filterPrefix: string;
}

/**
 * Result returned by {@link SuggestController.acceptSelected}.
 */
export interface SuggestAcceptResult {
  /** `true` if a completion item was inserted into the model. */
  readonly inserted: boolean;
  /** Resulting post-insertion cursor selections. */
  readonly selections: readonly Selection[];
}

const EMPTY_SUGGEST_STATE: SuggestWidgetState = {
  visible: false,
  position: null,
  items: [],
  selectedIndex: -1,
  isIncomplete: false,
  filterPrefix: "",
};

function scoreAndSortSuggestions(
  rawItems: readonly CompletionItem[],
  prefix: string,
): SuggestItemModel[] {
  const scored: SuggestItemModel[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    const label = getCompletionLabelText(item.label);
    const filterTarget = item.filterText ?? label;
    const match = fuzzyMatch(prefix, filterTarget);
    if (match === null) continue;

    let matchIndices: readonly number[] = match.indices;
    if (filterTarget !== label && prefix.length > 0) {
      const labelMatch = fuzzyMatch(prefix, label);
      matchIndices = labelMatch ? labelMatch.indices : [];
    }

    scored.push({
      item,
      label,
      score: match.score,
      matchIndices,
    });
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) {
      return b.score - a.score;
    }
    const sortA = a.item.sortText ?? a.label;
    const sortB = b.item.sortText ?? b.label;
    const sortCmp = compareStringsDeterministic(sortA, sortB);
    if (sortCmp !== 0) {
      return sortCmp;
    }
    return compareStringsDeterministic(a.label, b.label);
  });

  return scored;
}

function chooseInitialSuggestIndex(items: readonly SuggestItemModel[]): number {
  if (items.length === 0) return -1;
  for (let i = 0; i < items.length; i++) {
    if (items[i].item.preselect) {
      return i;
    }
  }
  return 0;
}

/**
 * Interactive autocomplete suggestion controller querying registered
 * completion providers, scoring and filtering items deterministically, lazily
 * resolving selected item details, and inserting plain or snippet completions
 * along with any additional text edits.
 */
export class SuggestController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #languages: LanguageRegistry;
  readonly #snippets?: SnippetController;
  readonly #onDidChangeState = new EventSignal<SuggestWidgetState>();

  #allItems: CompletionItem[] = [];
  #activeList: CompletionList | null = null;
  #activeCts: CancellationTokenSource | null = null;
  #requestSeq = 0;
  #state: SuggestWidgetState = EMPTY_SUGGEST_STATE;
  #readOnly = false;
  #disposed = false;

  /**
   * Event fired whenever the suggest widget visibility, items, filter, or
   * active selection changes.
   */
  readonly onDidChangeState: IEvent<SuggestWidgetState> =
    this.#onDidChangeState.event;

  /**
   * Creates a {@link SuggestController} bound to `model`, `languages`, and an
   * optional {@link SnippetController} for snippet-rule completions.
   */
  constructor(
    model: ITextModel,
    languages: LanguageRegistry,
    snippets?: SnippetController,
  ) {
    this.#model = model;
    this.#languages = languages;
    this.#snippets = snippets;
  }

  /** Cancels pending edits when this editor becomes read-only. */
  setReadOnly(value: boolean): void {
    if (this.#disposed || this.#readOnly === value) return;
    this.#readOnly = value;
    if (!value) return;
    this.cancel();
  }

  /**
   * Triggers completion providers at `position`, cancelling any in-flight
   * completion request, and updates widget state with scored and sorted items.
   */
  async trigger(
    position: IPosition,
    context?: Partial<CompletionContext>,
  ): Promise<SuggestWidgetState> {
    if (this.#disposed || this.#readOnly || this.#model.isDisposed()) {
      return this.getState();
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const pos = this.#model.validatePosition(position);
    const wordUntil = this.#model.getWordUntilPosition(pos);
    const filterPrefix = wordUntil.word;

    const fullContext: CompletionContext = {
      triggerKind: context?.triggerKind ?? CompletionTriggerKind.Invoke,
      ...(context?.triggerCharacter !== undefined
        ? { triggerCharacter: context.triggerCharacter }
        : {}),
    };

    const list = await this.#languages.provideCompletionItems(
      this.#model,
      pos,
      fullContext,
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
      list.dispose?.();
      return this.getState();
    }

    this.#disposeActiveList();
    this.#activeList = list;
    this.#allItems = [...list.suggestions];

    const items = scoreAndSortSuggestions(this.#allItems, filterPrefix);
    const selectedIndex = chooseInitialSuggestIndex(items);

    this.#state = {
      visible: items.length > 0,
      position: pos,
      items,
      selectedIndex,
      isIncomplete: Boolean(list.incomplete),
      filterPrefix,
    };
    this.#onDidChangeState.fire(this.getState());
    return this.getState();
  }

  /**
   * Re-filters and re-scores the cached completion list against `prefix`.
   */
  filter(prefix: string): SuggestWidgetState {
    if (this.#disposed) {
      return this.getState();
    }

    const items = scoreAndSortSuggestions(this.#allItems, prefix);
    const selectedIndex = chooseInitialSuggestIndex(items);

    this.#state = {
      visible: items.length > 0 && this.#state.position !== null,
      position: this.#state.position,
      items,
      selectedIndex,
      isIncomplete: this.#state.isIncomplete,
      filterPrefix: prefix,
    };
    this.#onDidChangeState.fire(this.getState());
    return this.getState();
  }

  /**
   * Moves selection to the next suggestion item, wrapping to the top.
   */
  selectNext(): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.items.length === 0
    ) {
      return;
    }
    const nextIndex =
      (this.#state.selectedIndex + 1) % this.#state.items.length;
    this.#state = { ...this.#state, selectedIndex: nextIndex };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Moves selection to the previous suggestion item, wrapping to the bottom.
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
    const prevIndex = (this.#state.selectedIndex - 1 + len) % len;
    this.#state = { ...this.#state, selectedIndex: prevIndex };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Highlights the suggestion item at `index` if within bounds.
   */
  selectIndex(index: number): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      index < 0 ||
      index >= this.#state.items.length ||
      index === this.#state.selectedIndex
    ) {
      return;
    }
    this.#state = { ...this.#state, selectedIndex: index };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Lazily resolves supplemental fields (such as documentation or additional
   * edits) for the currently selected suggestion via registered completion
   * providers.
   */
  async resolveSelected(): Promise<CompletionItem | null> {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.selectedIndex < 0 ||
      this.#state.selectedIndex >= this.#state.items.length
    ) {
      return null;
    }

    const selectedEntry = this.#state.items[this.#state.selectedIndex];
    const originalItem = selectedEntry.item;
    const providers = this.#languages.getCompletionItemProviders(
      this.#model.getLanguageId(),
    );

    const cts = new CancellationTokenSource();
    let resolved: CompletionItem | null = null;

    try {
      for (let i = 0; i < providers.length; i++) {
        const provider = providers[i];
        if (!provider.resolveCompletionItem) continue;
        const candidate = await provider.resolveCompletionItem(
          originalItem,
          cts.token,
        );
        if (this.#disposed || cts.token.isCancellationRequested) {
          return null;
        }
        if (candidate) {
          resolved = candidate;
          break;
        }
      }
    } finally {
      cts.dispose();
    }

    if (resolved === null) {
      return originalItem;
    }

    const allIdx = this.#allItems.indexOf(originalItem);
    if (allIdx !== -1) {
      this.#allItems[allIdx] = resolved;
    }

    const visibleIdx = this.#state.items.findIndex(
      (entry) => entry.item === originalItem,
    );
    if (visibleIdx !== -1) {
      const updatedItems = [...this.#state.items];
      updatedItems[visibleIdx] = {
        ...updatedItems[visibleIdx],
        item: resolved,
        label: getCompletionLabelText(resolved.label),
      };
      this.#state = { ...this.#state, items: updatedItems };
      this.#onDidChangeState.fire(this.getState());
    }

    return resolved;
  }

  /**
   * Accepts and inserts the currently selected completion item (expanding
   * snippet templates via {@link SnippetController} when
   * {@link CompletionItemInsertTextRule.InsertAsSnippet} is set and applying
   * any {@link CompletionItem.additionalTextEdits}), then closes the popup.
   */
  async acceptSelected(
    currentSelection?: Selection,
  ): Promise<SuggestAcceptResult> {
    if (
      this.#disposed ||
      this.#model.isDisposed() ||
      !this.#state.visible ||
      this.#state.selectedIndex < 0 ||
      this.#state.selectedIndex >= this.#state.items.length
    ) {
      return {
        inserted: false,
        selections: currentSelection ? [currentSelection] : [],
      };
    }

    const request = this.#requestSeq;
    const resolved = await this.resolveSelected();
    if (
      this.#disposed ||
      this.#model.isDisposed() ||
      !this.#state.visible ||
      request !== this.#requestSeq ||
      resolved === null
    ) {
      return {
        inserted: false,
        selections: currentSelection ? [currentSelection] : [],
      };
    }

    const item = resolved;
    const rawRange = isCompletionItemRanges(item.range)
      ? item.range.replace
      : item.range;
    let replaceRange = this.#model.validateRange(rawRange);
    const additionalEdits: readonly TextEdit[] = item.additionalTextEdits ?? [];
    const isSnippet =
      ((item.insertTextRules ?? CompletionItemInsertTextRule.None) &
        CompletionItemInsertTextRule.InsertAsSnippet) !==
      0;

    let selections: readonly Selection[];

    if (isSnippet && this.#snippets !== undefined) {
      if (additionalEdits.length > 0) {
        const validatedExtra = additionalEdits.map((e) => ({
          range: this.#model.validateRange(e.range),
          text: e.text,
        }));
        const extraOps: IIdentifiedSingleEditOperation[] = validatedExtra.map(
          (e) => ({
            range: e.range,
            text: e.text,
            forceMoveMarkers: true,
          }),
        );
        this.#model.pushEditOperations(
          currentSelection ? [currentSelection] : null,
          extraOps,
          () => null,
        );

        let nextStart = replaceRange.getStartPosition();
        let nextEnd = replaceRange.getEndPosition();
        const sortedExtra = [...validatedExtra].sort((a, b) =>
          Range.compareRangesUsingStarts(b.range, a.range),
        );
        for (let i = 0; i < sortedExtra.length; i++) {
          const extra = sortedExtra[i];
          nextStart = shiftPositionAfterTextEdit(
            nextStart,
            extra.range,
            extra.text,
          );
          nextEnd = shiftPositionAfterTextEdit(
            nextEnd,
            extra.range,
            extra.text,
          );
        }
        replaceRange = this.#model.validateRange(
          Range.fromPositions(nextStart, nextEnd),
        );
      }

      selections = this.#snippets.insertSnippet(
        this.#model,
        Selection.fromRange(replaceRange),
        item.insertText,
        {
          LINE_COMMENT:
            this.#languages.getLanguageConfiguration(
              this.#model.getLanguageId(),
            ).comments?.lineComment ?? "//",
          ...(currentSelection && {
            TM_SELECTED_TEXT: this.#model.getValueInRange(currentSelection),
          }),
        },
      );
    } else {
      const ops: IIdentifiedSingleEditOperation[] = [
        {
          range: replaceRange,
          text: item.insertText,
          forceMoveMarkers: true,
        },
        ...additionalEdits.map((e) => ({
          range: e.range,
          text: e.text,
          forceMoveMarkers: true,
        })),
      ];
      const computed = this.#model.pushEditOperations(
        currentSelection ? [currentSelection] : null,
        ops,
        (inverseOps) => {
          const endPos = inverseOps[0].range.getEndPosition();
          return [Selection.fromPositions(endPos, endPos)];
        },
      );
      selections = computed ?? [];
    }

    this.cancel();
    return { inserted: true, selections };
  }

  /**
   * Cancels any in-flight completion request and hides the suggest popup.
   */
  cancel(): void {
    this.#cancelInFlight();
    this.#disposeActiveList();
    const hadState =
      this.#state.visible ||
      this.#state.items.length > 0 ||
      this.#state.position !== null;
    this.#allItems = [];
    this.#state = EMPTY_SUGGEST_STATE;
    if (hadState && !this.#disposed) {
      this.#onDidChangeState.fire(this.getState());
    }
  }

  /**
   * Returns a snapshot of the current {@link SuggestWidgetState}.
   */
  getState(): SuggestWidgetState {
    return {
      ...this.#state,
      items: [...this.#state.items],
    };
  }

  /**
   * Cancels pending requests, releases provider lists, and disposes listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelInFlight();
    this.#disposeActiveList();
    this.#allItems = [];
    this.#state = EMPTY_SUGGEST_STATE;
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

  #disposeActiveList(): void {
    if (this.#activeList !== null) {
      const list = this.#activeList;
      this.#activeList = null;
      list.dispose?.();
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Hover Controller
// ---------------------------------------------------------------------------

/**
 * Immutable UI state snapshot for the contextual hover tooltip widget.
 */
export interface HoverWidgetState {
  /** Whether the hover widget is currently visible. */
  readonly visible: boolean;
  /** Combined highlighted source range covering diagnostics and hover providers, or `null`. */
  readonly range: Range | null;
  /** Ordered Markdown blocks displayed inside the hover tooltip. */
  readonly contents: readonly IMarkdownString[];
  /** Document anchor position where hover was requested, or `null`. */
  readonly position: Position | null;
}

const EMPTY_HOVER_STATE: HoverWidgetState = {
  visible: false,
  range: null,
  contents: [],
  position: null,
};

/**
 * Interactive hover tooltip controller aggregating diagnostic markers at the
 * hovered position together with all matching {@link HoverProvider} payloads
 * while cancelling stale async requests.
 */
export class HoverController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #languages: LanguageRegistry;
  readonly #markers?: MarkerService;
  readonly #onDidChangeState = new EventSignal<HoverWidgetState>();

  #activeCts: CancellationTokenSource | null = null;
  #requestSeq = 0;
  #state: HoverWidgetState = EMPTY_HOVER_STATE;
  #disposed = false;

  /**
   * Event fired whenever the hover widget visibility or contents change.
   */
  readonly onDidChangeState: IEvent<HoverWidgetState> =
    this.#onDidChangeState.event;

  /**
   * Creates a {@link HoverController} bound to `model`, `languages`, and an
   * optional {@link MarkerService} for diagnostic hover aggregation.
   */
  constructor(
    model: ITextModel,
    languages: LanguageRegistry,
    markers?: MarkerService,
  ) {
    this.#model = model;
    this.#languages = languages;
    this.#markers = markers;
  }

  /**
   * Queries diagnostic markers and hover providers at `position`, merges
   * Markdown blocks and source ranges, and updates hover widget state.
   */
  async showAtPosition(position: IPosition): Promise<HoverWidgetState> {
    if (this.#disposed || this.#model.isDisposed()) {
      return this.getState();
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const pos = this.#model.validatePosition(position);
    const markerHits =
      this.#markers?.getMarkersAtPosition(this.#model, pos) ?? [];

    const hovers = await this.#languages.provideHover(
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

    const contents: IMarkdownString[] = [];
    let combinedRange: Range | null = null;

    for (let i = 0; i < markerHits.length; i++) {
      const marker = markerHits[i];
      contents.push(formatMarkerMarkdown(marker));
      const markerRange = this.#model.validateRange(marker);
      combinedRange =
        combinedRange === null
          ? markerRange
          : Range.plusRange(combinedRange, markerRange);
    }

    for (let i = 0; i < hovers.length; i++) {
      const hover = hovers[i];
      for (let j = 0; j < hover.contents.length; j++) {
        const block = hover.contents[j];
        if (block.value.length > 0) {
          contents.push(block);
        }
      }
      if (hover.range) {
        const hoverRange = this.#model.validateRange(hover.range);
        combinedRange =
          combinedRange === null
            ? hoverRange
            : Range.plusRange(combinedRange, hoverRange);
      }
    }

    if (contents.length === 0) {
      const wasVisible = this.#state.visible;
      this.#state = EMPTY_HOVER_STATE;
      if (wasVisible) {
        this.#onDidChangeState.fire(this.getState());
      }
      return this.getState();
    }

    if (combinedRange === null) {
      const word = this.#model.getWordAtPosition(pos);
      combinedRange = word
        ? new Range(
            pos.lineNumber,
            word.startColumn,
            pos.lineNumber,
            word.endColumn,
          )
        : Range.fromPositions(pos, pos);
    }

    this.#state = {
      visible: true,
      range: combinedRange,
      contents,
      position: pos,
    };
    this.#onDidChangeState.fire(this.getState());
    return this.getState();
  }

  /**
   * Cancels any in-flight hover request and hides the hover tooltip.
   */
  hide(): void {
    this.#cancelInFlight();
    if (!this.#state.visible) return;
    this.#state = EMPTY_HOVER_STATE;
    if (!this.#disposed) {
      this.#onDidChangeState.fire(this.getState());
    }
  }

  /**
   * Returns a snapshot of the current {@link HoverWidgetState}.
   */
  getState(): HoverWidgetState {
    return {
      ...this.#state,
      contents: [...this.#state.contents],
    };
  }

  /**
   * Cancels pending requests and disposes internal listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelInFlight();
    this.#state = EMPTY_HOVER_STATE;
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
// 5. Signature Help Controller
// ---------------------------------------------------------------------------

/**
 * Immutable UI state snapshot for the callable signature help popup widget.
 */
export interface SignatureHelpWidgetState {
  /** Whether signature help is currently visible. */
  readonly visible: boolean;
  /** Active {@link SignatureHelp} payload from the provider, or `null`. */
  readonly help: SignatureHelp | null;
  /** Zero-based index of the active overload in `help.signatures`. */
  readonly activeSignature: number;
  /** Zero-based index of the active parameter in the active signature. */
  readonly activeParameter: number;
  /** Document anchor position where signature help was triggered, or `null`. */
  readonly position: Position | null;
}

const EMPTY_SIGNATURE_HELP_STATE: SignatureHelpWidgetState = {
  visible: false,
  help: null,
  activeSignature: 0,
  activeParameter: 0,
  position: null,
};

/**
 * Interactive signature help controller managing asynchronous provider queries,
 * cancellation, overload cycling, and result disposal.
 */
export class SignatureHelpController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #languages: LanguageRegistry;
  readonly #onDidChangeState = new EventSignal<SignatureHelpWidgetState>();

  #activeResult: SignatureHelpResult | null = null;
  #activeCts: CancellationTokenSource | null = null;
  #requestSeq = 0;
  #state: SignatureHelpWidgetState = EMPTY_SIGNATURE_HELP_STATE;
  #disposed = false;

  /**
   * Event fired whenever signature help visibility or active overload changes.
   */
  readonly onDidChangeState: IEvent<SignatureHelpWidgetState> =
    this.#onDidChangeState.event;

  /**
   * Creates a {@link SignatureHelpController} bound to `model` and `languages`.
   */
  constructor(model: ITextModel, languages: LanguageRegistry) {
    this.#model = model;
    this.#languages = languages;
  }

  /**
   * Triggers registered signature help providers at `position`, cancelling
   * any stale in-flight request, and updates widget state.
   */
  async trigger(
    position: IPosition,
    context?: Partial<SignatureHelpContext>,
  ): Promise<SignatureHelpWidgetState> {
    if (this.#disposed || this.#model.isDisposed()) {
      return this.getState();
    }

    this.#cancelInFlight();
    const seq = ++this.#requestSeq;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    const pos = this.#model.validatePosition(position);
    const activeHelp =
      context?.activeSignatureHelp ?? this.#state.help ?? undefined;
    const fullContext: SignatureHelpContext = {
      triggerKind: context?.triggerKind ?? SignatureHelpTriggerKind.Invoke,
      isRetrigger: context?.isRetrigger ?? this.#state.visible,
      ...(context?.triggerCharacter !== undefined
        ? { triggerCharacter: context.triggerCharacter }
        : {}),
      ...(activeHelp !== undefined ? { activeSignatureHelp: activeHelp } : {}),
    };

    const result = await this.#languages.provideSignatureHelp(
      this.#model,
      pos,
      fullContext,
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
      result?.dispose?.();
      return this.getState();
    }

    this.#disposeActiveResult();

    if (!result || result.value.signatures.length === 0) {
      result?.dispose?.();
      const wasVisible = this.#state.visible;
      this.#state = EMPTY_SIGNATURE_HELP_STATE;
      if (wasVisible) {
        this.#onDidChangeState.fire(this.getState());
      }
      return this.getState();
    }

    this.#activeResult = result;
    const help = result.value;
    const activeSignature = Math.max(
      0,
      Math.min(help.activeSignature, help.signatures.length - 1),
    );
    const activeParameter = clampActiveParameter(help, activeSignature);

    this.#state = {
      visible: true,
      help,
      activeSignature,
      activeParameter,
      position: pos,
    };
    this.#onDidChangeState.fire(this.getState());
    return this.getState();
  }

  /**
   * Advances to the next signature overload (wrapping to the first overload
   * when `cycle` is `true`, the default).
   */
  nextSignature(cycle = true): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.help === null ||
      this.#state.help.signatures.length <= 1
    ) {
      return;
    }

    const count = this.#state.help.signatures.length;
    let nextIdx = this.#state.activeSignature + 1;
    if (nextIdx >= count) {
      if (!cycle) return;
      nextIdx = 0;
    }

    this.#state = {
      ...this.#state,
      activeSignature: nextIdx,
      activeParameter: clampActiveParameter(this.#state.help, nextIdx),
    };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Moves to the previous signature overload (wrapping to the last overload
   * when `cycle` is `true`, the default).
   */
  prevSignature(cycle = true): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.help === null ||
      this.#state.help.signatures.length <= 1
    ) {
      return;
    }

    const count = this.#state.help.signatures.length;
    let prevIdx = this.#state.activeSignature - 1;
    if (prevIdx < 0) {
      if (!cycle) return;
      prevIdx = count - 1;
    }

    this.#state = {
      ...this.#state,
      activeSignature: prevIdx,
      activeParameter: clampActiveParameter(this.#state.help, prevIdx),
    };
    this.#onDidChangeState.fire(this.getState());
  }

  /**
   * Cancels any in-flight request, disposes the active provider result, and
   * hides signature help.
   */
  hide(): void {
    this.#cancelInFlight();
    this.#disposeActiveResult();
    if (!this.#state.visible) return;
    this.#state = EMPTY_SIGNATURE_HELP_STATE;
    if (!this.#disposed) {
      this.#onDidChangeState.fire(this.getState());
    }
  }

  /**
   * Returns a snapshot of the current {@link SignatureHelpWidgetState}.
   */
  getState(): SignatureHelpWidgetState {
    return { ...this.#state };
  }

  /**
   * Cancels pending requests, releases provider resources, and disposes
   * listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelInFlight();
    this.#disposeActiveResult();
    this.#state = EMPTY_SIGNATURE_HELP_STATE;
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

  #disposeActiveResult(): void {
    if (this.#activeResult !== null) {
      const res = this.#activeResult;
      this.#activeResult = null;
      res.dispose?.();
    }
  }
}
