/**
 * Cursor change reasons, event types, controller options, and pure grapheme,
 * word, column-navigation, and multi-cursor normalization helpers for the
 * `@fourjs/ui` code editor subsystem.
 */

import {
  Position,
  Range,
  Selection,
  SelectionDirection,
  type IPosition,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type { IIdentifiedSingleEditOperation } from "../model/uri-events.js";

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
export const CHAR_SPACE = 32;

/** Horizontal tab character code (`'\t'`). */
export const CHAR_TAB = 9;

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
 * Configuration options for `CursorController`.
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

/** Internal cursor state pairing a selection with its desired column memory. */
export interface CursorEntry {
  readonly selection: Selection;
  readonly leftoverVisibleColumn: number;
}

/** Internal cursor entry tagged with primary-cursor identity for merging. */
export interface TaggedCursorEntry extends CursorEntry {
  readonly isPrimary: boolean;
}

/** Inclusive 1-based line interval covered by a cursor or selection. */
export interface LineBlock {
  readonly startLine: number;
  readonly endLine: number;
}

/** Merged deletion edit batch paired with per-cursor operation index mapping. */
export interface MergedDeletePlan {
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

/** Clamps a numeric parameter to a positive integer (`>= 1`). */
export function normalizePositiveInt(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  const floored = Math.floor(value);
  return floored >= 1 ? floored : 1;
}

/** Returns the 1-based column immediately preceding the grapheme at `column`. */
export function prevGraphemeColumn(line: string, column: number): number {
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

/** Returns the 1-based column immediately following the grapheme at `column`. */
export function nextGraphemeColumn(line: string, column: number): number {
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

/** Clamps and snaps `column` to a valid grapheme cluster boundary within `line`. */
export function snapToGraphemeBoundary(line: string, column: number): number {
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

/** Extracts leading space/tab indentation from `line` up to `maxLength`. */
export function getLeadingWhitespace(
  line: string,
  maxLength = line.length,
): string {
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

/** Computes the number of spaces needed to advance from `column` to the next tab stop. */
export function spacesToNextTabStop(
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

/** Returns `true` if two sorted selections overlap or duplicate and must merge. */
export function shouldMergeSortedSelections(
  a: Selection,
  b: Selection,
): boolean {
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

/** Merges two overlapping tagged cursor entries while preserving primary identity. */
export function mergeTwoTaggedEntries(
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

/** Checks whether two selection arrays have identical active cursor positions. */
export function selectionsPositionsEqual(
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

/** Returns the inclusive line span covered by `sel`, excluding a trailing column-1 end line. */
export function selectionCoveredLines(sel: Selection): LineBlock {
  const startLine = sel.startLineNumber;
  let endLine = sel.endLineNumber;
  if (!sel.isEmpty() && sel.endColumn === 1 && endLine > startLine) {
    endLine--;
  }
  return { startLine, endLine };
}

/** Sorts and coalesces overlapping (and optionally adjacent) line blocks. */
export function mergeLineBlocks(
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

/** Merges overlapping deletion ranges into non-overlapping edits with cursor index mapping. */
export function mergeDeleteRanges(ranges: readonly Range[]): MergedDeletePlan {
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

/** Converts each Unicode letter/digit run in `text` to title case. */
export function toTitleCase(text: string): string {
  return text.replace(/[\p{L}\p{N}]+/gu, (word) => {
    const first = word.charAt(0).toUpperCase();
    return first + word.slice(1).toLowerCase();
  });
}

/** Adjusts a single-line column position after an insertion or deletion at `editStartCol`. */
export function clampColumnAfterEdit(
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

/** Validates both endpoints of a selection against `model`, preserving direction. */
export function validateCursorSelection(
  model: ITextModel,
  sel: Selection,
): Selection {
  const anchor = model.validatePosition(sel.getSelectionStart());
  const active = model.validatePosition(sel.getPosition());
  return new Selection(
    anchor.lineNumber,
    anchor.column,
    active.lineNumber,
    active.column,
  );
}

/** Validates, sorts, merges overlapping selections, and keeps the primary cursor at index 0. */
export function normalizeCursorEntries(
  model: ITextModel,
  raw: readonly CursorEntry[],
): CursorEntry[] {
  const tagged: TaggedCursorEntry[] = raw.map((entry, idx) => ({
    selection: validateCursorSelection(model, entry.selection),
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

/** Collects all unique 1-based line numbers spanned by `cursors` in ascending order. */
export function collectUniqueCoveredLines(
  cursors: readonly CursorEntry[],
): number[] {
  const lineSet = new Set<number>();
  for (const entry of cursors) {
    const block = selectionCoveredLines(entry.selection);
    for (let line = block.startLine; line <= block.endLine; line++) {
      lineSet.add(line);
    }
  }
  return Array.from(lineSet).sort((a, b) => a - b);
}

/** Finds the previous word boundary position to the left of `pos`. */
export function findWordLeft(
  model: ITextModel,
  pos: Position,
  wordSeparatorSet: ReadonlySet<string>,
): Position {
  if (pos.column <= 1) {
    if (pos.lineNumber <= 1) {
      return new Position(1, 1);
    }
    const prevLine = pos.lineNumber - 1;
    return new Position(prevLine, model.getLineMaxColumn(prevLine));
  }

  const line = model.getLineContent(pos.lineNumber);
  let idx = Math.min(pos.column - 1, line.length);

  while (
    idx > 0 &&
    classifyChar(line.charAt(idx - 1), wordSeparatorSet) ===
      CharClass.Whitespace
  ) {
    idx--;
  }
  if (idx === 0) {
    return new Position(pos.lineNumber, 1);
  }

  const cls = classifyChar(line.charAt(idx - 1), wordSeparatorSet);
  while (
    idx > 0 &&
    classifyChar(line.charAt(idx - 1), wordSeparatorSet) === cls
  ) {
    idx--;
  }
  return new Position(pos.lineNumber, snapToGraphemeBoundary(line, idx + 1));
}

/** Finds the next word boundary position to the right of `pos`. */
export function findWordRight(
  model: ITextModel,
  pos: Position,
  wordSeparatorSet: ReadonlySet<string>,
): Position {
  const line = model.getLineContent(pos.lineNumber);
  if (pos.column > line.length) {
    if (pos.lineNumber >= model.getLineCount()) {
      return pos;
    }
    return new Position(pos.lineNumber + 1, 1);
  }

  let idx = Math.max(0, pos.column - 1);
  while (
    idx < line.length &&
    classifyChar(line.charAt(idx), wordSeparatorSet) === CharClass.Whitespace
  ) {
    idx++;
  }
  if (idx >= line.length) {
    return new Position(pos.lineNumber, line.length + 1);
  }

  const cls = classifyChar(line.charAt(idx), wordSeparatorSet);
  while (
    idx < line.length &&
    classifyChar(line.charAt(idx), wordSeparatorSet) === cls
  ) {
    idx++;
  }
  return new Position(pos.lineNumber, idx + 1);
}

/** Finds the word range under or immediately adjacent to `pos`, or `null`. */
export function getWordRangeAtPosition(
  model: ITextModel,
  pos: Position,
  wordSeparatorSet: ReadonlySet<string>,
): Range | null {
  const line = model.getLineContent(pos.lineNumber);
  if (line.length === 0) {
    return null;
  }
  const idx = Math.min(pos.column - 1, line.length);
  let anchor = -1;

  if (
    idx < line.length &&
    classifyChar(line.charAt(idx), wordSeparatorSet) === CharClass.Regular
  ) {
    anchor = idx;
  } else if (
    idx > 0 &&
    classifyChar(line.charAt(idx - 1), wordSeparatorSet) === CharClass.Regular
  ) {
    anchor = idx - 1;
  }

  if (anchor === -1) {
    return null;
  }

  let start = anchor;
  while (
    start > 0 &&
    classifyChar(line.charAt(start - 1), wordSeparatorSet) === CharClass.Regular
  ) {
    start--;
  }

  let end = anchor + 1;
  while (
    end < line.length &&
    classifyChar(line.charAt(end), wordSeparatorSet) === CharClass.Regular
  ) {
    end++;
  }

  return new Range(pos.lineNumber, start + 1, pos.lineNumber, end + 1);
}

/** Computes next cursor entries for moving one grapheme left. */
export function computeMoveLeft(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  inSelectionMode: boolean,
): CursorEntry[] {
  return cursors.map(({ selection: sel }) => {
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
      const line = model.getLineContent(pos.lineNumber);
      target = new Position(
        pos.lineNumber,
        prevGraphemeColumn(line, pos.column),
      );
    } else if (pos.lineNumber > 1) {
      const prevLine = pos.lineNumber - 1;
      target = new Position(prevLine, model.getLineMaxColumn(prevLine));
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
}

/** Computes next cursor entries for moving one grapheme right. */
export function computeMoveRight(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  inSelectionMode: boolean,
): CursorEntry[] {
  const lineCount = model.getLineCount();
  return cursors.map(({ selection: sel }) => {
    if (!inSelectionMode && !sel.isEmpty()) {
      const end = sel.getEndPosition();
      return {
        selection: Selection.fromPositions(end, end),
        leftoverVisibleColumn: 0,
      };
    }
    const pos = sel.getPosition();
    const line = model.getLineContent(pos.lineNumber);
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
}

/** Computes next cursor entries for vertical navigation (`up` or `down`). */
export function computeMoveVertical(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  direction: "up" | "down",
  inSelectionMode: boolean,
  lines: number,
): CursorEntry[] {
  const delta = normalizePositiveInt(lines, 1);
  const lineCount = model.getLineCount();
  return cursors.map((entry) => {
    const sel = entry.selection;
    const startPos =
      !inSelectionMode && !sel.isEmpty()
        ? direction === "up"
          ? sel.getStartPosition()
          : sel.getEndPosition()
        : sel.getPosition();
    const desiredCol =
      entry.leftoverVisibleColumn > 0
        ? entry.leftoverVisibleColumn
        : startPos.column;

    let target: Position;
    let nextLeftover: number;
    if (direction === "up") {
      if (startPos.lineNumber > 1) {
        const targetLine = Math.max(1, startPos.lineNumber - delta);
        const lineContent = model.getLineContent(targetLine);
        target = new Position(
          targetLine,
          snapToGraphemeBoundary(lineContent, desiredCol),
        );
        nextLeftover = desiredCol;
      } else {
        target = new Position(1, 1);
        nextLeftover = 0;
      }
    } else if (startPos.lineNumber < lineCount) {
      const targetLine = Math.min(lineCount, startPos.lineNumber + delta);
      const lineContent = model.getLineContent(targetLine);
      target = new Position(
        targetLine,
        snapToGraphemeBoundary(lineContent, desiredCol),
      );
      nextLeftover = desiredCol;
    } else {
      target = new Position(lineCount, model.getLineMaxColumn(lineCount));
      nextLeftover = 0;
    }

    return {
      selection: inSelectionMode
        ? Selection.fromPositions(sel.getSelectionStart(), target)
        : Selection.fromPositions(target, target),
      leftoverVisibleColumn: nextLeftover,
    };
  });
}

/** Computes next cursor entries for moving to the previous or next word boundary. */
export function computeMoveWord(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  direction: "left" | "right",
  inSelectionMode: boolean,
  wordSeparatorSet: ReadonlySet<string>,
): CursorEntry[] {
  return cursors.map(({ selection: sel }) => {
    const target =
      direction === "left"
        ? findWordLeft(model, sel.getPosition(), wordSeparatorSet)
        : findWordRight(model, sel.getPosition(), wordSeparatorSet);
    return {
      selection: inSelectionMode
        ? Selection.fromPositions(sel.getSelectionStart(), target)
        : Selection.fromPositions(target, target),
      leftoverVisibleColumn: 0,
    };
  });
}

/** Computes next cursor entries for smart Home navigation. */
export function computeMoveLineStart(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  inSelectionMode: boolean,
): CursorEntry[] {
  return cursors.map(({ selection: sel }) => {
    const pos = sel.getPosition();
    const firstNonWs = model.getLineFirstNonWhitespaceColumn(pos.lineNumber);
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
}

/** Computes next cursor entries for End-of-line navigation. */
export function computeMoveLineEnd(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  inSelectionMode: boolean,
): CursorEntry[] {
  return cursors.map(({ selection: sel }) => {
    const pos = sel.getPosition();
    const target = new Position(
      pos.lineNumber,
      model.getLineMaxColumn(pos.lineNumber),
    );
    return {
      selection: inSelectionMode
        ? Selection.fromPositions(sel.getSelectionStart(), target)
        : Selection.fromPositions(target, target),
      leftoverVisibleColumn: 0,
    };
  });
}

/** Computes next cursor entries moving every cursor to a fixed `target` position. */
export function computeMoveToPosition(
  cursors: readonly CursorEntry[],
  target: Position,
  inSelectionMode: boolean,
): CursorEntry[] {
  return cursors.map(({ selection: sel }) => ({
    selection: inSelectionMode
      ? Selection.fromPositions(sel.getSelectionStart(), target)
      : Selection.fromPositions(target, target),
    leftoverVisibleColumn: 0,
  }));
}

/** Computes next cursor entries for full-line selection expansion. */
export function computeExpandLineSelection(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): CursorEntry[] {
  const lineCount = model.getLineCount();
  return cursors.map(({ selection: sel }) => {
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
        targetEndCol = model.getLineMaxColumn(endLine);
      }
    } else if (endLine < lineCount) {
      targetEndLine = endLine + 1;
      targetEndCol = 1;
    } else {
      targetEndLine = endLine;
      targetEndCol = model.getLineMaxColumn(endLine);
    }

    return {
      selection: new Selection(startLine, 1, targetEndLine, targetEndCol),
      leftoverVisibleColumn: 0,
    };
  });
}

/** Computes next cursor entries when adding a cursor above or below each existing cursor. */
export function computeAddCursorVertical(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  direction: "above" | "below",
): CursorEntry[] {
  const lineCount = model.getLineCount();
  const next: CursorEntry[] = [...cursors];
  for (const entry of cursors) {
    const sel = entry.selection;
    const baseLine =
      direction === "above" ? sel.startLineNumber : sel.endLineNumber;
    if (direction === "above" ? baseLine <= 1 : baseLine >= lineCount) {
      continue;
    }
    const targetLine = direction === "above" ? baseLine - 1 : baseLine + 1;
    const lineContent = model.getLineContent(targetLine);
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
  return next;
}

/** Computes cursor entries placing a collapsed cursor at the end of every spanned line. */
export function computeAddCursorsToLineEnds(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): CursorEntry[] {
  const primary = cursors[0].selection;
  const primaryBlock = selectionCoveredLines(primary);
  const primaryLine = Math.max(
    primaryBlock.startLine,
    Math.min(primaryBlock.endLine, primary.positionLineNumber),
  );

  const lineSet = new Set<number>();
  for (const entry of cursors) {
    const block = selectionCoveredLines(entry.selection);
    for (let line = block.startLine; line <= block.endLine; line++) {
      lineSet.add(line);
    }
  }

  const primaryMaxCol = model.getLineMaxColumn(primaryLine);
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
    const maxCol = model.getLineMaxColumn(line);
    next.push({
      selection: new Selection(line, maxCol, line, maxCol),
      leftoverVisibleColumn: 0,
    });
  }
  return next;
}

/** Computes rectangular column/box selection entries from `fromPosition` to `toPosition`. */
export function computeColumnSelect(
  model: ITextModel,
  fromPosition: IPosition,
  toPosition: IPosition,
): CursorEntry[] {
  const lineCount = model.getLineCount();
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
    const content = model.getLineContent(line);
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
  return next;
}
