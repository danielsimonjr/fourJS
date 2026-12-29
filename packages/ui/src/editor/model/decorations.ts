/**
 * Model and editor decoration storage with edit-tracked range stickiness for
 * the `@fourjs/ui` code editor subsystem.
 *
 * Decoration option shapes, owner scoping, change flags, and
 * {@link TrackedRangeStickiness} semantics are designed to be compatible with
 * the MIT-licensed Monaco Editor / VS Code text model decorations API.
 */

import { Position, Range, type IPosition, type IRange } from "./primitives.js";
import {
  EventSignal,
  TrackedRangeStickiness,
  type EditorDisposable,
  type GlyphMarginLane,
  type IEvent,
  type IMarkdownString,
  type IModelContentChange,
  type OverviewRulerLane,
} from "./uri-events.js";

/**
 * Configuration for inline text injected before or after a decoration range.
 */
export interface InjectedTextOptions {
  /** Text content injected inline before or after the decoration range. */
  readonly content: string;
  /** Optional style class name applied to the injected text span. */
  readonly inlineClassName?: string;
  /** Whether {@link inlineClassName} affects letter spacing layout. */
  readonly inlineClassNameAffectsLetterSpacing?: boolean;
  /** Optional consumer-defined payload attached to the injected text. */
  readonly attachedData?: unknown;
  /** Controls where the cursor is permitted to stop relative to the injected text. */
  readonly cursorStops?: "both" | "left" | "right" | "none";
}

/**
 * Options for rendering a decoration marker in the vertical overview ruler.
 */
export interface IModelDecorationOverviewRulerOptions {
  /** Color for the overview ruler marker. */
  readonly color: string;
  /** Optional dark-theme override color for the overview ruler marker. */
  readonly darkColor?: string;
  /** Lane placement inside the overview ruler. */
  readonly position: OverviewRulerLane;
}

/**
 * Options for rendering a decoration marker in the editor minimap.
 */
export interface IModelDecorationMinimapOptions {
  /** Color for the minimap marker. */
  readonly color: string;
  /** Optional dark-theme override color for the minimap marker. */
  readonly darkColor?: string;
  /** Placement inside the minimap (`1` = Inline, `2` = Gutter). */
  readonly position?: 1 | 2;
}

/**
 * Lane placement options for a decoration rendered in the glyph margin.
 */
export interface IModelDecorationGlyphMarginOptions {
  /** Lane placement inside the glyph margin. */
  readonly position: GlyphMarginLane;
  /** Whether the glyph margin lane should remain visible even when empty. */
  readonly persistLane?: boolean;
}

/**
 * Visual, hover, margin, injected-text, and range-tracking options for a
 * model decoration.
 */
