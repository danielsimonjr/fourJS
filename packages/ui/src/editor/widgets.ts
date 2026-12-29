/**
 * Monaco-compatible editor widget managers (`ContentWidgetManager`,
 * `OverlayWidgetManager`, `ViewZoneManager`), workspace edit applicator
 * (`applyWorkspaceEdit`), and interactive language feature widget controllers
 * (`SuggestController`, `HoverController`, `SignatureHelpController`,
 * `CodeActionController`, `CodeLensController`, `InlayHintsController`,
 * `PeekController`, `RenameController`, `CommandPaletteController`) for the
 * `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Widget positioning
 * enums, view zone batching semantics, and interactive controller lifecycles
 * are designed to be compatible with the MIT-licensed Monaco Editor / VS Code
 * editor contribution architecture without relying on DOM library globals.
 */

import type { TextEdit } from "./brackets-indent.js";
import type {
  IEditorDecorationsCollection,
  IModelDeltaDecoration,
  InjectedTextOptions,
} from "./decorations.js";
import type {
  CommandPaletteItem,
  CommandPaletteModel,
  CommandRegistry,
} from "./keybindings.js";
import {
  CodeActionTriggerType,
  CompletionItemInsertTextRule,
  CompletionTriggerKind,
  InlayHintKind,
  SignatureHelpTriggerKind,
  type CodeAction,
  type CodeActionContext,
  type CodeLens,
  type CompletionContext,
  type CompletionItem,
  type CompletionItemLabel,
  type CompletionItemRanges,
  type CompletionList,
  type InlayHint,
  type LanguageRegistry,
  type Location,
  type LocationLink,
  type SignatureHelp,
  type SignatureHelpContext,
  type SignatureHelpResult,
  type SnippetController,
  type WorkspaceEdit,
  type WorkspaceTextEdit,
} from "./languages.js";
import type { IMarker, MarkerService } from "./markers.js";
import type { ITextModel, ModelRegistry } from "./text-model.js";
import {
  CancellationTokenSource,
  EventSignal,
  Position,
  Range,
  Selection,
  TrackedRangeStickiness,
  type EditorDisposable,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IMarkdownString,
  type IPosition,
  type IRange,
  type Uri,
} from "./types.js";

// ---------------------------------------------------------------------------
// Internal Pure Utilities
// ---------------------------------------------------------------------------

/** ASCII carriage return code (`'\r'`). */
const CHAR_CR = 13;

/** ASCII line feed code (`'\n'`). */
const CHAR_LF = 10;

/** CSS class name applied to type inlay hint decorations. */
const INLAY_HINT_TYPE_CLASS = "four-editor-inlay-hint-type";

/** CSS class name applied to parameter inlay hint decorations. */
const INLAY_HINT_PARAMETER_CLASS = "four-editor-inlay-hint-parameter";

/** Default inline peek view zone height in lines. */
const DEFAULT_PEEK_HEIGHT_IN_LINES = 10;

function compareStringsDeterministic(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function getCompletionLabelText(label: CompletionItemLabel): string {
  return typeof label === "string" ? label : label.label;
}

function isCompletionItemRanges(
  range: IRange | CompletionItemRanges,
): range is CompletionItemRanges {
  return "replace" in range && "insert" in range;
}

function isWordBoundaryChar(ch: string): boolean {
  return (
    ch === " " ||
    ch === "-" ||
    ch === "_" ||
    ch === "." ||
    ch === ":" ||
    ch === "/"
  );
}

function isUpperAscii(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 65 && code <= 90;
}

function isLowerAscii(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 97 && code <= 122;
}

interface FuzzyMatch {
  readonly score: number;
  readonly indices: readonly number[];
}

function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const m = query.length;
  const n = target.length;
  if (m === 0) {
    return { score: 0, indices: [] };
  }
  if (m > n) {
    return null;
  }

  const qLower = query.toLowerCase();
  const tLower = target.toLowerCase();

  let qi = 0;
  const indices: number[] = [];
  for (let ti = 0; ti < n && qi < m; ti++) {
    if (tLower[ti] === qLower[qi]) {
      indices.push(ti);
      qi++;
    }
  }
  if (qi < m) {
    return null;
  }

  let score = 0;
  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i];
    score += 10;
    if (query[i] === target[idx]) {
      score += 2;
    }
    if (idx === 0) {
      score += 25;
    } else if (isWordBoundaryChar(target[idx - 1])) {
      score += 18;
    } else if (isUpperAscii(target[idx]) && isLowerAscii(target[idx - 1])) {
      score += 16;
    }
    if (i > 0) {
      const gap = idx - indices[i - 1] - 1;
      if (gap === 0) {
        score += 15;
      } else {
        score -= Math.min(gap, 10);
      }
    }
  }

  if (tLower === qLower) {
    score += 100;
    if (target === query) {
      score += 20;
    }
  } else if (tLower.startsWith(qLower)) {
    score += 50;
    if (target.startsWith(query)) {
      score += 10;
    }
  }

  return { score, indices };
}

