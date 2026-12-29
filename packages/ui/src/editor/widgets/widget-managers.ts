/**
 * Monaco-compatible editor widget managers (`ContentWidgetManager`,
 * `OverlayWidgetManager`, `ViewZoneManager`), workspace edit applicator
 * (`applyWorkspaceEdit`), and shared widget utilities for the `@fourjs/ui`
 * code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Widget positioning
 * enums and view zone batching semantics are designed to be compatible with
 * the MIT-licensed Monaco Editor / VS Code editor contribution architecture
 * without relying on DOM library globals.
 */

import type {
  CompletionItemLabel,
  CompletionItemRanges,
  InlayHint,
  Location,
  LocationLink,
  SignatureHelp,
  WorkspaceEdit,
  WorkspaceTextEdit,
} from "../language/provider-types.js";
import type { IMarker } from "../model/markers.js";
import type { ModelRegistry } from "../model/model-registry.js";
import {
  Position,
  type IPosition,
  type IRange,
  type Range,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IMarkdownString,
  type Uri,
} from "../model/uri-events.js";

// ---------------------------------------------------------------------------
// Internal Shared Widget Utilities
// ---------------------------------------------------------------------------

/** ASCII carriage return code (`'\r'`). */
const CHAR_CR = 13;

/** ASCII line feed code (`'\n'`). */
const CHAR_LF = 10;

/**
 * Deterministic lexicographic comparison independent of host locale.
 */
export function compareStringsDeterministic(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Extracts the primary label string from a plain or structured
 * {@link CompletionItemLabel}.
 */
export function getCompletionLabelText(label: CompletionItemLabel): string {
  return typeof label === "string" ? label : label.label;
}

/**
 * Type guard distinguishing split insert/replace {@link CompletionItemRanges}
 * from a single {@link IRange}.
 */
export function isCompletionItemRanges(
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

/**
 * Result of a deterministic fuzzy substring match.
 */
export interface FuzzyMatch {
  /** Relevance score (higher ranks earlier). */
  readonly score: number;
  /** Zero-based matched character indices within the target string. */
  readonly indices: readonly number[];
}

/**
 * Computes a deterministic subsequence fuzzy match of `query` against `target`,
 * returning `null` if `query` is not a case-insensitive subsequence of `target`.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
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

/**
 * Computes the 1-based end {@link Position} reached after inserting `text`
 * starting at `start`.
 */
export function computeTextEndPosition(
  start: IPosition,
  text: string,
): Position {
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

/**
 * Translates `pos` forward or backward to account for replacing `editRange`
 * with `insertedText`.
 */
export function shiftPositionAfterEdit(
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

/**
 * Formats a diagnostic {@link IMarker} as an {@link IMarkdownString} block
 * suitable for hover tooltips.
 */
export function formatMarkerMarkdown(marker: IMarker): IMarkdownString {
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

/**
 * Returns `true` when `actionKind` satisfies an optional `only` prefix filter.
 */
export function matchesCodeActionKind(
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

/**
 * Extracts a non-empty `rejectReason` string from a provider payload if present.
 */
export function extractRejectReason(payload: object): string | null {
  const reason = (payload as RejectablePayload).rejectReason;
  return typeof reason === "string" && reason.length > 0 ? reason : null;
}

/**
 * Applies `edit` across models resolved via `registry` (falling back to
 * `fallbackModel` when its URI matches) and returns the count of applied edits.
 */
export function applyWorkspaceEditInternal(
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

/**
 * Clamps the active parameter index for `signatureIndex` inside `help`.
 */
export function clampActiveParameter(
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

/**
 * Flattens an {@link InlayHint}'s label and optional left/right padding into a
 * display string.
 */
export function extractInlayHintText(hint: InlayHint): string {
  const raw =
    typeof hint.label === "string"
      ? hint.label
      : hint.label.map((part) => part.label).join("");
  return `${hint.paddingLeft ? " " : ""}${raw}${hint.paddingRight ? " " : ""}`;
}

/**
 * Type guard distinguishing a {@link LocationLink} from a plain {@link Location}.
 */
export function isLocationLink(
  item: Location | LocationLink,
): item is LocationLink {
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
  /** Returns the opaque UI node / view handle for this overlay widget. */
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
