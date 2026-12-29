/**
 * Multi-cursor, column/box selection, grapheme-safe navigation, and line/text
 * editing controller (`CursorController`) for the `@fourjs/ui` code editor
 * subsystem.
 *
 * Original clean TypeScript implementation for fourJS. Multi-cursor
 * normalization, selection direction semantics, column selection, and editing
 * command behavior are inspired by the MIT-licensed VS Code / Monaco Editor
 * cursor architecture.
 */

import { type ITextModel } from "./text-model.js";
import {
  EventSignal,
  Position,
  Range,
  Selection,
  SelectionDirection,
  type EditorDisposable,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IModelContentChangedEvent,
  type IPosition,
  type IRange,
  type ISelection,
  type IValidEditOperation,
} from "./types.js";

/**
 * Default set of punctuation characters treated as word separators during word
 * navigation, word selection, and whole-word search.
 */
export const DEFAULT_WORD_SEPARATORS = "`~!@#$%^&*()-=+[{]}\\|;:'\",.<>/?";

/** Lower bound of UTF-16 high-surrogate code units. */
const HIGH_SURROGATE_START = 0xd800;

/** Upper bound of UTF-16 high-surrogate code units. */
const HIGH_SURROGATE_END = 0xdbff;

/** Lower bound of UTF-16 low-surrogate code units. */
const LOW_SURROGATE_START = 0xdc00;

/** Upper bound of UTF-16 low-surrogate code units. */
const LOW_SURROGATE_END = 0xdfff;

/** Space character code (`' '`). */
const CHAR_SPACE = 32;

/** Horizontal tab character code (`'\t'`). */
const CHAR_TAB = 9;

/**
 * Reason why the cursor position or selection changed, matching Monaco's
 * `CursorChangeReason`.
 */
export enum CursorChangeReason {
  /** Change reason was not explicitly specified (e.g. typing or generic edit). */
  NotSet = 0,
  /** Model content was completely replaced via `setValue`. */
  ContentFlush = 1,
  /** Cursor was recovered/clamped after an external model edit. */
  RecoverFromMarkers = 2,
  /** Explicit user navigation or API call. */
  Explicit = 3,
  /** Cursor moved as the result of a paste operation. */
  Paste = 4,
  /** Cursor was restored by an undo operation. */
  Undo = 5,
  /** Cursor was restored by a redo operation. */
  Redo = 6,
}

/**
 * Event payload emitted whenever one or more cursor active positions change.
 */
export interface ICursorPositionChangedEvent {
  /** Active position of the primary cursor. */
  readonly position: Position;
  /** Active positions of all secondary cursors in document order. */
  readonly secondaryPositions: readonly Position[];
  /** Reason describing what triggered the cursor position change. */
  readonly reason: CursorChangeReason;
  /** Identifier of the command or subsystem that triggered the change. */
  readonly source: string;
}

/**
 * Event payload emitted whenever the primary or any secondary selection changes.
 */
export interface ICursorSelectionChangedEvent {
  /** Primary selection (index 0). */
  readonly selection: Selection;
  /** Secondary selections in sorted document order. */
  readonly secondarySelections: readonly Selection[];
  /** Model content version identifier at the time of the event. */
  readonly modelVersionId: number;
  /** Reason describing what triggered the selection change. */
  readonly reason: CursorChangeReason;
  /** Identifier of the command or subsystem that triggered the change. */
  readonly source: string;
}

/**
 * Configuration options for {@link CursorController}.
 */
export interface CursorControllerOptions {
  /**
   * Characters treated as word separators. Defaults to
   * {@link DEFAULT_WORD_SEPARATORS}.
   */
  readonly wordSeparators?: string;
  /**
   * Number of spaces per indentation stop. When omitted, reads from the model's
   * resolved options.
   */
  readonly tabSize?: number;
  /**
   * Whether indentation uses spaces instead of tab characters. When omitted,
   * reads from the model's resolved options.
   */
  readonly insertSpaces?: boolean;
  /**
   * When `true`, all document-mutating editing operations are ignored.
   * Defaults to `false`.
   */
  readonly readOnly?: boolean;
}

interface CursorEntry {
  readonly selection: Selection;
  readonly leftoverVisibleColumn: number;
}

interface TaggedCursorEntry extends CursorEntry {
  readonly isPrimary: boolean;
}

interface LineBlock {
  readonly startLine: number;
  readonly endLine: number;
}

interface MergedDeletePlan {
  readonly operations: readonly IIdentifiedSingleEditOperation[];
  readonly cursorToOpIndex: readonly number[];
}

const enum CharClass {
  Whitespace = 0,
  Separator = 1,
  Regular = 2,
}

let cachedSegmenterCtor: typeof Intl.Segmenter | undefined;
let cachedSegmenter: Intl.Segmenter | undefined;

function getGraphemeSegmenter(): Intl.Segmenter | null {
  if (typeof Intl === "undefined" || typeof Intl.Segmenter !== "function") {
    return null;
  }
  if (cachedSegmenter === undefined || cachedSegmenterCtor !== Intl.Segmenter) {
    cachedSegmenterCtor = Intl.Segmenter;
    cachedSegmenter = new Intl.Segmenter(undefined, {
      granularity: "grapheme",
    });
  }
  return cachedSegmenter;
}

function isHighSurrogate(code: number): boolean {
  return code >= HIGH_SURROGATE_START && code <= HIGH_SURROGATE_END;
}

function isLowSurrogate(code: number): boolean {
  return code >= LOW_SURROGATE_START && code <= LOW_SURROGATE_END;
}

function normalizePositiveInt(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  const floored = Math.floor(value);
  return floored >= 1 ? floored : 1;
}

function prevGraphemeColumn(line: string, column: number): number {
  const idx = Math.min(column - 1, line.length);
  const segmenter = getGraphemeSegmenter();
  if (segmenter !== null) {
    let lastStart = 0;
    for (const seg of segmenter.segment(line)) {
      if (seg.index >= idx) {
        break;
      }
      lastStart = seg.index;
    }
    return lastStart + 1;
  }
  let prev = idx - 1;
  if (
    prev > 0 &&
    isLowSurrogate(line.charCodeAt(prev)) &&
    isHighSurrogate(line.charCodeAt(prev - 1))
  ) {
    prev--;
  }
  return prev + 1;
}

function nextGraphemeColumn(line: string, column: number): number {
  const idx = Math.max(0, column - 1);
  const segmenter = getGraphemeSegmenter();
  if (segmenter !== null) {
    for (const seg of segmenter.segment(line)) {
      const segEnd = seg.index + seg.segment.length;
      if (segEnd > idx) {
        return segEnd + 1;
      }
    }
  }
  let next = idx + 1;
  if (
    next < line.length &&
    isHighSurrogate(line.charCodeAt(idx)) &&
    isLowSurrogate(line.charCodeAt(next))
  ) {
    next++;
  }
  return next + 1;
}

function snapToGraphemeBoundary(line: string, column: number): number {
  const clamped = Math.max(1, Math.min(line.length + 1, Math.floor(column)));
  if (clamped <= 1 || clamped > line.length) {
    return clamped;
  }
  const idx = clamped - 1;
  const segmenter = getGraphemeSegmenter();
  if (segmenter !== null) {
    for (const seg of segmenter.segment(line)) {
      const segEnd = seg.index + seg.segment.length;
      if (idx < segEnd) {
        return seg.index + 1;
      }
    }
  }
  if (
    isHighSurrogate(line.charCodeAt(idx - 1)) &&
    isLowSurrogate(line.charCodeAt(idx))
  ) {
    return idx;
  }
  return clamped;
}

function classifyChar(
  ch: string,
  separatorSet: ReadonlySet<string>,
): CharClass {
  if (ch === " " || ch === "\t" || /\s/.test(ch)) {
    return CharClass.Whitespace;
  }
  if (separatorSet.has(ch)) {
    return CharClass.Separator;
  }
  return CharClass.Regular;
}

function getLeadingWhitespace(line: string, maxLength = line.length): string {
  const limit = Math.min(line.length, maxLength);
  let end = 0;
  while (end < limit) {
    const code = line.charCodeAt(end);
    if (code !== CHAR_SPACE && code !== CHAR_TAB) {
      break;
    }
    end++;
  }
  return line.slice(0, end);
}

function spacesToNextTabStop(
  line: string,
  column: number,
  tabSize: number,
): number {
  const limit = Math.min(line.length, Math.max(0, column - 1));
  let visualCol = 0;
  for (let i = 0; i < limit; i++) {
    if (line.charCodeAt(i) === CHAR_TAB) {
      visualCol += tabSize - (visualCol % tabSize);
    } else {
      visualCol += 1;
    }
  }
  return tabSize - (visualCol % tabSize);
}

function shouldMergeSortedSelections(a: Selection, b: Selection): boolean {
  const aEmpty = a.isEmpty();
  const bEmpty = b.isEmpty();
  if (aEmpty && bEmpty) {
    return a.equalsRange(b);
  }
  if (aEmpty) {
    return Range.containsPosition(b, a.getStartPosition());
  }
  if (bEmpty) {
    return Range.containsPosition(a, b.getStartPosition());
  }
  // Keep touching non-empty selections distinct (e.g. adjacent find matches
  // like "foo" + "foo"); merge only when ranges strictly intersect.
  return Range.areIntersecting(a, b);
}

function mergeTwoTaggedEntries(
  a: TaggedCursorEntry,
  b: TaggedCursorEntry,
): TaggedCursorEntry {
  const mergedRange = Range.plusRange(a.selection, b.selection);
  const isPrimary = a.isPrimary || b.isPrimary;
  let direction: SelectionDirection;
  let leftoverVisibleColumn: number;

  if (b.isPrimary && !a.isPrimary) {
    direction = b.selection.getDirection();
    leftoverVisibleColumn = b.leftoverVisibleColumn;
  } else if (a.isPrimary && !b.isPrimary) {
    direction = a.selection.getDirection();
    leftoverVisibleColumn = a.leftoverVisibleColumn;
  } else {
    direction = a.selection.isEmpty()
      ? b.selection.getDirection()
      : a.selection.getDirection();
    leftoverVisibleColumn = a.leftoverVisibleColumn;
  }

  return {
    selection: Selection.fromRange(mergedRange, direction),
    leftoverVisibleColumn,
    isPrimary,
  };
}

function selectionsPositionsEqual(
  a: readonly Selection[],
  b: readonly Selection[],
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].positionLineNumber !== b[i].positionLineNumber ||
      a[i].positionColumn !== b[i].positionColumn
    ) {
      return false;
    }
  }
  return true;
}

function selectionCoveredLines(sel: Selection): LineBlock {
  const startLine = sel.startLineNumber;
  let endLine = sel.endLineNumber;
  if (!sel.isEmpty() && sel.endColumn === 1 && endLine > startLine) {
    endLine--;
  }
  return { startLine, endLine };
}