function computeTextEndPosition(start: IPosition, text: string): Position {
  if (text.length === 0) {
    return Position.lift(start);
  }
  let lineDelta = 0;
  let lastLineStart = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === CHAR_CR) {
      if (i + 1 < text.length && text.charCodeAt(i + 1) === CHAR_LF) {
        i++;
      }
      lineDelta++;
      lastLineStart = i + 1;
    } else if (code === CHAR_LF) {
      lineDelta++;
      lastLineStart = i + 1;
    }
  }
  if (lineDelta === 0) {
    return new Position(start.lineNumber, start.column + text.length);
  }
  return new Position(
    start.lineNumber + lineDelta,
    1 + (text.length - lastLineStart),
  );
}

function shiftPositionAfterEdit(
  pos: IPosition,
  editRange: Range,
  insertedText: string,
): Position {
  const editEnd = editRange.getEndPosition();
  if (Position.compare(editEnd, pos) > 0) {
    return Position.lift(pos);
  }
  const newEnd = computeTextEndPosition(
    editRange.getStartPosition(),
    insertedText,
  );
  if (pos.lineNumber > editEnd.lineNumber) {
    return new Position(
      pos.lineNumber + (newEnd.lineNumber - editEnd.lineNumber),
      pos.column,
    );
  }
  return new Position(
    newEnd.lineNumber,
    newEnd.column + (pos.column - editEnd.column),
  );
}

function formatMarkerMarkdown(marker: IMarker): IMarkdownString {
  const parts: string[] = [];
  if (marker.source !== undefined && marker.source.length > 0) {
    parts.push(`[${marker.source}]`);
  }
  parts.push(marker.message);
  if (marker.code !== undefined) {
    if (typeof marker.code === "string") {
      if (marker.code.length > 0) {
        parts.push(`(${marker.code})`);
      }
    } else if (marker.code.value.length > 0) {
      const targetStr = marker.code.target.toString();
      const formatted =
        targetStr.length > 0
          ? `[${marker.code.value}](${targetStr})`
          : marker.code.value;
      parts.push(`(${formatted})`);
    }
  }
  return { value: parts.join(" ") };
}

function matchesCodeActionKind(
  actionKind: string | undefined,
  only: string | undefined,
): boolean {
  if (!only || !actionKind) {
    return true;
  }
  return actionKind === only || actionKind.startsWith(`${only}.`);
}

interface RejectablePayload {
  readonly rejectReason?: unknown;
}

function extractRejectReason(payload: object): string | null {
  const reason = (payload as RejectablePayload).rejectReason;
  return typeof reason === "string" && reason.length > 0 ? reason : null;
}