export interface IModelDecorationOptions {
  /** Controls how the decoration range grows or shifts when typing at its edges. */
  readonly stickiness?: TrackedRangeStickiness;
  /** Style class applied to the decoration's region. */
  readonly className?: string | null;
  /** Style class applied to the enclosing block of lines. */
  readonly blockClassName?: string | null;
  /** Whether the block decoration extends after the end of the line. */
  readonly blockIsAfterEnd?: boolean;
  /** Prevents the block decoration from collapsing when its range is empty. */
  readonly blockDoesNotCollapse?: boolean;
  /** Padding around a block decoration as `[top, right, bottom, left]`. */
  readonly blockPadding?: readonly [number, number, number, number];
  /** Hover markdown displayed when hovering over the decoration's glyph margin. */
  readonly glyphMarginHoverMessage?:
    IMarkdownString | readonly IMarkdownString[] | null;
  /** Hover markdown displayed when hovering over the decorated text range. */
  readonly hoverMessage?: IMarkdownString | readonly IMarkdownString[] | null;
  /** Whether the decoration spans the full width of every covered line. */
  readonly isWholeLine?: boolean;
  /** Whether a collapsed (empty) decoration should still be rendered. */
  readonly showIfCollapsed?: boolean;
  /** Stacking order when multiple decorations overlap. */
  readonly zIndex?: number;
  /** Optional marker rendered in the vertical overview ruler. */
  readonly overviewRuler?: IModelDecorationOverviewRulerOptions | null;
  /** Optional marker rendered in the minimap. */
  readonly minimap?: IModelDecorationMinimapOptions | null;
  /** Style class rendered in the glyph margin. */
  readonly glyphMarginClassName?: string | null;
  /** Detailed glyph margin lane configuration. */
  readonly glyphMargin?: IModelDecorationGlyphMarginOptions | null;
  /** Style class rendered in the line decorations gutter. */
  readonly linesDecorationsClassName?: string | null;
  /** Tooltip string shown for the line decorations gutter. */
  readonly linesDecorationsTooltip?: string | null;
  /** Style class applied only to the first line of a multi-line decoration. */
  readonly firstLineDecorationClassName?: string | null;
  /** Style class applied across the left margin area. */
  readonly marginClassName?: string | null;
  /** Style class applied inline to decorated characters. */
  readonly inlineClassName?: string | null;
  /** Whether {@link inlineClassName} affects character letter spacing. */
  readonly inlineClassNameAffectsLetterSpacing?: boolean;
  /** Style class rendered immediately before the decorated range. */
  readonly beforeContentClassName?: string | null;
  /** Style class rendered immediately after the decorated range. */
  readonly afterContentClassName?: string | null;
  /** Inline text injected immediately after the decorated range. */
  readonly after?: InjectedTextOptions | null;
  /** Inline text injected immediately before the decorated range. */
  readonly before?: InjectedTextOptions | null;
  /** Human-readable description for diagnostics and debugging. */
  readonly description?: string;
}

/**
 * Input descriptor used to create a new decoration via
 * {@link DecorationStore.deltaDecorations} or
 * {@link IEditorDecorationsCollection}.
 */
export interface IModelDeltaDecoration {
  /** Initial 1-based range in the document. */
  readonly range: IRange;
  /** Visual and tracking options for the decoration. */
  readonly options: IModelDecorationOptions;
}

/**
 * Snapshot of a live decoration stored in a {@link DecorationStore}.
 */
export interface IModelDecoration {
  /** Unique deterministic identifier assigned by the store. */
  readonly id: string;
  /** Owner identifier (`0` for shared/model-level decorations). */
  readonly ownerId: number;
  /** Current tracked 1-based range of the decoration. */
  readonly range: Range;
  /** Visual and tracking options for the decoration. */
  readonly options: IModelDecorationOptions;
}

/**
 * Change summary emitted when decorations are added, removed, or moved.
 */
export interface IModelDecorationsChangedEvent {
  /** `true` if any affected decoration renders in the minimap. */
  readonly affectsMinimap: boolean;
  /** `true` if any affected decoration renders in the overview ruler. */
  readonly affectsOverviewRuler: boolean;
  /** `true` if any affected decoration renders in the glyph margin. */
  readonly affectsGlyphMargin: boolean;
  /** `true` if any affected decoration affects line numbers or line margin gutters. */
  readonly affectsLineNumber: boolean;
}

/**
 * Scoped handle for managing a cohesive set of decorations belonging to a
 * single owner.
 */
export interface IEditorDecorationsCollection {
  /** Number of decorations currently managed by this collection. */
  readonly length: number;
  /** Replaces all decorations in this collection and returns their new IDs. */
  set(newDecorations: readonly IModelDeltaDecoration[]): string[];
  /** Appends decorations to this collection and returns their new IDs. */
  append(newDecorations: readonly IModelDeltaDecoration[]): string[];
  /** Removes all decorations currently managed by this collection. */
  clear(): void;
  /** Returns the current tracked range of the decoration at `index`, or `null`. */
  getRange(index: number): Range | null;
  /** Returns the current tracked ranges of all active decorations in this collection. */
  getRanges(): Range[];
  /** Returns `true` if `decoration` is currently owned by this collection. */
  has(decoration: IModelDecoration): boolean;
}

interface MutableDecorationEntry {
  readonly id: string;
  readonly ownerId: number;
  range: Range;
  readonly options: IModelDecorationOptions;
}