function mergeLineBlocks(
  blocks: readonly LineBlock[],
  mergeAdjacent: boolean,
): LineBlock[] {
  const sorted = [...blocks].sort((a, b) =>
    a.startLine !== b.startLine
      ? a.startLine - b.startLine
      : a.endLine - b.endLine,
  );
  const merged: LineBlock[] = [sorted[0]];
  const gap = mergeAdjacent ? 1 : 0;
  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i];
    const prev = merged[merged.length - 1];
    if (curr.startLine <= prev.endLine + gap) {
      merged[merged.length - 1] = {
        startLine: prev.startLine,
        endLine: Math.max(prev.endLine, curr.endLine),
      };
    } else {
      merged.push(curr);
    }
  }
  return merged;
}

function mergeDeleteRanges(ranges: readonly Range[]): MergedDeletePlan {
  const indexed = ranges.map((range, index) => ({ range, index }));
  indexed.sort((a, b) => {
    const cmp = Range.compareRangesUsingStarts(a.range, b.range);
    return cmp !== 0 ? cmp : a.index - b.index;
  });

  const mergedRanges: Range[] = [];
  const cursorToOpIndex: number[] = new Array<number>(ranges.length);

  for (const item of indexed) {
    if (mergedRanges.length === 0) {
      mergedRanges.push(item.range);
      cursorToOpIndex[item.index] = 0;
      continue;
    }
    const lastIdx = mergedRanges.length - 1;
    const prev = mergedRanges[lastIdx];
    const overlapsOrSameEmpty =
      (prev.isEmpty() &&
        item.range.isEmpty() &&
        prev.equalsRange(item.range)) ||
      Range.areIntersecting(prev, item.range) ||
      (prev.isEmpty() &&
        Range.containsPosition(item.range, prev.getStartPosition())) ||
      (item.range.isEmpty() &&
        Range.containsPosition(prev, item.range.getStartPosition()));

    if (overlapsOrSameEmpty) {
      mergedRanges[lastIdx] = Range.plusRange(prev, item.range);
      cursorToOpIndex[item.index] = lastIdx;
    } else {
      mergedRanges.push(item.range);
      cursorToOpIndex[item.index] = mergedRanges.length - 1;
    }
  }

  const operations: IIdentifiedSingleEditOperation[] = mergedRanges.map(
    (range) => ({ range, text: "" }),
  );
  return { operations, cursorToOpIndex };
}

function toTitleCase(text: string): string {
  return text.replace(/[\p{L}\p{N}]+/gu, (word) => {
    const first = word.charAt(0).toUpperCase();
    return first + word.slice(1).toLowerCase();
  });
}

function clampColumnAfterEdit(
  column: number,
  editStartCol: number,
  removedLen: number,
  addedLen: number,
): number {
  if (removedLen > 0) {
    if (column <= editStartCol) {
      return column;
    }
    if (column >= editStartCol + removedLen) {
      return column - removedLen + addedLen;
    }
    return editStartCol + addedLen;
  }
  if (addedLen > 0 && column >= editStartCol) {
    return column + addedLen;
  }
  return column;
}

/**
 * Manages single-cursor, multi-cursor, and column/box selection state along
 * with grapheme-safe navigation and undo-aware text/line editing commands on an
 * {@link ITextModel}.
 */