function applyWorkspaceEditInternal(
  edit: WorkspaceEdit,
  registry?: ModelRegistry,
  fallbackModel?: ITextModel,
): number {
  if (edit.edits.length === 0) {
    return 0;
  }

  const grouped = new Map<
    string,
    { readonly resource: Uri; readonly edits: WorkspaceTextEdit[] }
  >();

  for (let i = 0; i < edit.edits.length; i++) {
    const entry = edit.edits[i];
    const key = entry.resource.toString();
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = { resource: entry.resource, edits: [] };
      grouped.set(key, bucket);
    }
    bucket.edits.push(entry);
  }

  let totalApplied = 0;

  for (const group of grouped.values()) {
    let targetModel: ITextModel | null =
      registry?.getModel(group.resource) ?? null;
    if (
      targetModel === null &&
      fallbackModel !== undefined &&
      group.resource.equals(fallbackModel.uri)
    ) {
      targetModel = fallbackModel;
    }
    if (targetModel === null || targetModel.isDisposed()) {
      continue;
    }

    const currentVersion = targetModel.getVersionId();
    const ops: IIdentifiedSingleEditOperation[] = [];
    for (let i = 0; i < group.edits.length; i++) {
      const item = group.edits[i];
      if (item.versionId !== undefined && item.versionId !== currentVersion) {
        continue;
      }
      ops.push({
        range: item.textEdit.range,
        text: item.textEdit.text,
        forceMoveMarkers: true,
      });
    }

    if (ops.length === 0) {
      continue;
    }

    targetModel.pushEditOperations(null, ops, () => null);
    totalApplied += ops.length;
  }

  return totalApplied;
}

function clampActiveParameter(
  help: SignatureHelp,
  signatureIndex: number,
): number {
  const sig = help.signatures[signatureIndex];
  const rawParam = sig.activeParameter ?? help.activeParameter;
  if (sig.parameters.length === 0) {
    return 0;
  }
  return Math.max(0, Math.min(rawParam, sig.parameters.length - 1));
}

function extractInlayHintText(hint: InlayHint): string {
  const raw =
    typeof hint.label === "string"
      ? hint.label
      : hint.label.map((part) => part.label).join("");
  return `${hint.paddingLeft ? " " : ""}${raw}${hint.paddingRight ? " " : ""}`;
}

function isLocationLink(item: Location | LocationLink): item is LocationLink {
  return "targetSelectionRange" in item || "originSelectionRange" in item;
}

// ---------------------------------------------------------------------------
// 1. Widget & View Zone Managers (Monaco-Compatible)
// ---------------------------------------------------------------------------

/**
 * Preferred vertical placement of an {@link IContentWidget} relative to its
 * target document position.
 */
export enum ContentWidgetPositionPreference {
  /** Place the widget directly at the exact document position. */
  EXACT = 0,
  /** Place the widget immediately above the target line. */
  ABOVE = 1,
  /** Place the widget immediately below the target line. */
  BELOW = 2,
}

/**
 * Positioning descriptor returned by {@link IContentWidget.getPosition}.
 */
export interface IContentWidgetPosition {
  /** 1-based anchor position, or `null` when the widget is hidden. */
  readonly position: IPosition | null;
  /** Optional secondary range aligned with the widget. */
  readonly range?: IRange | null;
  /** Ordered placement preferences tried in priority order. */
  readonly preference: readonly ContentWidgetPositionPreference[];
}

/**
 * Editor content widget anchored to a document line and column (such as
 * autocomplete popups, hover tooltips, or rename input boxes).
 */
export interface IContentWidget {
  /** Returns a stable unique identifier for this widget. */
  getId(): string;
  /** Returns the opaque UI node / view handle for this widget. */
  getDomNode(): unknown;
  /** Returns the desired document position, or `null` if hidden. */
  getPosition(): IContentWidgetPosition | null;
  /** Whether the widget may visually overflow outside the editor viewport bounds. */
  readonly allowEditorOverflow?: boolean;
  /** Whether pointer-down events inside this widget should not move editor focus/selection. */
  readonly suppressMouseDown?: boolean;
}

/**
 * Manages registered {@link IContentWidget} instances and emits deterministic
 * layout/membership change notifications.
 */
export class ContentWidgetManager implements EditorDisposable {
  readonly #widgets = new Map<string, IContentWidget>();
  readonly #onDidChangeWidgets = new EventSignal<readonly IContentWidget[]>();
  #disposed = false;

  /**
   * Event fired whenever a content widget is added, laid out, or removed.
   */
  readonly onDidChangeWidgets: IEvent<readonly IContentWidget[]> =
    this.#onDidChangeWidgets.event;