interface ChangeFlags {
  affectsMinimap: boolean;
  affectsOverviewRuler: boolean;
  affectsGlyphMargin: boolean;
  affectsLineNumber: boolean;
}

function createEmptyChangeFlags(): ChangeFlags {
  return {
    affectsMinimap: false,
    affectsOverviewRuler: false,
    affectsGlyphMargin: false,
    affectsLineNumber: false,
  };
}

function accumulateChangeFlags(
  flags: ChangeFlags,
  options: IModelDecorationOptions,
): void {
  if (options.minimap && options.minimap.color.length > 0) {
    flags.affectsMinimap = true;
  }
  if (options.overviewRuler && options.overviewRuler.color.length > 0) {
    flags.affectsOverviewRuler = true;
  }
  if (
    options.glyphMarginClassName ||
    options.glyphMargin ||
    options.glyphMarginHoverMessage
  ) {
    flags.affectsGlyphMargin = true;
  }
  if (
    options.linesDecorationsClassName ||
    options.linesDecorationsTooltip ||
    options.firstLineDecorationClassName ||
    options.marginClassName
  ) {
    flags.affectsLineNumber = true;
  }
}

function isValidationDecoration(options: IModelDecorationOptions): boolean {
  const cls = options.className;
  if (!cls) return false;
  return cls.startsWith("squiggly-");
}

function matchesOwner(entryOwnerId: number, filterOwnerId?: number): boolean {
  if (filterOwnerId === undefined || filterOwnerId === 0) {
    return true;
  }
  return entryOwnerId === 0 || entryOwnerId === filterOwnerId;
}

function toDecorationSnapshot(entry: MutableDecorationEntry): IModelDecoration {
  return {
    id: entry.id,
    ownerId: entry.ownerId,
    range: entry.range,
    options: entry.options,
  };
}

function computeNewEndPosition(
  startLineNumber: number,
  startColumn: number,
  text: string,
): IPosition {
  if (text.length === 0) {
    return { lineNumber: startLineNumber, column: startColumn };
  }
  let lineDelta = 0;
  let lastLineStart = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 13) {
      if (i + 1 < text.length && text.charCodeAt(i + 1) === 10) {
        i++;
      }
      lineDelta++;
      lastLineStart = i + 1;
    } else if (ch === 10) {
      lineDelta++;
      lastLineStart = i + 1;
    }
  }
  if (lineDelta === 0) {
    return {
      lineNumber: startLineNumber,
      column: startColumn + text.length,
    };
  }
  return {
    lineNumber: startLineNumber + lineDelta,
    column: 1 + (text.length - lastLineStart),
  };
}

function shiftPositionAfterEdit(
  pos: IPosition,
  editEnd: IPosition,
  newEnd: IPosition,
): IPosition {
  if (pos.lineNumber > editEnd.lineNumber) {
    return {
      lineNumber: pos.lineNumber + (newEnd.lineNumber - editEnd.lineNumber),
      column: pos.column,
    };
  }
  return {
    lineNumber: newEnd.lineNumber,
    column: newEnd.column + (pos.column - editEnd.column),
  };
}