export class CursorController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #modelChangeSub: EditorDisposable;
  readonly #onDidChangeCursorPosition =
    new EventSignal<ICursorPositionChangedEvent>();
  readonly #onDidChangeCursorSelection =
    new EventSignal<ICursorSelectionChangedEvent>();

  #wordSeparators: string;
  #wordSeparatorSet: Set<string>;
  #explicitTabSize: number | undefined;
  #explicitInsertSpaces: boolean | undefined;
  #readOnly: boolean;

  #cursors: CursorEntry[];
  #lastMatchPosition: Position | null = null;
  #isHandlingModelEdit = false;
  #disposed = false;

  /**
   * Event fired whenever the primary or any secondary cursor's active position
   * changes.
   */
  readonly onDidChangeCursorPosition: IEvent<ICursorPositionChangedEvent> =
    this.#onDidChangeCursorPosition.event;

  /**
   * Event fired whenever the primary or any secondary selection changes.
   */
  readonly onDidChangeCursorSelection: IEvent<ICursorSelectionChangedEvent> =
    this.#onDidChangeCursorSelection.event;

  /**
   * Creates a new {@link CursorController} bound to `model` with optional
   * separator, indentation, and read-only configuration.
   */
  constructor(model: ITextModel, options: CursorControllerOptions = {}) {
    this.#model = model;
    this.#wordSeparators = options.wordSeparators ?? DEFAULT_WORD_SEPARATORS;
    this.#wordSeparatorSet = new Set(Array.from(this.#wordSeparators));
    this.#explicitTabSize =
      options.tabSize !== undefined
        ? normalizePositiveInt(options.tabSize, 4)
        : undefined;
    this.#explicitInsertSpaces = options.insertSpaces;
    this.#readOnly = options.readOnly ?? false;
    this.#cursors = [
      {
        selection: new Selection(1, 1, 1, 1),
        leftoverVisibleColumn: 0,
      },
    ];

    this.#modelChangeSub = this.#model.onDidChangeContent((event) => {
      this.#handleModelContentChanged(event);
    });
  }

  /**
   * Returns the active {@link Position} of the primary cursor.
   */
  getPosition(): Position {
    return this.#cursors[0].selection.getPosition();
  }

  /**
   * Collapses to a single cursor at `position`, validated against the model.
   */
  setPosition(position: IPosition, source = "api"): void {
    if (this.#disposed) return;
    const valid = this.#model.validatePosition(position);
    this.#commitEntries(
      [
        {
          selection: Selection.fromPositions(valid, valid),
          leftoverVisibleColumn: 0,
        },
      ],
      source,
      CursorChangeReason.Explicit,
    );
  }

  /**
   * Returns the primary {@link Selection} (index 0).
   */
  getSelection(): Selection {
    return this.#cursors[0].selection;
  }

  /**
   * Replaces all cursors with a single validated selection from an
   * {@link ISelection} (preserving direction) or {@link IRange} (LTR).
   */
  setSelection(selection: ISelection | IRange, source = "api"): void {
    if (this.#disposed) return;
    const lifted = Selection.isISelection(selection)
      ? Selection.liftSelection(selection)
      : Selection.fromRange(selection, SelectionDirection.LTR);
    this.#commitEntries(
      [{ selection: lifted, leftoverVisibleColumn: 0 }],
      source,
      CursorChangeReason.Explicit,
    );
  }

  /**
   * Returns a shallow copy of all active selections with the primary selection
   * at index 0 and secondary selections sorted in document order.
   */
  getSelections(): Selection[] {
    return this.#cursors.map((entry) => entry.selection);
  }

  /**
   * Replaces all active selections, automatically validating, merging
   * overlapping or duplicate selections, and sorting secondary selections.
   */
  setSelections(
    selections: readonly ISelection[],
    source = "api",
    reason: CursorChangeReason = CursorChangeReason.Explicit,
  ): void {
    if (this.#disposed || selections.length === 0) return;
    const entries: CursorEntry[] = selections.map((sel) => ({
      selection: Selection.liftSelection(sel),
      leftoverVisibleColumn: 0,
    }));
    this.#commitEntries(entries, source, reason);
  }

  /**
   * Removes all secondary cursors, retaining only the primary cursor/selection.
   */
  resetToPrimaryCursor(source = "api"): void {
    if (this.#disposed || this.#cursors.length <= 1) return;
    this.#commitEntries(
      [this.#cursors[0]],
      source,
      CursorChangeReason.Explicit,
    );
  }

  /**
   * Updates controller options such as word separators, indentation overrides,
   * or read-only mode.
   */
  updateOptions(options: Partial<CursorControllerOptions>): void {
    if (options.wordSeparators !== undefined) {
      this.#wordSeparators = options.wordSeparators;
      this.#wordSeparatorSet = new Set(Array.from(this.#wordSeparators));
    }
    if (options.tabSize !== undefined) {
      this.#explicitTabSize = normalizePositiveInt(
        options.tabSize,
        this.#getTabSize(),
      );
    }
    if (options.insertSpaces !== undefined) {
      this.#explicitInsertSpaces = options.insertSpaces;
    }
    if (options.readOnly !== undefined) {
      this.#readOnly = options.readOnly;
    }
  }

  /**
   * Moves all cursors one grapheme cluster to the left (wrapping to the end of
   * the previous line at column 1), optionally extending selections.
   */
  moveLeft(inSelectionMode = false): void {
    if (this.#disposed) return;
    const next: CursorEntry[] = this.#cursors.map(({ selection: sel }) => {
      if (!inSelectionMode && !sel.isEmpty()) {
        const start = sel.getStartPosition();
        return {
          selection: Selection.fromPositions(start, start),
          leftoverVisibleColumn: 0,
        };
      }
      const pos = sel.getPosition();
      let target: Position;
      if (pos.column > 1) {
        const line = this.#model.getLineContent(pos.lineNumber);
        target = new Position(
          pos.lineNumber,
          prevGraphemeColumn(line, pos.column),
        );
      } else if (pos.lineNumber > 1) {
        const prevLine = pos.lineNumber - 1;
        target = new Position(prevLine, this.#model.getLineMaxColumn(prevLine));
      } else {
        target = new Position(1, 1);
      }
      return {
        selection: inSelectionMode
          ? Selection.fromPositions(sel.getSelectionStart(), target)
          : Selection.fromPositions(target, target),
        leftoverVisibleColumn: 0,
      };
    });
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Moves all cursors one grapheme cluster to the right (wrapping to column 1
   * of the next line at end of line), optionally extending selections.
   */
  moveRight(inSelectionMode = false): void {
    if (this.#disposed) return;
    const lineCount = this.#model.getLineCount();
    const next: CursorEntry[] = this.#cursors.map(({ selection: sel }) => {
      if (!inSelectionMode && !sel.isEmpty()) {
        const end = sel.getEndPosition();
        return {
          selection: Selection.fromPositions(end, end),
          leftoverVisibleColumn: 0,
        };
      }
      const pos = sel.getPosition();
      const line = this.#model.getLineContent(pos.lineNumber);
      let target: Position;
      if (pos.column <= line.length) {
        target = new Position(
          pos.lineNumber,
          nextGraphemeColumn(line, pos.column),
        );
      } else if (pos.lineNumber < lineCount) {
        target = new Position(pos.lineNumber + 1, 1);
      } else {
        target = pos;
      }
      return {
        selection: inSelectionMode
          ? Selection.fromPositions(sel.getSelectionStart(), target)
          : Selection.fromPositions(target, target),
        leftoverVisibleColumn: 0,
      };
    });
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Moves all cursors up by `lines` (default `1`), preserving each cursor's
   * desired column across shorter lines.
   */
  moveUp(inSelectionMode = false, lines = 1): void {
    if (this.#disposed) return;
    const delta = normalizePositiveInt(lines, 1);
    const next: CursorEntry[] = this.#cursors.map((entry) => {
      const sel = entry.selection;
      const startPos =
        !inSelectionMode && !sel.isEmpty()
          ? sel.getStartPosition()
          : sel.getPosition();
      const desiredCol =
        entry.leftoverVisibleColumn > 0
          ? entry.leftoverVisibleColumn
          : startPos.column;

      let target: Position;
      let nextLeftover: number;
      if (startPos.lineNumber > 1) {
        const targetLine = Math.max(1, startPos.lineNumber - delta);
        const lineContent = this.#model.getLineContent(targetLine);
        target = new Position(
          targetLine,
          snapToGraphemeBoundary(lineContent, desiredCol),
        );
        nextLeftover = desiredCol;
      } else {
        target = new Position(1, 1);
        nextLeftover = 0;
      }

      return {
        selection: inSelectionMode
          ? Selection.fromPositions(sel.getSelectionStart(), target)
          : Selection.fromPositions(target, target),
        leftoverVisibleColumn: nextLeftover,
      };
    });
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Moves all cursors down by `lines` (default `1`), preserving each cursor's
   * desired column across shorter lines.
   */
  moveDown(inSelectionMode = false, lines = 1): void {
    if (this.#disposed) return;
    const delta = normalizePositiveInt(lines, 1);
    const lineCount = this.#model.getLineCount();
    const next: CursorEntry[] = this.#cursors.map((entry) => {
      const sel = entry.selection;
      const startPos =
        !inSelectionMode && !sel.isEmpty()
          ? sel.getEndPosition()
          : sel.getPosition();
      const desiredCol =
        entry.leftoverVisibleColumn > 0
          ? entry.leftoverVisibleColumn
          : startPos.column;

      let target: Position;
      let nextLeftover: number;
      if (startPos.lineNumber < lineCount) {
        const targetLine = Math.min(lineCount, startPos.lineNumber + delta);
        const lineContent = this.#model.getLineContent(targetLine);
        target = new Position(
          targetLine,
          snapToGraphemeBoundary(lineContent, desiredCol),
        );
        nextLeftover = desiredCol;
      } else {
        target = new Position(
          lineCount,
          this.#model.getLineMaxColumn(lineCount),
        );
        nextLeftover = 0;
      }

      return {
        selection: inSelectionMode
          ? Selection.fromPositions(sel.getSelectionStart(), target)
          : Selection.fromPositions(target, target),
        leftoverVisibleColumn: nextLeftover,
      };
    });
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Moves all cursors left to the previous word boundary, optionally extending
   * selections.
   */
  moveWordLeft(inSelectionMode = false): void {
    if (this.#disposed) return;
    const next: CursorEntry[] = this.#cursors.map(({ selection: sel }) => {
      const target = this.#findWordLeft(sel.getPosition());
      return {
        selection: inSelectionMode
          ? Selection.fromPositions(sel.getSelectionStart(), target)
          : Selection.fromPositions(target, target),
        leftoverVisibleColumn: 0,
      };
    });
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Moves all cursors right to the next word boundary, optionally extending
   * selections.
   */
  moveWordRight(inSelectionMode = false): void {
    if (this.#disposed) return;
    const next: CursorEntry[] = this.#cursors.map(({ selection: sel }) => {
      const target = this.#findWordRight(sel.getPosition());
      return {
        selection: inSelectionMode
          ? Selection.fromPositions(sel.getSelectionStart(), target)
          : Selection.fromPositions(target, target),
        leftoverVisibleColumn: 0,
      };
    });
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Performs smart Home navigation on all cursors, toggling between the line's
   * first non-whitespace column and column 1.
   */
  moveLineStart(inSelectionMode = false): void {
    if (this.#disposed) return;
    const next: CursorEntry[] = this.#cursors.map(({ selection: sel }) => {
      const pos = sel.getPosition();
      const firstNonWs = this.#model.getLineFirstNonWhitespaceColumn(
        pos.lineNumber,
      );
      const targetCol =
        firstNonWs === 0 || pos.column === firstNonWs ? 1 : firstNonWs;
      const target = new Position(pos.lineNumber, targetCol);
      return {
        selection: inSelectionMode
          ? Selection.fromPositions(sel.getSelectionStart(), target)
          : Selection.fromPositions(target, target),
        leftoverVisibleColumn: 0,
      };
    });
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Moves all cursors to the end of their respective lines, optionally
   * extending selections.
   */
  moveLineEnd(inSelectionMode = false): void {
    if (this.#disposed) return;
    const next: CursorEntry[] = this.#cursors.map(({ selection: sel }) => {
      const pos = sel.getPosition();
      const target = new Position(
        pos.lineNumber,
        this.#model.getLineMaxColumn(pos.lineNumber),
      );
      return {
        selection: inSelectionMode
          ? Selection.fromPositions(sel.getSelectionStart(), target)
          : Selection.fromPositions(target, target),
        leftoverVisibleColumn: 0,
      };
    });
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Moves all cursors to the start of the document `(1, 1)`, optionally
   * extending selections.
   */
  moveTop(inSelectionMode = false): void {
    if (this.#disposed) return;
    const target = new Position(1, 1);
    const next: CursorEntry[] = this.#cursors.map(({ selection: sel }) => ({
      selection: inSelectionMode
        ? Selection.fromPositions(sel.getSelectionStart(), target)
        : Selection.fromPositions(target, target),
      leftoverVisibleColumn: 0,
    }));
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Moves all cursors to the end of the document, optionally extending
   * selections.
   */
  moveBottom(inSelectionMode = false): void {
    if (this.#disposed) return;
    const lastLine = this.#model.getLineCount();
    const target = new Position(
      lastLine,
      this.#model.getLineMaxColumn(lastLine),
    );
    const next: CursorEntry[] = this.#cursors.map(({ selection: sel }) => ({
      selection: inSelectionMode
        ? Selection.fromPositions(sel.getSelectionStart(), target)
        : Selection.fromPositions(target, target),
      leftoverVisibleColumn: 0,
    }));
    this.#commitEntries(next, "cursorMove", CursorChangeReason.Explicit);
  }

  /**
   * Selects the entire document from `(1, 1)` to the end of the last line.
   */
  selectAll(): void {
    if (this.#disposed) return;
    const full = this.#model.getFullModelRange();
    this.#commitEntries(
      [
        {
          selection: Selection.fromRange(full, SelectionDirection.LTR),
          leftoverVisibleColumn: 0,
        },
      ],
      "selectAll",
      CursorChangeReason.Explicit,
    );
  }

  /**
   * Expands each selection to encompass its full line(s), including the
   * trailing line break when another line follows.
   */
  expandLineSelection(): void {
    if (this.#disposed) return;
    const lineCount = this.#model.getLineCount();
    const next: CursorEntry[] = this.#cursors.map(({ selection: sel }) => {
      const startLine = sel.startLineNumber;
      const endLine = sel.endLineNumber;
      let targetEndLine: number;
      let targetEndCol: number;

      if (!sel.isEmpty() && sel.endColumn === 1 && endLine > startLine) {
        if (endLine < lineCount) {
          targetEndLine = endLine + 1;
          targetEndCol = 1;
        } else {
          targetEndLine = endLine;
          targetEndCol = this.#model.getLineMaxColumn(endLine);
        }
      } else if (endLine < lineCount) {
        targetEndLine = endLine + 1;
        targetEndCol = 1;
      } else {
        targetEndLine = endLine;
        targetEndCol = this.#model.getLineMaxColumn(endLine);
      }

      return {
        selection: new Selection(startLine, 1, targetEndLine, targetEndCol),
        leftoverVisibleColumn: 0,
      };
    });
    this.#commitEntries(
      next,
      "expandLineSelection",
      CursorChangeReason.Explicit,
    );
  }

  /**
   * Selects the word under each cursor according to the configured word
   * separators.
   */
  selectWordAtCursor(): void {
    if (this.#disposed) return;
    const next: CursorEntry[] = this.#cursors.map((entry) => {
      const wordRange = this.#getWordRangeAtPosition(
        entry.selection.getPosition(),
      );
      if (wordRange === null) {
        return entry;
      }
      return {
        selection: Selection.fromRange(wordRange, SelectionDirection.LTR),
        leftoverVisibleColumn: 0,
      };
    });
    this.#commitEntries(
      next,
      "selectWordAtCursor",
      CursorChangeReason.Explicit,
    );
  }

  /**
   * Adds a new cursor one line above each existing cursor that is not already
   * on line 1, preserving desired columns across shorter lines.
   */
  addCursorAbove(): void {
    if (this.#disposed) return;
    const next: CursorEntry[] = [...this.#cursors];
    for (const entry of this.#cursors) {
      const sel = entry.selection;
      const baseLine = sel.startLineNumber;
      if (baseLine <= 1) {
        continue;
      }
      const targetLine = baseLine - 1;
      const lineContent = this.#model.getLineContent(targetLine);
      const desiredCol =
        entry.leftoverVisibleColumn > 0
          ? entry.leftoverVisibleColumn
          : sel.positionColumn;
      const targetPosCol = snapToGraphemeBoundary(lineContent, desiredCol);

      if (sel.isEmpty() || sel.startLineNumber !== sel.endLineNumber) {
        next.push({
          selection: new Selection(
            targetLine,
            targetPosCol,
            targetLine,
            targetPosCol,
          ),
          leftoverVisibleColumn: desiredCol,
        });
      } else {
        const targetStartCol = snapToGraphemeBoundary(
          lineContent,
          sel.selectionStartColumn,
        );
        next.push({
          selection: new Selection(
            targetLine,
            targetStartCol,
            targetLine,
            targetPosCol,
          ),
          leftoverVisibleColumn: desiredCol,
        });
      }
    }
    this.#commitEntries(next, "addCursorAbove", CursorChangeReason.Explicit);
  }

  /**
   * Adds a new cursor one line below each existing cursor that is not already
   * on the last line, preserving desired columns across shorter lines.
   */
  addCursorBelow(): void {
    if (this.#disposed) return;
    const lineCount = this.#model.getLineCount();
    const next: CursorEntry[] = [...this.#cursors];
    for (const entry of this.#cursors) {
      const sel = entry.selection;
      const baseLine = sel.endLineNumber;
      if (baseLine >= lineCount) {
        continue;
      }
      const targetLine = baseLine + 1;
      const lineContent = this.#model.getLineContent(targetLine);
      const desiredCol =
        entry.leftoverVisibleColumn > 0
          ? entry.leftoverVisibleColumn
          : sel.positionColumn;
      const targetPosCol = snapToGraphemeBoundary(lineContent, desiredCol);

      if (sel.isEmpty() || sel.startLineNumber !== sel.endLineNumber) {
        next.push({
          selection: new Selection(
            targetLine,
            targetPosCol,
            targetLine,
            targetPosCol,
          ),
          leftoverVisibleColumn: desiredCol,
        });
      } else {
        const targetStartCol = snapToGraphemeBoundary(
          lineContent,
          sel.selectionStartColumn,
        );
        next.push({
          selection: new Selection(
            targetLine,
            targetStartCol,
            targetLine,
            targetPosCol,
          ),
          leftoverVisibleColumn: desiredCol,
        });
      }
    }
    this.#commitEntries(next, "addCursorBelow", CursorChangeReason.Explicit);
  }

  /**
   * If the primary selection is empty, selects the word at the primary cursor.
   * Otherwise finds the next unselected occurrence of the primary selection
   * (wrapping around the document) and adds it as a new cursor selection.
   *
   * Returns `true` if a word was selected or a new match was added, `false`
   * otherwise.
   */
  addSelectionToNextFindMatch(matchCase = false, wholeWord = false): boolean {
    if (this.#disposed) return false;
    const primary = this.#cursors[0].selection;

    if (primary.isEmpty()) {
      const wordRange = this.#getWordRangeAtPosition(primary.getPosition());
      if (wordRange === null) {
        return false;
      }
      const next: CursorEntry[] = [
        {
          selection: Selection.fromRange(wordRange, SelectionDirection.LTR),
          leftoverVisibleColumn: 0,
        },
        ...this.#cursors.slice(1),
      ];
      this.#commitEntries(
        next,
        "addSelectionToNextFindMatch",
        CursorChangeReason.Explicit,
      );
      this.#lastMatchPosition = wordRange.getEndPosition();
      return true;
    }

    const searchText = this.#model.getValueInRange(primary);
    const wordSep = wholeWord ? this.#wordSeparators : null;
    const matches = this.#model.findMatches(
      searchText,
      true,
      false,
      matchCase,
      wordSep,
      false,
    );
    if (matches.length === 0) {
      return false;
    }

    const searchStart = this.#lastMatchPosition ?? primary.getEndPosition();
    let startIdx = 0;
    for (let i = 0; i < matches.length; i++) {
      if (
        Position.compare(matches[i].range.getStartPosition(), searchStart) >= 0
      ) {
        startIdx = i;
        break;
      }
    }

    for (let offset = 0; offset < matches.length; offset++) {
      const candidate = matches[(startIdx + offset) % matches.length];
      const alreadyCovered = this.#cursors.some(
        (entry) =>
          entry.selection.equalsRange(candidate.range) ||
          Range.areIntersecting(entry.selection, candidate.range),
      );
      if (alreadyCovered) {
        continue;
      }

      const addedSel = Selection.fromRange(
        candidate.range,
        primary.getDirection(),
      );
      const next: CursorEntry[] = [
        ...this.#cursors,
        { selection: addedSel, leftoverVisibleColumn: 0 },
      ];
      this.#commitEntries(
        next,
        "addSelectionToNextFindMatch",
        CursorChangeReason.Explicit,
      );
      this.#lastMatchPosition = candidate.range.getEndPosition();
      return true;
    }

    return false;
  }

  /**
   * Selects every occurrence of the primary selection (or word at the primary
   * cursor if collapsed) across the document and returns the total number of
   * selected occurrences.
   */
  selectAllOccurrences(matchCase = false, wholeWord = false): number {
    if (this.#disposed) return 0;
    const primary = this.#cursors[0].selection;
    let targetRange: Range;

    if (primary.isEmpty()) {
      const wordRange = this.#getWordRangeAtPosition(primary.getPosition());
      if (wordRange === null) {
        return 0;
      }
      targetRange = wordRange;
    } else {
      targetRange = primary;
    }

    const searchText = this.#model.getValueInRange(targetRange);
    const wordSep = wholeWord ? this.#wordSeparators : null;
    const matches = this.#model.findMatches(
      searchText,
      true,
      false,
      matchCase,
      wordSep,
      false,
    );
    if (matches.length === 0) {
      return 0;
    }

    const direction = primary.getDirection();
    const entries: CursorEntry[] = [];
    let primaryEntry: CursorEntry | null = null;

    for (const match of matches) {
      const entry: CursorEntry = {
        selection: Selection.fromRange(match.range, direction),
        leftoverVisibleColumn: 0,
      };
      if (primaryEntry === null && match.range.equalsRange(targetRange)) {
        primaryEntry = entry;
      } else {
        entries.push(entry);
      }
    }

    const ordered =
      primaryEntry !== null ? [primaryEntry, ...entries] : entries;
    this.#commitEntries(
      ordered,
      "selectAllOccurrences",
      CursorChangeReason.Explicit,
    );
    return this.#cursors.length;
  }

  /**
   * Places a collapsed cursor at the end of every line spanned by the current
   * selection(s).
   */
  addCursorsToLineEnds(): void {
    if (this.#disposed) return;
    const primary = this.#cursors[0].selection;
    const primaryBlock = selectionCoveredLines(primary);
    const primaryLine = Math.max(
      primaryBlock.startLine,
      Math.min(primaryBlock.endLine, primary.positionLineNumber),
    );

    const lineSet = new Set<number>();
    for (const entry of this.#cursors) {
      const block = selectionCoveredLines(entry.selection);
      for (let line = block.startLine; line <= block.endLine; line++) {
        lineSet.add(line);
      }
    }

    const primaryMaxCol = this.#model.getLineMaxColumn(primaryLine);
    const next: CursorEntry[] = [
      {
        selection: new Selection(
          primaryLine,
          primaryMaxCol,
          primaryLine,
          primaryMaxCol,
        ),
        leftoverVisibleColumn: 0,
      },
    ];
    for (const line of lineSet) {
      if (line === primaryLine) {
        continue;
      }
      const maxCol = this.#model.getLineMaxColumn(line);
      next.push({
        selection: new Selection(line, maxCol, line, maxCol),
        leftoverVisibleColumn: 0,
      });
    }

    this.#commitEntries(
      next,
      "addCursorsToLineEnds",
      CursorChangeReason.Explicit,
    );
  }

  /**
   * Creates a rectangular column/box selection spanning lines from
   * `fromPosition` to `toPosition`, clamping columns per line and preserving
   * both horizontal (LTR/RTL) direction and active `toPosition` cursor identity.
   */
  columnSelect(fromPosition: IPosition, toPosition: IPosition): void {
    if (this.#disposed) return;
    const lineCount = this.#model.getLineCount();
    const fromLine = Math.max(
      1,
      Math.min(
        lineCount,
        Number.isFinite(fromPosition.lineNumber)
          ? Math.floor(fromPosition.lineNumber)
          : 1,
      ),
    );
    const toLine = Math.max(
      1,
      Math.min(
        lineCount,
        Number.isFinite(toPosition.lineNumber)
          ? Math.floor(toPosition.lineNumber)
          : 1,
      ),
    );
    const rawFromCol = Number.isFinite(fromPosition.column)
      ? Math.max(1, Math.floor(fromPosition.column))
      : 1;
    const rawToCol = Number.isFinite(toPosition.column)
      ? Math.max(1, Math.floor(toPosition.column))
      : 1;

    const minLine = Math.min(fromLine, toLine);
    const maxLine = Math.max(fromLine, toLine);

    const buildLineEntry = (line: number): CursorEntry => {
      const content = this.#model.getLineContent(line);
      const startCol = snapToGraphemeBoundary(content, rawFromCol);
      const endCol = snapToGraphemeBoundary(content, rawToCol);
      return {
        selection: new Selection(line, startCol, line, endCol),
        leftoverVisibleColumn: rawToCol,
      };
    };

    const primaryEntry = buildLineEntry(toLine);
    const next: CursorEntry[] = [primaryEntry];
    for (let line = minLine; line <= maxLine; line++) {
      if (line === toLine) {
        continue;
      }
      next.push(buildLineEntry(line));
    }

    this.#commitEntries(next, "columnSelect", CursorChangeReason.Explicit);
  }

  /**
   * Inserts `text` at every cursor, replacing any active selections.
   * Respects {@link CursorControllerOptions.readOnly}.
   */
  type(text: string, source = "keyboard"): void {
    if (this.#disposed || this.#readOnly) return;
    if (
      text.length === 0 &&
      this.#cursors.every((c) => c.selection.isEmpty())
    ) {
      return;
    }

    const operations: IIdentifiedSingleEditOperation[] = this.#cursors.map(
      (c) => ({
        range: c.selection,
        text,
      }),
    );
    const reason =
      source === "paste" ? CursorChangeReason.Paste : CursorChangeReason.NotSet;

    this.#executeEdits(
      operations,
      (inverseEdits) =>
        inverseEdits.map((inv) => {
          const end = inv.range.getEndPosition();
          return Selection.fromPositions(end, end);
        }),
      source,
      reason,
    );
  }

  /**
   * Inserts a line break at every cursor, optionally followed by `indentText`
   * (or the current line's leading whitespace up to the cursor when omitted).
   */
  enter(indentText?: string): void {
    if (this.#disposed || this.#readOnly) return;
    const eol = this.#model.getEOL();
    const operations: IIdentifiedSingleEditOperation[] = this.#cursors.map(
      ({ selection: sel }) => {
        const indent =
          indentText !== undefined
            ? indentText
            : getLeadingWhitespace(
                this.#model.getLineContent(sel.startLineNumber),
                sel.startColumn - 1,
              );
        return {
          range: sel,
          text: eol + indent,
        };
      },
    );

    this.#executeEdits(
      operations,
      (inverseEdits) =>
        inverseEdits.map((inv) => {
          const end = inv.range.getEndPosition();
          return Selection.fromPositions(end, end);
        }),
      "enter",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Inserts spaces (to the next tab stop) or a tab character at single-line
   * cursors, or indents all spanned lines when any selection is multi-line.
   */
  tab(): void {
    if (this.#disposed || this.#readOnly) return;
    if (
      this.#cursors.some(
        (c) => c.selection.startLineNumber !== c.selection.endLineNumber,
      )
    ) {
      this.indentLines();
      return;
    }

    const insertSpaces = this.#getInsertSpaces();
    const tabSize = this.#getTabSize();
    const operations: IIdentifiedSingleEditOperation[] = this.#cursors.map(
      ({ selection: sel }) => {
        const text = insertSpaces
          ? " ".repeat(
              spacesToNextTabStop(
                this.#model.getLineContent(sel.startLineNumber),
                sel.startColumn,
                tabSize,
              ),
            )
          : "\t";
        return { range: sel, text };
      },
    );

    this.#executeEdits(
      operations,
      (inverseEdits) =>
        inverseEdits.map((inv) => {
          const end = inv.range.getEndPosition();
          return Selection.fromPositions(end, end);
        }),
      "tab",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Performs grapheme-safe Backspace at every cursor, deleting active
   * selections or merging with the previous line when at column 1.
   */
  deleteLeft(): void {
    if (this.#disposed || this.#readOnly) return;
    const deleteRanges: Range[] = this.#cursors.map(({ selection: sel }) => {
      if (!sel.isEmpty()) {
        return Range.lift(sel);
      }
      const pos = sel.getPosition();
      if (pos.column > 1) {
        const line = this.#model.getLineContent(pos.lineNumber);
        const prevCol = prevGraphemeColumn(line, pos.column);
        return new Range(pos.lineNumber, prevCol, pos.lineNumber, pos.column);
      }
      if (pos.lineNumber > 1) {
        const prevLine = pos.lineNumber - 1;
        return new Range(
          prevLine,
          this.#model.getLineMaxColumn(prevLine),
          pos.lineNumber,
          1,
        );
      }
      return new Range(1, 1, 1, 1);
    });

    if (deleteRanges.every((r) => r.isEmpty())) {
      return;
    }
    this.#applyDeletePlan(mergeDeleteRanges(deleteRanges), "deleteLeft");
  }

  /**
   * Performs grapheme-safe forward Delete at every cursor, deleting active
   * selections or joining the next line when at the end of a line.
   */
  deleteRight(): void {
    if (this.#disposed || this.#readOnly) return;
    const lineCount = this.#model.getLineCount();
    const deleteRanges: Range[] = this.#cursors.map(({ selection: sel }) => {
      if (!sel.isEmpty()) {
        return Range.lift(sel);
      }
      const pos = sel.getPosition();
      const line = this.#model.getLineContent(pos.lineNumber);
      if (pos.column <= line.length) {
        const nextCol = nextGraphemeColumn(line, pos.column);
        return new Range(pos.lineNumber, pos.column, pos.lineNumber, nextCol);
      }
      if (pos.lineNumber < lineCount) {
        return new Range(pos.lineNumber, pos.column, pos.lineNumber + 1, 1);
      }
      return new Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column);
    });

    if (deleteRanges.every((r) => r.isEmpty())) {
      return;
    }
    this.#applyDeletePlan(mergeDeleteRanges(deleteRanges), "deleteRight");
  }

  /**
   * Deletes from each collapsed cursor left to the previous word boundary, or
   * deletes non-empty selections.
   */
  deleteWordLeft(): void {
    if (this.#disposed || this.#readOnly) return;
    const deleteRanges: Range[] = this.#cursors.map(({ selection: sel }) => {
      if (!sel.isEmpty()) {
        return Range.lift(sel);
      }
      const pos = sel.getPosition();
      const target = this.#findWordLeft(pos);
      return Range.fromPositions(target, pos);
    });

    if (deleteRanges.every((r) => r.isEmpty())) {
      return;
    }
    this.#applyDeletePlan(mergeDeleteRanges(deleteRanges), "deleteWordLeft");
  }

  /**
   * Deletes from each collapsed cursor right to the next word boundary, or
   * deletes non-empty selections.
   */
  deleteWordRight(): void {
    if (this.#disposed || this.#readOnly) return;
    const deleteRanges: Range[] = this.#cursors.map(({ selection: sel }) => {
      if (!sel.isEmpty()) {
        return Range.lift(sel);
      }
      const pos = sel.getPosition();
      const target = this.#findWordRight(pos);
      return Range.fromPositions(pos, target);
    });

    if (deleteRanges.every((r) => r.isEmpty())) {
      return;
    }
    this.#applyDeletePlan(mergeDeleteRanges(deleteRanges), "deleteWordRight");
  }

  /**
   * Deletes all lines spanned by the current cursor(s).
   */
  deleteLines(): void {
    if (this.#disposed || this.#readOnly) return;
    const lineCount = this.#model.getLineCount();
    const rawBlocks = this.#cursors.map((c) =>
      selectionCoveredLines(c.selection),
    );
    const blocks = mergeLineBlocks(rawBlocks, true);

    const operations: IIdentifiedSingleEditOperation[] = blocks.map((block) => {
      if (block.startLine === 1 && block.endLine === lineCount) {
        return { range: this.#model.getFullModelRange(), text: "" };
      }
      if (block.endLine < lineCount) {
        return {
          range: new Range(block.startLine, 1, block.endLine + 1, 1),
          text: "",
        };
      }
      const prevLine = block.startLine - 1;
      return {
        range: new Range(
          prevLine,
          this.#model.getLineMaxColumn(prevLine),
          block.endLine,
          this.#model.getLineMaxColumn(block.endLine),
        ),
        text: "",
      };
    });

    const cursorSnapshots = this.#cursors.map((c) => ({
      line: selectionCoveredLines(c.selection).startLine,
      column: c.selection.positionColumn,
    }));

    this.#executeEdits(
      operations,
      () => {
        const newLineCount = this.#model.getLineCount();
        return cursorSnapshots.map((snap) => {
          let removedBefore = 0;
          for (const block of blocks) {
            if (block.endLine < snap.line) {
              removedBefore += block.endLine - block.startLine + 1;
            } else {
              removedBefore += snap.line - block.startLine;
              break;
            }
          }
          const targetLine = Math.max(
            1,
            Math.min(newLineCount, snap.line - removedBefore),
          );
          const content = this.#model.getLineContent(targetLine);
          const targetCol = snapToGraphemeBoundary(content, snap.column);
          return new Selection(targetLine, targetCol, targetLine, targetCol);
        });
      },
      "deleteLines",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Duplicates all lines covered by the current cursor(s) either `"up"`
   * (keeping cursors on the original upper copy) or `"down"` (moving cursors
   * to the duplicated lower copy).
   */
  duplicateLines(direction: "up" | "down"): void {
    if (this.#disposed || this.#readOnly) return;
    const eol = this.#model.getEOL();
    const rawBlocks = this.#cursors.map((c) =>
      selectionCoveredLines(c.selection),
    );
    const blocks = mergeLineBlocks(rawBlocks, false);

    const operations: IIdentifiedSingleEditOperation[] = blocks.map((block) => {
      const endMaxCol = this.#model.getLineMaxColumn(block.endLine);
      const text = this.#model.getValueInRange(
        new Range(block.startLine, 1, block.endLine, endMaxCol),
      );
      return {
        range: new Range(block.endLine, endMaxCol, block.endLine, endMaxCol),
        text: eol + text,
      };
    });

    const snapshots = this.#cursors.map((c) => ({
      selection: c.selection,
      block: selectionCoveredLines(c.selection),
    }));

    this.#executeEdits(
      operations,
      () =>
        snapshots.map(({ selection: sel, block: cursorBlock }) => {
          let lineShift = 0;
          for (const block of blocks) {
            if (block.endLine < cursorBlock.startLine) {
              lineShift += block.endLine - block.startLine + 1;
            } else {
              if (direction === "down") {
                lineShift += block.endLine - block.startLine + 1;
              }
              break;
            }
          }
          return new Selection(
            sel.selectionStartLineNumber + lineShift,
            sel.selectionStartColumn,
            sel.positionLineNumber + lineShift,
            sel.positionColumn,
          );
        }),
      direction === "up" ? "duplicateLinesUp" : "duplicateLinesDown",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Moves all lines covered by the current cursor(s) one line `"up"` or
   * `"down"`, preserving relative selections.
   */
  moveLines(direction: "up" | "down"): void {
    if (this.#disposed || this.#readOnly) return;
    const lineCount = this.#model.getLineCount();
    const eol = this.#model.getEOL();
    const rawBlocks = this.#cursors.map((c) =>
      selectionCoveredLines(c.selection),
    );
    const blocks = mergeLineBlocks(rawBlocks, true);

    const movableBlocks = blocks.filter((b) =>
      direction === "up" ? b.startLine > 1 : b.endLine < lineCount,
    );
    if (movableBlocks.length === 0) {
      return;
    }

    const operations: IIdentifiedSingleEditOperation[] = movableBlocks.map(
      (block) => {
        const blockEndMaxCol = this.#model.getLineMaxColumn(block.endLine);
        const blockText = this.#model.getValueInRange(
          new Range(block.startLine, 1, block.endLine, blockEndMaxCol),
        );
        if (direction === "up") {
          const aboveLine = block.startLine - 1;
          const aboveText = this.#model.getLineContent(aboveLine);
          return {
            range: new Range(aboveLine, 1, block.endLine, blockEndMaxCol),
            text: blockText + eol + aboveText,
          };
        }
        const belowLine = block.endLine + 1;
        const belowText = this.#model.getLineContent(belowLine);
        return {
          range: new Range(
            block.startLine,
            1,
            belowLine,
            this.#model.getLineMaxColumn(belowLine),
          ),
          text: belowText + eol + blockText,
        };
      },
    );

    const delta = direction === "up" ? -1 : 1;
    const snapshots = this.#cursors.map((c) => ({
      selection: c.selection,
      block: selectionCoveredLines(c.selection),
    }));

    this.#executeEdits(
      operations,
      () =>
        snapshots.map(({ selection: sel, block: cursorBlock }) => {
          const moved = movableBlocks.some(
            (b) =>
              b.startLine <= cursorBlock.startLine &&
              b.endLine >= cursorBlock.endLine,
          );
          if (!moved) {
            return sel;
          }
          return new Selection(
            sel.selectionStartLineNumber + delta,
            sel.selectionStartColumn,
            sel.positionLineNumber + delta,
            sel.positionColumn,
          );
        }),
      direction === "up" ? "moveLinesUp" : "moveLinesDown",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Inserts a new indented line immediately above each unique line containing
   * a cursor and places cursors on the newly inserted lines.
   */
  insertLineAbove(): void {
    if (this.#disposed || this.#readOnly) return;
    const eol = this.#model.getEOL();
    const uniqueLines: number[] = [];
    const seen = new Set<number>();
    for (const entry of this.#cursors) {
      const line = entry.selection.startLineNumber;
      if (!seen.has(line)) {
        seen.add(line);
        uniqueLines.push(line);
      }
    }

    const indents = uniqueLines.map((line) =>
      getLeadingWhitespace(this.#model.getLineContent(line)),
    );
    const operations: IIdentifiedSingleEditOperation[] = uniqueLines.map(
      (line, idx) => ({
        range: new Range(line, 1, line, 1),
        text: indents[idx] + eol,
      }),
    );

    this.#executeEdits(
      operations,
      (inverseEdits) =>
        inverseEdits.map((inv, idx) => {
          const targetLine = inv.range.startLineNumber;
          const targetCol = indents[idx].length + 1;
          return new Selection(targetLine, targetCol, targetLine, targetCol);
        }),
      "insertLineAbove",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Inserts a new indented line immediately below each unique line containing
   * a cursor and places cursors on the newly inserted lines.
   */
  insertLineBelow(): void {
    if (this.#disposed || this.#readOnly) return;
    const eol = this.#model.getEOL();
    const uniqueLines: number[] = [];
    const seen = new Set<number>();
    for (const entry of this.#cursors) {
      const line = entry.selection.endLineNumber;
      if (!seen.has(line)) {
        seen.add(line);
        uniqueLines.push(line);
      }
    }

    const operations: IIdentifiedSingleEditOperation[] = uniqueLines.map(
      (line) => {
        const content = this.#model.getLineContent(line);
        const indent = getLeadingWhitespace(content);
        const maxCol = content.length + 1;
        return {
          range: new Range(line, maxCol, line, maxCol),
          text: eol + indent,
        };
      },
    );

    this.#executeEdits(
      operations,
      (inverseEdits) =>
        inverseEdits.map((inv) => {
          const end = inv.range.getEndPosition();
          return Selection.fromPositions(end, end);
        }),
      "insertLineBelow",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Indents every line spanned by the current selection(s) by one indentation
   * level according to `insertSpaces` and `tabSize`.
   */
  indentLines(): void {
    if (this.#disposed || this.#readOnly) return;
    const targetLines = this.#collectUniqueCoveredLines();
    const indentStr = this.#getInsertSpaces()
      ? " ".repeat(this.#getTabSize())
      : "\t";
    const addLen = indentStr.length;

    const indentedSet = new Set<number>(targetLines);
    const operations: IIdentifiedSingleEditOperation[] = targetLines.map(
      (line) => ({
        range: new Range(line, 1, line, 1),
        text: indentStr,
      }),
    );

    const beforeSelections = this.getSelections();
    this.#executeEdits(
      operations,
      () =>
        beforeSelections.map((sel) => {
          const startCol = indentedSet.has(sel.selectionStartLineNumber)
            ? sel.selectionStartColumn + addLen
            : sel.selectionStartColumn;
          const posCol = indentedSet.has(sel.positionLineNumber)
            ? sel.positionColumn + addLen
            : sel.positionColumn;
          return new Selection(
            sel.selectionStartLineNumber,
            startCol,
            sel.positionLineNumber,
            posCol,
          );
        }),
      "indentLines",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Outdents every line spanned by the current selection(s) by up to one tab
   * stop (one leading tab character or up to `tabSize` leading spaces).
   */
  outdentLines(): void {
    if (this.#disposed || this.#readOnly) return;
    const targetLines = this.#collectUniqueCoveredLines();
    const tabSize = this.#getTabSize();

    const operations: IIdentifiedSingleEditOperation[] = [];
    const removedByLine = new Map<number, number>();

    for (const line of targetLines) {
      const content = this.#model.getLineContent(line);
      if (content.length === 0) {
        continue;
      }
      let removed = 0;
      if (content.charCodeAt(0) === CHAR_TAB) {
        removed = 1;
      } else {
        while (
          removed < tabSize &&
          removed < content.length &&
          content.charCodeAt(removed) === CHAR_SPACE
        ) {
          removed++;
        }
      }
      if (removed > 0) {
        removedByLine.set(line, removed);
        operations.push({
          range: new Range(line, 1, line, 1 + removed),
          text: "",
        });
      }
    }

    if (operations.length === 0) {
      return;
    }

    const beforeSelections = this.getSelections();
    this.#executeEdits(
      operations,
      () =>
        beforeSelections.map((sel) => {
          const startRemoved =
            removedByLine.get(sel.selectionStartLineNumber) ?? 0;
          const posRemoved = removedByLine.get(sel.positionLineNumber) ?? 0;
          return new Selection(
            sel.selectionStartLineNumber,
            Math.max(1, sel.selectionStartColumn - startRemoved),
            sel.positionLineNumber,
            Math.max(1, sel.positionColumn - posRemoved),
          );
        }),
      "outdentLines",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Toggles single-line comments using `lineCommentToken` across all lines
   * spanned by the current selection(s).
   */
  toggleLineComment(lineCommentToken: string): void {
    if (this.#disposed || this.#readOnly) return;
    const token = lineCommentToken.trim();
    if (token.length === 0) return;

    const targetLines = this.#collectUniqueCoveredLines();
    const nonEmptyLines = targetLines.filter(
      (line) => this.#model.getLineFirstNonWhitespaceColumn(line) > 0,
    );
    const linesToInspect =
      nonEmptyLines.length > 0 ? nonEmptyLines : targetLines;

    const allCommented =
      nonEmptyLines.length > 0 &&
      linesToInspect.every((line) => {
        const content = this.#model.getLineContent(line);
        const firstNonWs = this.#model.getLineFirstNonWhitespaceColumn(line);
        return content.startsWith(token, firstNonWs - 1);
      });

    const operations: IIdentifiedSingleEditOperation[] = [];
    const lineAdjustments = new Map<
      number,
      {
        readonly startCol: number;
        readonly removedLen: number;
        readonly addedLen: number;
      }
    >();

    if (allCommented) {
      for (const line of targetLines) {
        const firstNonWs = this.#model.getLineFirstNonWhitespaceColumn(line);
        if (firstNonWs === 0) {
          continue;
        }
        const content = this.#model.getLineContent(line);
        const idx = firstNonWs - 1;
        const hasTrailingSpace =
          idx + token.length < content.length &&
          content.charCodeAt(idx + token.length) === CHAR_SPACE;
        const removeLen = token.length + (hasTrailingSpace ? 1 : 0);
        operations.push({
          range: new Range(line, firstNonWs, line, firstNonWs + removeLen),
          text: "",
        });
        lineAdjustments.set(line, {
          startCol: firstNonWs,
          removedLen: removeLen,
          addedLen: 0,
        });
      }
    } else {
      let minIndentCol = Number.POSITIVE_INFINITY;
      for (const line of nonEmptyLines) {
        const firstNonWs = this.#model.getLineFirstNonWhitespaceColumn(line);
        if (firstNonWs < minIndentCol) {
          minIndentCol = firstNonWs;
        }
      }
      if (!Number.isFinite(minIndentCol)) {
        minIndentCol = 1;
      }

      const insertText = `${token} `;
      const linesToComment =
        nonEmptyLines.length > 0 ? nonEmptyLines : targetLines;
      for (const line of linesToComment) {
        const maxCol = this.#model.getLineMaxColumn(line);
        const insertCol = Math.min(minIndentCol, maxCol);
        operations.push({
          range: new Range(line, insertCol, line, insertCol),
          text: insertText,
        });
        lineAdjustments.set(line, {
          startCol: insertCol,
          removedLen: 0,
          addedLen: insertText.length,
        });
      }
    }

    const beforeSelections = this.getSelections();
    this.#executeEdits(
      operations,
      () =>
        beforeSelections.map((sel) => {
          const startAdj = lineAdjustments.get(sel.selectionStartLineNumber);
          const posAdj = lineAdjustments.get(sel.positionLineNumber);
          const newStartCol = startAdj
            ? clampColumnAfterEdit(
                sel.selectionStartColumn,
                startAdj.startCol,
                startAdj.removedLen,
                startAdj.addedLen,
              )
            : sel.selectionStartColumn;
          const newPosCol = posAdj
            ? clampColumnAfterEdit(
                sel.positionColumn,
                posAdj.startCol,
                posAdj.removedLen,
                posAdj.addedLen,
              )
            : sel.positionColumn;
          return new Selection(
            sel.selectionStartLineNumber,
            newStartCol,
            sel.positionLineNumber,
            newPosCol,
          );
        }),
      "toggleLineComment",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Toggles block comments delimited by `openToken` and `closeToken` around
   * each cursor selection.
   */
  toggleBlockComment(openToken: string, closeToken: string): void {
    if (this.#disposed || this.#readOnly) return;
    if (openToken.length === 0 || closeToken.length === 0) return;

    const openWithSpace = /\s$/.test(openToken) ? openToken : `${openToken} `;
    const closeWithSpace = /^\s/.test(closeToken)
      ? closeToken
      : ` ${closeToken}`;

    interface BlockPlan {
      readonly op: IIdentifiedSingleEditOperation;
      readonly cursorIndex: number;
      readonly isCollapsedInsert: boolean;
      readonly collapsedOffset: number;
      readonly direction: SelectionDirection;
    }

    const plans: BlockPlan[] = [];
    for (let i = 0; i < this.#cursors.length; i++) {
      const sel = this.#cursors[i].selection;
      const selectedText = this.#model.getValueInRange(sel);

      // Case 1: Selected text itself begins with openToken and ends with closeToken.
      if (
        selectedText.length >= openToken.length + closeToken.length &&
        selectedText.startsWith(openToken) &&
        selectedText.endsWith(closeToken)
      ) {
        let inner = selectedText.slice(
          openToken.length,
          selectedText.length - closeToken.length,
        );
        if (inner.startsWith(" ") && inner.endsWith(" ") && inner.length >= 2) {
          inner = inner.slice(1, inner.length - 1);
        }
        plans.push({
          op: { range: sel, text: inner },
          cursorIndex: i,
          isCollapsedInsert: false,
          collapsedOffset: 0,
          direction: sel.getDirection(),
        });
        continue;
      }

      // Case 2: Selection is immediately surrounded by openToken / closeToken.
      const startLineContent = this.#model.getLineContent(sel.startLineNumber);
      const endLineContent = this.#model.getLineContent(sel.endLineNumber);
      const beforeSlice = startLineContent.slice(0, sel.startColumn - 1);
      const afterSlice = endLineContent.slice(sel.endColumn - 1);

      let matchedOpenLen = 0;
      let matchedCloseLen = 0;
      if (
        beforeSlice.endsWith(openWithSpace) &&
        afterSlice.startsWith(closeWithSpace)
      ) {
        matchedOpenLen = openWithSpace.length;
        matchedCloseLen = closeWithSpace.length;
      } else if (
        beforeSlice.endsWith(openToken) &&
        afterSlice.startsWith(closeToken)
      ) {
        matchedOpenLen = openToken.length;
        matchedCloseLen = closeToken.length;
      }

      if (matchedOpenLen > 0 && matchedCloseLen > 0) {
        const expandedRange = new Range(
          sel.startLineNumber,
          sel.startColumn - matchedOpenLen,
          sel.endLineNumber,
          sel.endColumn + matchedCloseLen,
        );
        plans.push({
          op: { range: expandedRange, text: selectedText },
          cursorIndex: i,
          isCollapsedInsert: false,
          collapsedOffset: 0,
          direction: sel.getDirection(),
        });
        continue;
      }

      // Case 3: Wrap selection (or insert empty block comment at collapsed cursor).
      if (sel.isEmpty()) {
        const text = `${openWithSpace}${closeWithSpace}`;
        plans.push({
          op: { range: sel, text },
          cursorIndex: i,
          isCollapsedInsert: true,
          collapsedOffset: openWithSpace.length,
          direction: SelectionDirection.LTR,
        });
      } else {
        const text = `${openWithSpace}${selectedText}${closeWithSpace}`;
        plans.push({
          op: { range: sel, text },
          cursorIndex: i,
          isCollapsedInsert: false,
          collapsedOffset: 0,
          direction: sel.getDirection(),
        });
      }
    }

    // Filter out any plans whose expanded ranges overlap an earlier plan.
    const sortedByRange = [...plans].sort((a, b) =>
      Range.compareRangesUsingStarts(a.op.range, b.op.range),
    );
    const nonOverlapping: BlockPlan[] = [];
    for (const plan of sortedByRange) {
      const prev = nonOverlapping[nonOverlapping.length - 1];
      if (
        prev !== undefined &&
        Position.compare(
          Range.lift(plan.op.range).getStartPosition(),
          Range.lift(prev.op.range).getEndPosition(),
        ) < 0
      ) {
        continue;
      }
      nonOverlapping.push(plan);
    }

    // Restore cursor index ordering so index 0 stays primary.
    nonOverlapping.sort((a, b) => a.cursorIndex - b.cursorIndex);
    const operations = nonOverlapping.map((p) => p.op);

    this.#executeEdits(
      operations,
      (inverseEdits) =>
        inverseEdits.map((inv, idx) => {
          const plan = nonOverlapping[idx];
          if (plan.isCollapsedInsert) {
            const pos = new Position(
              inv.range.startLineNumber,
              inv.range.startColumn + plan.collapsedOffset,
            );
            return Selection.fromPositions(pos, pos);
          }
          return Selection.fromRange(inv.range, plan.direction);
        }),
      "toggleBlockComment",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Joins selected lines (or the current line with the following line when a
   * selection does not span multiple lines), collapsing leading indentation on
   * joined lines to a single space.
   */
  joinLines(): void {
    if (this.#disposed || this.#readOnly) return;
    const lineCount = this.#model.getLineCount();

    const rawBlocks: LineBlock[] = [];
    for (const { selection: sel } of this.#cursors) {
      if (sel.startLineNumber === sel.endLineNumber) {
        if (sel.startLineNumber < lineCount) {
          rawBlocks.push({
            startLine: sel.startLineNumber,
            endLine: sel.startLineNumber + 1,
          });
        }
      } else {
        const covered = selectionCoveredLines(sel);
        if (covered.endLine > covered.startLine) {
          rawBlocks.push(covered);
        } else if (covered.startLine < lineCount) {
          rawBlocks.push({
            startLine: covered.startLine,
            endLine: covered.startLine + 1,
          });
        }
      }
    }

    if (rawBlocks.length === 0) {
      return;
    }

    const blocks = mergeLineBlocks(rawBlocks, false);
    const primaryStartLine = this.#cursors[0].selection.startLineNumber;
    const primaryBlockIdx = blocks.findIndex(
      (b) => primaryStartLine >= b.startLine && primaryStartLine <= b.endLine,
    );

    const operations: IIdentifiedSingleEditOperation[] = [];
    const joinColumns: number[] = [];

    for (const block of blocks) {
      const firstLine = this.#model.getLineContent(block.startLine);
      let joined = firstLine.replace(/[ \t]+$/, "");
      let lastJoinCol = joined.length + 1;

      for (let line = block.startLine + 1; line <= block.endLine; line++) {
        const nextLine = this.#model
          .getLineContent(line)
          .replace(/^[ \t]+/, "")
          .replace(/[ \t]+$/, "");
        if (nextLine.length > 0) {
          lastJoinCol = joined.length + 1;
          joined = joined.length > 0 ? `${joined} ${nextLine}` : nextLine;
        } else {
          lastJoinCol = joined.length + 1;
        }
      }

      operations.push({
        range: new Range(
          block.startLine,
          1,
          block.endLine,
          this.#model.getLineMaxColumn(block.endLine),
        ),
        text: joined,
      });
      joinColumns.push(lastJoinCol);
    }

    this.#executeEdits(
      operations,
      (inverseEdits) => {
        const selections = inverseEdits.map((inv, idx) => {
          const targetLine = inv.range.startLineNumber;
          const targetCol = Math.min(
            joinColumns[idx],
            this.#model.getLineMaxColumn(targetLine),
          );
          return new Selection(targetLine, targetCol, targetLine, targetCol);
        });
        if (primaryBlockIdx > 0 && primaryBlockIdx < selections.length) {
          const primarySel = selections[primaryBlockIdx];
          return [
            primarySel,
            ...selections.filter((_, idx) => idx !== primaryBlockIdx),
          ];
        }
        return selections;
      },
      "joinLines",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Deterministically sorts the selected multi-line range(s) lexicographically
   * in ascending order (or descending when `descending` is `true`). When no
   * selection spans multiple lines, sorts the entire document.
   */
  sortLines(descending = false): void {
    if (this.#disposed || this.#readOnly) return;
    const lineCount = this.#model.getLineCount();
    const eol = this.#model.getEOL();

    const multiLineBlocks: LineBlock[] = [];
    for (const { selection: sel } of this.#cursors) {
      const covered = selectionCoveredLines(sel);
      if (covered.endLine > covered.startLine) {
        multiLineBlocks.push(covered);
      }
    }

    const blocks =
      multiLineBlocks.length > 0
        ? mergeLineBlocks(multiLineBlocks, false)
        : lineCount > 1
          ? [{ startLine: 1, endLine: lineCount }]
          : [];

    if (blocks.length === 0) {
      return;
    }

    const operations: IIdentifiedSingleEditOperation[] = [];
    for (const block of blocks) {
      const lines: string[] = [];
      for (let line = block.startLine; line <= block.endLine; line++) {
        lines.push(this.#model.getLineContent(line));
      }
      const sorted = [...lines].sort((a, b) => {
        const cmp = a < b ? -1 : a > b ? 1 : 0;
        return descending ? -cmp : cmp;
      });
      let changed = false;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i] !== sorted[i]) {
          changed = true;
          break;
        }
      }
      if (!changed) {
        continue;
      }
      operations.push({
        range: new Range(
          block.startLine,
          1,
          block.endLine,
          this.#model.getLineMaxColumn(block.endLine),
        ),
        text: sorted.join(eol),
      });
    }

    if (operations.length === 0) {
      return;
    }

    const beforeSelections = this.getSelections();
    this.#executeEdits(
      operations,
      () => beforeSelections.map((sel) => this.#validateSelection(sel)),
      descending ? "sortLinesDescending" : "sortLinesAscending",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Trims trailing spaces and tabs from every line in the document.
   */
  trimTrailingWhitespace(): void {
    if (this.#disposed || this.#readOnly) return;
    const lineCount = this.#model.getLineCount();
    const operations: IIdentifiedSingleEditOperation[] = [];

    for (let line = 1; line <= lineCount; line++) {
      const len = this.#model.getLineLength(line);
      if (len === 0) {
        continue;
      }
      const lastNonWs = this.#model.getLineLastNonWhitespaceColumn(line);
      if (lastNonWs === 0) {
        operations.push({
          range: new Range(line, 1, line, len + 1),
          text: "",
        });
      } else if (lastNonWs <= len) {
        operations.push({
          range: new Range(line, lastNonWs, line, len + 1),
          text: "",
        });
      }
    }

    if (operations.length === 0) {
      return;
    }

    const beforeSelections = this.getSelections();
    this.#executeEdits(
      operations,
      () => beforeSelections.map((sel) => this.#validateSelection(sel)),
      "trimTrailingWhitespace",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Transposes (swaps) the two grapheme clusters surrounding each collapsed
   * cursor, or the last two grapheme clusters on the line when at end of line.
   */
  transpose(): void {
    if (this.#disposed || this.#readOnly) return;

    interface TransposePlan {
      readonly op: IIdentifiedSingleEditOperation;
      readonly cursorIndex: number;
    }

    const plans: TransposePlan[] = [];
    for (let i = 0; i < this.#cursors.length; i++) {
      const sel = this.#cursors[i].selection;
      if (!sel.isEmpty()) {
        continue;
      }
      const pos = sel.getPosition();
      const line = this.#model.getLineContent(pos.lineNumber);
      if (line.length === 0 || pos.column === 1) {
        continue;
      }

      let leftStart: number;
      let mid: number;
      let rightEnd: number;

      if (pos.column > line.length) {
        // End of line: swap the last two grapheme clusters.
        rightEnd = line.length + 1;
        mid = prevGraphemeColumn(line, rightEnd);
        if (mid <= 1) {
          continue;
        }
        leftStart = prevGraphemeColumn(line, mid);
      } else {
        mid = pos.column;
        leftStart = prevGraphemeColumn(line, mid);
        rightEnd = nextGraphemeColumn(line, mid);
      }

      const leftText = line.slice(leftStart - 1, mid - 1);
      const rightText = line.slice(mid - 1, rightEnd - 1);
      plans.push({
        op: {
          range: new Range(pos.lineNumber, leftStart, pos.lineNumber, rightEnd),
          text: rightText + leftText,
        },
        cursorIndex: i,
      });
    }

    if (plans.length === 0) {
      return;
    }

    const sortedByRange = [...plans].sort((a, b) =>
      Range.compareRangesUsingStarts(a.op.range, b.op.range),
    );
    const nonOverlapping: TransposePlan[] = [];
    for (const plan of sortedByRange) {
      const prev = nonOverlapping[nonOverlapping.length - 1];
      if (
        prev !== undefined &&
        Position.compare(
          Range.lift(plan.op.range).getStartPosition(),
          Range.lift(prev.op.range).getEndPosition(),
        ) < 0
      ) {
        continue;
      }
      nonOverlapping.push(plan);
    }

    nonOverlapping.sort((a, b) => a.cursorIndex - b.cursorIndex);
    const operations = nonOverlapping.map((p) => p.op);
    const beforeSelections = this.getSelections();
    const planByCursor = new Map<number, number>();
    nonOverlapping.forEach((p, idx) => {
      planByCursor.set(p.cursorIndex, idx);
    });

    this.#executeEdits(
      operations,
      (inverseEdits) =>
        beforeSelections.map((sel, cursorIdx) => {
          const opIdx = planByCursor.get(cursorIdx);
          if (opIdx === undefined) {
            return this.#validateSelection(sel);
          }
          const end = inverseEdits[opIdx].range.getEndPosition();
          return Selection.fromPositions(end, end);
        }),
      "transpose",
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Transforms the case of each active selection (or the word at each collapsed
   * cursor) to `"upper"`, `"lower"`, or `"title"` case.
   */
  transformCase(mode: "upper" | "lower" | "title"): void {
    if (this.#disposed || this.#readOnly) return;

    interface CasePlan {
      readonly range: Range;
      readonly transformed: string;
      readonly cursorIndex: number;
      readonly wasEmpty: boolean;
      readonly originalSelection: Selection;
    }

    const rawPlans: CasePlan[] = [];
    for (let i = 0; i < this.#cursors.length; i++) {
      const sel = this.#cursors[i].selection;
      const wasEmpty = sel.isEmpty();
      const targetRange = wasEmpty
        ? this.#getWordRangeAtPosition(sel.getPosition())
        : Range.lift(sel);
      if (targetRange === null) {
        continue;
      }
      const text = this.#model.getValueInRange(targetRange);
      let transformed: string;
      if (mode === "upper") {
        transformed = text.toUpperCase();
      } else if (mode === "lower") {
        transformed = text.toLowerCase();
      } else {
        transformed = toTitleCase(text);
      }
      if (transformed === text) {
        continue;
      }
      rawPlans.push({
        range: targetRange,
        transformed,
        cursorIndex: i,
        wasEmpty,
        originalSelection: sel,
      });
    }

    if (rawPlans.length === 0) {
      return;
    }

    // Deduplicate identical or overlapping target ranges (e.g. multiple
    // collapsed cursors inside the same word).
    const sorted = [...rawPlans].sort((a, b) =>
      Range.compareRangesUsingStarts(a.range, b.range),
    );
    const deduped: CasePlan[] = [];
    for (const plan of sorted) {
      const prev = deduped[deduped.length - 1];
      if (
        prev !== undefined &&
        Position.compare(
          plan.range.getStartPosition(),
          prev.range.getEndPosition(),
        ) < 0
      ) {
        continue;
      }
      deduped.push(plan);
    }

    deduped.sort((a, b) => a.cursorIndex - b.cursorIndex);
    const operations: IIdentifiedSingleEditOperation[] = deduped.map((p) => ({
      range: p.range,
      text: p.transformed,
    }));

    const beforeSelections = this.getSelections();
    const planByCursor = new Map<
      number,
      { readonly opIdx: number; readonly plan: CasePlan }
    >();
    deduped.forEach((plan, opIdx) => {
      planByCursor.set(plan.cursorIndex, { opIdx, plan });
    });

    this.#executeEdits(
      operations,
      (inverseEdits) =>
        beforeSelections.map((sel, cursorIdx) => {
          const entry = planByCursor.get(cursorIdx);
          if (entry === undefined || entry.plan.wasEmpty) {
            return this.#validateSelection(sel);
          }
          return Selection.fromRange(
            inverseEdits[entry.opIdx].range,
            entry.plan.originalSelection.getDirection(),
          );
        }),
      `transformCase:${mode}`,
      CursorChangeReason.NotSet,
    );
  }

  /**
   * Delegates undo to the underlying model and restores the recorded pre-edit
   * cursor selections with {@link CursorChangeReason.Undo}.
   *
   * Returns `true` if an undo step was performed, `false` otherwise.
   */
  undo(): boolean {
    if (this.#disposed || this.#readOnly || !this.#model.canUndo()) {
      return false;
    }

    this.#isHandlingModelEdit = true;
    let restored: readonly Selection[] | null = null;
    try {
      restored = this.#model.undo();
    } finally {
      this.#isHandlingModelEdit = false;
    }

    if (restored !== null && restored.length > 0) {
      const entries: CursorEntry[] = restored.map((sel) => ({
        selection: sel,
        leftoverVisibleColumn: 0,
      }));
      this.#commitEntries(entries, "undo", CursorChangeReason.Undo);
    } else {
      this.#recoverCursors("undo", CursorChangeReason.Undo);
    }
    return true;
  }

  /**
   * Delegates redo to the underlying model and restores the recorded post-edit
   * cursor selections with {@link CursorChangeReason.Redo}.
   *
   * Returns `true` if a redo step was performed, `false` otherwise.
   */
  redo(): boolean {
    if (this.#disposed || this.#readOnly || !this.#model.canRedo()) {
      return false;
    }

    this.#isHandlingModelEdit = true;
    let restored: readonly Selection[] | null = null;
    try {
      restored = this.#model.redo();
    } finally {
      this.#isHandlingModelEdit = false;
    }

    if (restored !== null && restored.length > 0) {
      const entries: CursorEntry[] = restored.map((sel) => ({
        selection: sel,
        leftoverVisibleColumn: 0,
      }));
      this.#commitEntries(entries, "redo", CursorChangeReason.Redo);
    } else {
      this.#recoverCursors("redo", CursorChangeReason.Redo);
    }
    return true;
  }

  /**
   * Disposes model subscriptions and event signals owned by this controller.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#modelChangeSub.dispose();
    this.#onDidChangeCursorPosition.dispose();
    this.#onDidChangeCursorSelection.dispose();
  }

  #getTabSize(): number {
    return this.#explicitTabSize ?? this.#model.getOptions().tabSize;
  }

  #getInsertSpaces(): boolean {
    return this.#explicitInsertSpaces ?? this.#model.getOptions().insertSpaces;
  }

  #handleModelContentChanged(event: IModelContentChangedEvent): void {
    if (event.isFlush) {
      this.#commitEntries(
        [
          {
            selection: new Selection(1, 1, 1, 1),
            leftoverVisibleColumn: 0,
          },
        ],
        "model",
        CursorChangeReason.ContentFlush,
        true,
      );
      return;
    }
    if (!this.#isHandlingModelEdit) {
      this.#recoverCursors(
        "modelChange",
        CursorChangeReason.RecoverFromMarkers,
      );
    }
  }

  #recoverCursors(source: string, reason: CursorChangeReason): void {
    const entries: CursorEntry[] = this.#cursors.map((c) => ({
      selection: c.selection,
      leftoverVisibleColumn: 0,
    }));
    this.#commitEntries(entries, source, reason);
  }

  #validateSelection(sel: Selection): Selection {
    const anchor = this.#model.validatePosition(sel.getSelectionStart());
    const active = this.#model.validatePosition(sel.getPosition());
    return new Selection(
      anchor.lineNumber,
      anchor.column,
      active.lineNumber,
      active.column,
    );
  }

  #normalizeEntries(raw: readonly CursorEntry[]): CursorEntry[] {
    const tagged: TaggedCursorEntry[] = raw.map((entry, idx) => ({
      selection: this.#validateSelection(entry.selection),
      leftoverVisibleColumn: entry.leftoverVisibleColumn,
      isPrimary: idx === 0,
    }));

    tagged.sort((a, b) => {
      const cmp = Range.compareRangesUsingStarts(a.selection, b.selection);
      if (cmp !== 0) return cmp;
      return (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0);
    });

    const merged: TaggedCursorEntry[] = [tagged[0]];
    for (let i = 1; i < tagged.length; i++) {
      const curr = tagged[i];
      const prev = merged[merged.length - 1];
      if (shouldMergeSortedSelections(prev.selection, curr.selection)) {
        merged[merged.length - 1] = mergeTwoTaggedEntries(prev, curr);
      } else {
        merged.push(curr);
      }
    }

    const primaryIdx = merged.findIndex((e) => e.isPrimary);
    const primary = merged[primaryIdx];
    const result: CursorEntry[] = [
      {
        selection: primary.selection,
        leftoverVisibleColumn: primary.leftoverVisibleColumn,
      },
    ];
    for (let i = 0; i < merged.length; i++) {
      if (i === primaryIdx) continue;
      result.push({
        selection: merged[i].selection,
        leftoverVisibleColumn: merged[i].leftoverVisibleColumn,
      });
    }
    return result;
  }

  #commitEntries(
    rawEntries: readonly CursorEntry[],
    source: string,
    reason: CursorChangeReason,
    forceEmit = false,
  ): void {
    const prevSelections = this.#cursors.map((c) => c.selection);
    const normalized = this.#normalizeEntries(rawEntries);
    const nextSelections = normalized.map((c) => c.selection);

    this.#cursors = normalized;
    if (source !== "addSelectionToNextFindMatch") {
      this.#lastMatchPosition = null;
    }

    const selectionsChanged = !Selection.selectionsArrEqual(
      prevSelections,
      nextSelections,
    );
    const positionsChanged = !selectionsPositionsEqual(
      prevSelections,
      nextSelections,
    );

    if (!forceEmit && !selectionsChanged && !positionsChanged) {
      return;
    }

    const primary = nextSelections[0];
    const secondaries = nextSelections.slice(1);

    if (forceEmit || positionsChanged) {
      this.#onDidChangeCursorPosition.fire({
        position: primary.getPosition(),
        secondaryPositions: secondaries.map((s) => s.getPosition()),
        reason,
        source,
      });
    }

    if (forceEmit || selectionsChanged) {
      this.#onDidChangeCursorSelection.fire({
        selection: primary,
        secondarySelections: secondaries,
        modelVersionId: this.#model.getVersionId(),
        reason,
        source,
      });
    }
  }

  #executeEdits(
    operations: readonly IIdentifiedSingleEditOperation[],
    computeSelections: (
      inverseEdits: readonly IValidEditOperation[],
    ) => readonly Selection[],
    source: string,
    reason: CursorChangeReason,
  ): void {
    const beforeSelections = this.getSelections();
    this.#isHandlingModelEdit = true;
    let computed: readonly Selection[] | null = null;
    try {
      computed = this.#model.pushEditOperations(
        beforeSelections,
        operations,
        (inverseEdits) => {
          const raw = computeSelections(inverseEdits);
          return this.#normalizeEntries(
            raw.map((selection) => ({
              selection,
              leftoverVisibleColumn: 0,
            })),
          ).map((entry) => entry.selection);
        },
        source,
      );
    } finally {
      this.#isHandlingModelEdit = false;
    }

    if (computed !== null && computed.length > 0) {
      this.#commitEntries(
        computed.map((selection) => ({
          selection,
          leftoverVisibleColumn: 0,
        })),
        source,
        reason,
      );
    }
  }

  #applyDeletePlan(plan: MergedDeletePlan, source: string): void {
    this.#executeEdits(
      plan.operations,
      (inverseEdits) =>
        plan.cursorToOpIndex.map((opIdx) => {
          const pos = inverseEdits[opIdx].range.getStartPosition();
          return Selection.fromPositions(pos, pos);
        }),
      source,
      CursorChangeReason.NotSet,
    );
  }

  #collectUniqueCoveredLines(): number[] {
    const lineSet = new Set<number>();
    for (const entry of this.#cursors) {
      const block = selectionCoveredLines(entry.selection);
      for (let line = block.startLine; line <= block.endLine; line++) {
        lineSet.add(line);
      }
    }
    return Array.from(lineSet).sort((a, b) => a - b);
  }

  #findWordLeft(pos: Position): Position {
    if (pos.column <= 1) {
      if (pos.lineNumber <= 1) {
        return new Position(1, 1);
      }
      const prevLine = pos.lineNumber - 1;
      return new Position(prevLine, this.#model.getLineMaxColumn(prevLine));
    }

    const line = this.#model.getLineContent(pos.lineNumber);
    let idx = Math.min(pos.column - 1, line.length);

    while (
      idx > 0 &&
      classifyChar(line.charAt(idx - 1), this.#wordSeparatorSet) ===
        CharClass.Whitespace
    ) {
      idx--;
    }
    if (idx === 0) {
      return new Position(pos.lineNumber, 1);
    }

    const cls = classifyChar(line.charAt(idx - 1), this.#wordSeparatorSet);
    while (
      idx > 0 &&
      classifyChar(line.charAt(idx - 1), this.#wordSeparatorSet) === cls
    ) {
      idx--;
    }
    return new Position(pos.lineNumber, snapToGraphemeBoundary(line, idx + 1));
  }

  #findWordRight(pos: Position): Position {
    const line = this.#model.getLineContent(pos.lineNumber);
    if (pos.column > line.length) {
      if (pos.lineNumber >= this.#model.getLineCount()) {
        return pos;
      }
      return new Position(pos.lineNumber + 1, 1);
    }

    let idx = Math.max(0, pos.column - 1);
    while (
      idx < line.length &&
      classifyChar(line.charAt(idx), this.#wordSeparatorSet) ===
        CharClass.Whitespace
    ) {
      idx++;
    }
    if (idx >= line.length) {
      return new Position(pos.lineNumber, line.length + 1);
    }

    const cls = classifyChar(line.charAt(idx), this.#wordSeparatorSet);
    while (
      idx < line.length &&
      classifyChar(line.charAt(idx), this.#wordSeparatorSet) === cls
    ) {
      idx++;
    }
    return new Position(pos.lineNumber, idx + 1);
  }

  #getWordRangeAtPosition(pos: Position): Range | null {
    const line = this.#model.getLineContent(pos.lineNumber);
    if (line.length === 0) {
      return null;
    }
    const idx = Math.min(pos.column - 1, line.length);
    let anchor = -1;

    if (
      idx < line.length &&
      classifyChar(line.charAt(idx), this.#wordSeparatorSet) ===
        CharClass.Regular
    ) {
      anchor = idx;
    } else if (
      idx > 0 &&
      classifyChar(line.charAt(idx - 1), this.#wordSeparatorSet) ===
        CharClass.Regular
    ) {
      anchor = idx - 1;
    }

    if (anchor === -1) {
      return null;
    }

    let start = anchor;
    while (
      start > 0 &&
      classifyChar(line.charAt(start - 1), this.#wordSeparatorSet) ===
        CharClass.Regular
    ) {
      start--;
    }

    let end = anchor + 1;
    while (
      end < line.length &&
      classifyChar(line.charAt(end), this.#wordSeparatorSet) ===
        CharClass.Regular
    ) {
      end++;
    }

    return new Range(pos.lineNumber, start + 1, pos.lineNumber, end + 1);
  }
}