  /**
   * Registers (or replaces) a content widget by its {@link IContentWidget.getId}
   * and notifies listeners.
   */
  addContentWidget(widget: IContentWidget): void {
    if (this.#disposed) return;
    this.#widgets.set(widget.getId(), widget);
    this.#onDidChangeWidgets.fire(this.getContentWidgets());
  }

  /**
   * Triggers a layout refresh notification for a registered content widget.
   */
  layoutContentWidget(widget: IContentWidget): void {
    if (this.#disposed) return;
    const id = widget.getId();
    if (!this.#widgets.has(id)) return;
    this.#widgets.set(id, widget);
    this.#onDidChangeWidgets.fire(this.getContentWidgets());
  }

  /**
   * Removes a registered content widget (by instance or ID) and notifies
   * listeners if it was present.
   */
  removeContentWidget(widget: IContentWidget | string): void {
    if (this.#disposed) return;
    const id = typeof widget === "string" ? widget : widget.getId();
    if (!this.#widgets.delete(id)) return;
    this.#onDidChangeWidgets.fire(this.getContentWidgets());
  }

  /**
   * Returns a snapshot array of all registered content widgets in insertion
   * order.
   */
  getContentWidgets(): readonly IContentWidget[] {
    return Array.from(this.#widgets.values());
  }

  /**
   * Looks up a registered content widget by `id`, or returns `null` if absent.
   */
  getContentWidget(id: string): IContentWidget | null {
    return this.#widgets.get(id) ?? null;
  }

  /**
   * Clears all content widgets and disposes internal event listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#widgets.clear();
    this.#onDidChangeWidgets.dispose();
  }
}

/**
 * Preferred viewport corner or anchor placement for an {@link IOverlayWidget}.
 */
export enum OverlayWidgetPositionPreference {
  /** Anchored to the top-right corner of the editor viewport. */
  TOP_RIGHT_CORNER = 0,
  /** Anchored to the bottom-right corner of the editor viewport. */
  BOTTOM_RIGHT_CORNER = 1,
  /** Horizontally centered along the top edge of the editor viewport. */
  TOP_CENTER = 2,
}

/**
 * Positioning descriptor returned by {@link IOverlayWidget.getPosition}.
 */
export interface IOverlayWidgetPosition {
  /** Named corner preference, explicit `{ top, left }` pixel coordinates, or `null`. */
  readonly preference:
    | OverlayWidgetPositionPreference
    | { readonly top: number; readonly left: number }
    | null;
}

/**
 * Editor overlay widget positioned relative to the editor viewport rather than
 * scrolling document text (such as the Find bar or Command Palette).
 */
export interface IOverlayWidget {
  /** Returns a stable unique identifier for this overlay widget. */
  getId(): string;
  /** Returns the opaque UI node / view handle for this widget. */
  getDomNode(): unknown;
  /** Returns the desired viewport placement, or `null` when hidden. */
  getPosition(): IOverlayWidgetPosition | null;
}

/**
 * Manages registered {@link IOverlayWidget} instances and emits deterministic
 * layout/membership change notifications.
 */
export class OverlayWidgetManager implements EditorDisposable {
  readonly #widgets = new Map<string, IOverlayWidget>();
  readonly #onDidChangeWidgets = new EventSignal<readonly IOverlayWidget[]>();
  #disposed = false;

  /**
   * Event fired whenever an overlay widget is added, laid out, or removed.
   */
  readonly onDidChangeWidgets: IEvent<readonly IOverlayWidget[]> =
    this.#onDidChangeWidgets.event;

  /**
   * Registers (or replaces) an overlay widget by its {@link IOverlayWidget.getId}
   * and notifies listeners.
   */
  addOverlayWidget(widget: IOverlayWidget): void {
    if (this.#disposed) return;
    this.#widgets.set(widget.getId(), widget);
    this.#onDidChangeWidgets.fire(this.getOverlayWidgets());
  }

  /**
   * Triggers a layout refresh notification for a registered overlay widget.
   */
  layoutOverlayWidget(widget: IOverlayWidget): void {
    if (this.#disposed) return;
    const id = widget.getId();
    if (!this.#widgets.has(id)) return;
    this.#widgets.set(id, widget);
    this.#onDidChangeWidgets.fire(this.getOverlayWidgets());
  }

  /**
   * Removes a registered overlay widget (by instance or ID) and notifies
   * listeners if it was present.
   */
  removeOverlayWidget(widget: IOverlayWidget | string): void {
    if (this.#disposed) return;
    const id = typeof widget === "string" ? widget : widget.getId();
    if (!this.#widgets.delete(id)) return;
    this.#onDidChangeWidgets.fire(this.getOverlayWidgets());
  }

  /**
   * Returns a snapshot array of all registered overlay widgets in insertion
   * order.
   */
  getOverlayWidgets(): readonly IOverlayWidget[] {
    return Array.from(this.#widgets.values());
  }

  /**
   * Looks up a registered overlay widget by `id`, or returns `null` if absent.
   */
  getOverlayWidget(id: string): IOverlayWidget | null {
    return this.#widgets.get(id) ?? null;
  }

  /**
   * Clears all overlay widgets and disposes internal event listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#widgets.clear();
    this.#onDidChangeWidgets.dispose();
  }
}

/**
 * Inline vertical space inserted between two document lines (used for CodeLens
 * rows, Peek views, and inline diff / diagnostic zones).
 */
export interface IViewZone {
  /** 1-based line number after which the zone is inserted (`0` inserts above line 1). */
  readonly afterLineNumber: number;
  /** Optional 1-based column anchor for wrapped-line placement. */
  readonly afterColumn?: number;
  /** Whether pointer-down events inside the zone should not move editor selection. */
  readonly suppressMouseDown?: boolean;
  /** Zone height expressed in line-height multiples (defaults to `1` if `heightInPx` is absent). */
  readonly heightInLines?: number;
  /** Explicit zone height in pixels (takes precedence over {@link heightInLines}). */
  readonly heightInPx?: number;
  /** Optional minimum horizontal width in pixels required by the zone. */
  readonly minWidthInPx?: number;
  /** Optional opaque UI node / view handle for the zone content area. */
  readonly domNode?: unknown;
  /** Optional opaque UI node / view handle for the zone left margin area. */
  readonly marginDomNode?: unknown;
  /** Optional callback invoked by renderers with the zone's computed top offset in pixels. */
  readonly onDomNodeTop?: (top: number) => void;
  /** Optional callback invoked by renderers with the zone's computed height in pixels. */
  readonly onComputedHeight?: (height: number) => void;
}

/**
 * Scoped mutation accessor passed to {@link ViewZoneManager.changeViewZones}.
 */
export interface IViewZoneChangeAccessor {
  /** Adds a view zone and returns its deterministic unique identifier. */
  addZone(zone: IViewZone): string;
  /** Removes the view zone identified by `id`. */
  removeZone(id: string): void;
  /** Marks the view zone identified by `id` as needing layout recalculation. */
  layoutZone(id: string): void;
}

/**
 * Snapshot pairing a managed view zone with its assigned identifier.
 */
export interface ManagedViewZone {
  /** Deterministic unique view zone identifier (e.g. `"vz-1"`). */
  readonly id: string;
  /** View zone descriptor. */
  readonly zone: IViewZone;
}

/**
 * Manages batched inline {@link IViewZone} entries, calculates per-line extra
 * vertical spacing for viewport layout, and emits deterministic change events.
 */
export class ViewZoneManager implements EditorDisposable {
  readonly #zones = new Map<string, IViewZone>();
  readonly #onDidChangeViewZones = new EventSignal<
    readonly ManagedViewZone[]
  >();
  #nextZoneId = 1;
  #disposed = false;

  /**
   * Event fired once after any {@link changeViewZones} transaction that adds,
   * removes, or lays out at least one view zone.
   */
  readonly onDidChangeViewZones: IEvent<readonly ManagedViewZone[]> =
    this.#onDidChangeViewZones.event;

  /**
   * Executes a batched view zone mutation transaction and emits a single
   * {@link onDidChangeViewZones} notification if any change occurred.
   */
  changeViewZones(callback: (accessor: IViewZoneChangeAccessor) => void): void {
    if (this.#disposed) return;

    let changed = false;
    const accessor: IViewZoneChangeAccessor = {
      addZone: (zone: IViewZone): string => {
        const id = `vz-${this.#nextZoneId++}`;
        this.#zones.set(id, zone);
        changed = true;
        return id;
      },
      removeZone: (id: string): void => {
        if (this.#zones.delete(id)) {
          changed = true;
        }
      },
      layoutZone: (id: string): void => {
        if (this.#zones.has(id)) {
          changed = true;
        }
      },
    };

    callback(accessor);

    if (changed && !this.#disposed) {
      this.#onDidChangeViewZones.fire(this.getZones());
    }
  }

  /**
   * Returns a snapshot array of all active view zones in insertion order.
   */
  getZones(): readonly ManagedViewZone[] {
    const list: ManagedViewZone[] = [];
    for (const [id, zone] of this.#zones) {
      list.push({ id, zone });
    }
    return list;
  }

  /**
   * Returns the total extra vertical height in pixels contributed by all view
   * zones anchored at `afterLineNumber` given `lineHeight`.
   */
  getExtraHeightAfterLine(afterLineNumber: number, lineHeight: number): number {
    let total = 0;
    for (const zone of this.#zones.values()) {
      if (zone.afterLineNumber !== afterLineNumber) continue;
      if (zone.heightInPx !== undefined) {
        total += Math.max(0, zone.heightInPx);
      } else if (zone.heightInLines !== undefined) {
        total += Math.max(0, zone.heightInLines * lineHeight);
      } else {
        total += Math.max(0, lineHeight);
      }
    }
    return total;
  }

  /**
   * Creates a viewport-compatible height lookup function bound to `lineHeight`.
   */
  getHeightProvider(lineHeight: number): (afterLineNumber: number) => number {
    return (afterLineNumber: number): number =>
      this.getExtraHeightAfterLine(afterLineNumber, lineHeight);
  }

  /**
   * Clears all view zones and disposes internal event listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#zones.clear();
    this.#onDidChangeViewZones.dispose();
  }
}

// ---------------------------------------------------------------------------
// 2. Workspace Edit Applicator
// ---------------------------------------------------------------------------

/**
 * Applies a multi-file {@link WorkspaceEdit} by grouping {@link WorkspaceTextEdit}s
 * by resource {@link Uri} and pushing each group onto its target model in
 * `registry` via {@link ITextModel.pushEditOperations}.
 *
 * Returns the total number of individual text edits applied across all models.
 */
export function applyWorkspaceEdit(
  edit: WorkspaceEdit,
  registry: ModelRegistry,
): number {
  return applyWorkspaceEditInternal(edit, registry);
}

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

  /**
   * Triggers completion providers at `position`, cancelling any in-flight
   * completion request, and updates widget state with scored and sorted items.
   */
  async trigger(
    position: IPosition,
    context?: Partial<CompletionContext>,
  ): Promise<SuggestWidgetState> {
    if (this.#disposed || this.#model.isDisposed()) {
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

    const resolved = await this.resolveSelected();
    if (
      this.#disposed ||
      this.#model.isDisposed() ||
      !this.#state.visible ||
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
          nextStart = shiftPositionAfterEdit(
            nextStart,
            extra.range,
            extra.text,
          );
          nextEnd = shiftPositionAfterEdit(nextEnd, extra.range, extra.text);
        }
        replaceRange = this.#model.validateRange(
          Range.fromPositions(nextStart, nextEnd),
        );
      }

      selections = this.#snippets.insertSnippet(
        this.#model,
        Selection.fromRange(replaceRange),
        item.insertText,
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

  /**
   * Refreshes available code actions for `range`, collecting overlapping
   * diagnostic markers and setting `lightbulbVisible` when actions exist.
   */
  async refresh(
    range: IRange,
    trigger: CodeActionTriggerType = CodeActionTriggerType.Auto,
    only?: string,
  ): Promise<CodeActionWidgetState> {
    if (this.#disposed || this.#model.isDisposed()) {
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
          if (this.#disposed || cts.token.isCancellationRequested) {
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

  /**
   * Prepares a symbol rename session at `position`, querying
   * {@link LanguageRegistry.resolveRenameLocation}, handling any
   * `rejectReason`, and falling back to {@link ITextModel.getWordAtPosition}.
   */
  async startRename(position: IPosition): Promise<RenameWidgetState> {
    if (this.#disposed || this.#model.isDisposed()) {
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