function applySingleEditToRange(
  range: Range,
  editStart: IPosition,
  editEnd: IPosition,
  newEnd: IPosition,
  isPureInsert: boolean,
  stickiness: TrackedRangeStickiness,
): Range {
  const decStart: IPosition = {
    lineNumber: range.startLineNumber,
    column: range.startColumn,
  };
  const decEnd: IPosition = {
    lineNumber: range.endLineNumber,
    column: range.endColumn,
  };

  if (isPureInsert) {
    const cmpStart = Position.compare(editStart, decStart);
    const cmpEnd = Position.compare(editStart, decEnd);

    // Insert strictly before decoration.
    if (cmpStart < 0) {
      const nextStart = shiftPositionAfterEdit(decStart, editEnd, newEnd);
      const nextEnd = shiftPositionAfterEdit(decEnd, editEnd, newEnd);
      return Range.fromPositions(nextStart, nextEnd);
    }

    // Insert strictly after decoration.
    if (cmpEnd > 0) {
      return range;
    }

    // Insert strictly inside decoration.
    if (cmpStart > 0 && cmpEnd < 0) {
      const nextEnd = shiftPositionAfterEdit(decEnd, editEnd, newEnd);
      return Range.fromPositions(decStart, nextEnd);
    }

    const growsBefore =
      stickiness === TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges ||
      stickiness === TrackedRangeStickiness.GrowsOnlyWhenTypingBefore;
    const growsAfter =
      stickiness === TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges ||
      stickiness === TrackedRangeStickiness.GrowsOnlyWhenTypingAfter;

    // Collapsed decoration right at the insertion point.
    if (cmpStart === 0 && cmpEnd === 0) {
      if (stickiness === TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges) {
        return Range.fromPositions(decStart, newEnd);
      }
      if (stickiness === TrackedRangeStickiness.GrowsOnlyWhenTypingBefore) {
        return range;
      }
      return Range.fromPositions(newEnd, newEnd);
    }

    // Non-empty decoration: insert exactly at start.
    if (cmpStart === 0) {
      const nextStart = growsBefore ? decStart : newEnd;
      const nextEnd = shiftPositionAfterEdit(decEnd, editEnd, newEnd);
      return Range.fromPositions(nextStart, nextEnd);
    }

    // Non-empty decoration: insert exactly at end (cmpEnd === 0).
    return growsAfter ? Range.fromPositions(decStart, newEnd) : range;
  }

  // Non-empty replacement or deletion (editStart < editEnd).
  // Edit completely before decoration (or ending right at decoration start).
  if (Position.compare(editEnd, decStart) <= 0) {
    const nextStart = shiftPositionAfterEdit(decStart, editEnd, newEnd);
    const nextEnd = shiftPositionAfterEdit(decEnd, editEnd, newEnd);
    return Range.fromPositions(nextStart, nextEnd);
  }

  // Edit completely after decoration (or starting right at decoration end).
  if (Position.compare(decEnd, editStart) <= 0) {
    return range;
  }

  const startBeforeEdit = Position.compare(decStart, editStart) < 0;
  const endAfterEdit = Position.compare(editEnd, decEnd) < 0;

  // Edit strictly inside decoration.
  if (startBeforeEdit && endAfterEdit) {
    const nextEnd = shiftPositionAfterEdit(decEnd, editEnd, newEnd);
    return Range.fromPositions(decStart, nextEnd);
  }

  // Edit encloses entire decoration -> collapse to edit start.
  if (!startBeforeEdit && !endAfterEdit) {
    return Range.fromPositions(editStart, editStart);
  }

  // Edit overlaps decoration start -> trim start to newEnd and shift end.
  if (endAfterEdit) {
    const nextEnd = shiftPositionAfterEdit(decEnd, editEnd, newEnd);
    return Range.fromPositions(newEnd, nextEnd);
  }

  // Edit overlaps decoration end -> trim end to editStart.
  return Range.fromPositions(decStart, editStart);
}

/**
 * Deterministic store managing model/editor decorations, scoped collections,
 * spatial range queries, and edit-tracked {@link TrackedRangeStickiness}
 * range updates.
 */
export class DecorationStore implements EditorDisposable {
  readonly #decorations = new Map<string, MutableDecorationEntry>();
  readonly #changeSignal = new EventSignal<IModelDecorationsChangedEvent>();
  #nextId = 1;
  #disposed = false;

  /**
   * Event fired whenever decorations are added, removed, cleared, or shifted
   * by edits.
   */
  readonly onDidChangeDecorations: IEvent<IModelDecorationsChangedEvent> =
    this.#changeSignal.event;

  /**
   * Total number of decorations currently stored.
   */
  get size(): number {
    return this.#decorations.size;
  }

  /**
   * Atomically removes `oldDecorations` (respecting `ownerId`) and adds
   * `newDecorations`, returning the newly assigned deterministic decoration
   * IDs.
   */
  deltaDecorations(
    ownerId: number,
    oldDecorations: readonly string[],
    newDecorations: readonly IModelDeltaDecoration[],
    rangeValidator?: (r: IRange) => Range,
  ): string[] {
    if (this.#disposed) {
      return [];
    }

    const flags = createEmptyChangeFlags();
    let didChange = false;

    for (const id of oldDecorations) {
      const existing = this.#decorations.get(id);
      if (!existing) continue;
      if (ownerId !== 0 && existing.ownerId !== ownerId) continue;
      this.#decorations.delete(id);
      accumulateChangeFlags(flags, existing.options);
      didChange = true;
    }

    const addedIds: string[] = [];
    for (const delta of newDecorations) {
      const range = rangeValidator
        ? rangeValidator(delta.range)
        : Range.lift(delta.range);
      const id = `dec-${this.#nextId++}`;
      this.#decorations.set(id, {
        id,
        ownerId,
        range,
        options: delta.options,
      });
      addedIds.push(id);
      accumulateChangeFlags(flags, delta.options);
      didChange = true;
    }

    if (didChange) {
      this.#changeSignal.fire(flags);
    }

    return addedIds;
  }

  /**
   * Creates a scoped {@link IEditorDecorationsCollection} bound to `ownerId`
   * and an optional `rangeValidator`.
   */
  createDecorationsCollection(
    ownerId: number,
    initialDecorations?: readonly IModelDeltaDecoration[],
    rangeValidator?: (r: IRange) => Range,
  ): IEditorDecorationsCollection {
    let ids: string[] = [];
    let idSet = new Set<string>();

    const collection: IEditorDecorationsCollection = {
      get length(): number {
        return ids.length;
      },
      set: (newDecorations: readonly IModelDeltaDecoration[]): string[] => {
        ids = this.deltaDecorations(
          ownerId,
          ids,
          newDecorations,
          rangeValidator,
        );
        idSet = new Set(ids);
        return [...ids];
      },
      append: (newDecorations: readonly IModelDeltaDecoration[]): string[] => {
        const added = this.deltaDecorations(
          ownerId,
          [],
          newDecorations,
          rangeValidator,
        );
        for (const id of added) {
          ids.push(id);
          idSet.add(id);
        }
        return added;
      },
      clear: (): void => {
        if (ids.length === 0) return;
        this.deltaDecorations(ownerId, ids, [], rangeValidator);
        ids = [];
        idSet.clear();
      },
      getRange: (index: number): Range | null => {
        if (index < 0 || index >= ids.length) return null;
        return this.getDecorationRange(ids[index]);
      },
      getRanges: (): Range[] => {
        const ranges: Range[] = [];
        for (const id of ids) {
          const range = this.getDecorationRange(id);
          if (range) {
            ranges.push(range);
          }
        }
        return ranges;
      },
      has: (decoration: IModelDecoration): boolean => {
        return (
          idSet.has(decoration.id) &&
          this.getDecorationRange(decoration.id) !== null
        );
      },
    };

    if (initialDecorations && initialDecorations.length > 0) {
      collection.set(initialDecorations);
    }

    return collection;
  }

  /**
   * Returns the current tracked {@link Range} for the decoration with `id`,
   * or `null` if no such decoration exists.
   */
  getDecorationRange(id: string): Range | null {
    return this.#decorations.get(id)?.range ?? null;
  }

  /**
   * Returns the {@link IModelDecorationOptions} for the decoration with `id`,
   * or `null` if no such decoration exists.
   */
  getDecorationOptions(id: string): IModelDecorationOptions | null {
    return this.#decorations.get(id)?.options ?? null;
  }

  /**
   * Returns all decorations visible to `ownerId` (or all decorations when
   * `ownerId` is omitted or `0`), optionally excluding validation squiggle
   * decorations.
   */
  getAllDecorations(
    ownerId?: number,
    filterOutValidation = false,
  ): IModelDecoration[] {
    const result: IModelDecoration[] = [];
    for (const entry of this.#decorations.values()) {
      if (!matchesOwner(entry.ownerId, ownerId)) continue;
      if (filterOutValidation && isValidationDecoration(entry.options)) {
        continue;
      }
      result.push(toDecorationSnapshot(entry));
    }
    result.sort((a, b) => Range.compareRangesUsingStarts(a.range, b.range));
    return result;
  }

  /**
   * Returns all decorations overlapping `lineNumber` visible to `ownerId`.
   */
  getLineDecorations(lineNumber: number, ownerId?: number): IModelDecoration[] {
    return this.getLinesDecorations(lineNumber, lineNumber, ownerId);
  }

  /**
   * Returns all decorations overlapping the inclusive line span
   * `[startLineNumber, endLineNumber]` visible to `ownerId`.
   */
  getLinesDecorations(
    startLineNumber: number,
    endLineNumber: number,
    ownerId?: number,
  ): IModelDecoration[] {
    const lo = Math.min(startLineNumber, endLineNumber);
    const hi = Math.max(startLineNumber, endLineNumber);
    const result: IModelDecoration[] = [];
    for (const entry of this.#decorations.values()) {
      if (!matchesOwner(entry.ownerId, ownerId)) continue;
      if (entry.range.endLineNumber < lo || entry.range.startLineNumber > hi) {
        continue;
      }
      result.push(toDecorationSnapshot(entry));
    }
    result.sort((a, b) => Range.compareRangesUsingStarts(a.range, b.range));
    return result;
  }

  /**
   * Returns all decorations intersecting or touching `range` visible to
   * `ownerId`.
   */
  getDecorationsInRange(range: IRange, ownerId?: number): IModelDecoration[] {
    const queryRange = Range.lift(range);
    const result: IModelDecoration[] = [];
    for (const entry of this.#decorations.values()) {
      if (!matchesOwner(entry.ownerId, ownerId)) continue;
      if (!Range.areIntersectingOrTouching(entry.range, queryRange)) continue;
      result.push(toDecorationSnapshot(entry));
    }
    result.sort((a, b) => Range.compareRangesUsingStarts(a.range, b.range));
    return result;
  }

  /**
   * Updates every tracked decoration's range in place according to each edit
   * in `changes` and each decoration's {@link TrackedRangeStickiness}.
   *
   * Returns `true` if at least one decoration's range changed.
   */
  applyEdits(changes: readonly IModelContentChange[]): boolean {
    if (
      this.#disposed ||
      changes.length === 0 ||
      this.#decorations.size === 0
    ) {
      return false;
    }

    const flags = createEmptyChangeFlags();
    let anyChanged = false;

    for (const change of changes) {
      const editStart: IPosition = {
        lineNumber: change.range.startLineNumber,
        column: change.range.startColumn,
      };
      const editEnd: IPosition = {
        lineNumber: change.range.endLineNumber,
        column: change.range.endColumn,
      };
      const isPureInsert = Position.compare(editStart, editEnd) === 0;
      if (isPureInsert && change.text.length === 0) {
        continue;
      }
      const newEnd = computeNewEndPosition(
        editStart.lineNumber,
        editStart.column,
        change.text,
      );

      for (const entry of this.#decorations.values()) {
        const stickiness =
          entry.options.stickiness ??
          TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges;
        const nextRange = applySingleEditToRange(
          entry.range,
          editStart,
          editEnd,
          newEnd,
          isPureInsert,
          stickiness,
        );
        if (!entry.range.equalsRange(nextRange)) {
          entry.range = nextRange;
          anyChanged = true;
          accumulateChangeFlags(flags, entry.options);
        }
      }
    }

    if (anyChanged) {
      this.#changeSignal.fire(flags);
    }

    return anyChanged;
  }

  /**
   * Removes all decorations from the store and emits
   * {@link onDidChangeDecorations} if any were present.
   */
  clear(): void {
    if (this.#decorations.size === 0) return;
    const flags = createEmptyChangeFlags();
    for (const entry of this.#decorations.values()) {
      accumulateChangeFlags(flags, entry.options);
    }
    this.#decorations.clear();
    this.#changeSignal.fire(flags);
  }

  /**
   * Clears all decorations and disposes internal event listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#decorations.clear();
    this.#changeSignal.dispose();
  }
}
