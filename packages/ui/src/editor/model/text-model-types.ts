/**
 * Public `ITextModel` interface, model option/event contracts, and pure
 * validation, word, indentation, and search helper functions for the
 * `@fourjs/ui` code editor subsystem.
 *
 * Public API shape, position/range validation, indentation detection, and
 * search semantics are designed to be compatible with the MIT-licensed Monaco
 * Editor / VS Code `ITextModel` architecture.
 */

import { FourError } from "@fourjs/core";

import type {
  IEditorDecorationsCollection,
  IModelDecoration,
  IModelDecorationOptions,
  IModelDecorationsChangedEvent,
  IModelDeltaDecoration,
} from "./decorations.js";
import { normalizeTextEol } from "./piece-tree-node.js";
import {
  Position,
  Range,
  type IPosition,
  type IRange,
  type Selection,
} from "./primitives.js";
import {
  EndOfLinePreference,
  type CursorStateComputer,
  type EditorDisposable,
  type EndOfLineSequence,
  type FindMatch,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IModelContentChangedEvent,
  type ITextModelUpdateOptions,
  type ITextSnapshot,
  type IValidEditOperation,
  type TextModelResolvedOptions,
  type Uri,
  type WordAtPosition,
} from "./uri-events.js";

/** UTF-8 byte order mark character. */
const UTF8_BOM = "\uFEFF";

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

/** Line feed character code (`'\n'`). */
const CHAR_LF = 10;

/** Maximum number of lines inspected by {@link ITextModel.detectIndentation}. */
const MAX_DETECT_INDENTATION_LINES = 1000;

/** Default regular expression used to locate words at a cursor position. */
const DEFAULT_WORD_PATTERN =
  /(-?\d*\.\d\w*)|([^`~!@#%^&*()\-=+[{\]}\\|;:'",.<>/?\s]+)/g;

/**
 * Event emitted when a text model's language identifier changes.
 */
export interface IModelLanguageChangedEvent {
  /** Language identifier before the change. */
  readonly oldLanguage: string;
  /** Language identifier after the change. */
  readonly newLanguage: string;
}

/**
 * Event emitted when one or more formatting options on a text model change.
 */
export interface IModelOptionsChangedEvent {
  /** `true` if `tabSize` changed. */
  readonly tabSize: boolean;
  /** `true` if `indentSize` changed. */
  readonly indentSize: boolean;
  /** `true` if `insertSpaces` changed. */
  readonly insertSpaces: boolean;
  /** `true` if `trimAutoWhitespace` changed. */
  readonly trimAutoWhitespace: boolean;
}

/**
 * Optional configuration accepted when constructing a {@link TextModel}.
 */
export interface ITextModelOptions {
  /** Number of columns per tab character. Defaults to `4`. */
  readonly tabSize?: number;
  /**
   * Number of spaces per indentation level, or `"tabSize"` to mirror
   * {@link tabSize}. Defaults to `"tabSize"`.
   */
  readonly indentSize?: number | "tabSize";
  /** Whether pressing Tab inserts spaces instead of a tab character. Defaults to `true`. */
  readonly insertSpaces?: boolean;
  /** Whether trailing auto-inserted whitespace is trimmed on blank lines. Defaults to `true`. */
  readonly trimAutoWhitespace?: boolean;
  /** Default EOL sequence used when initial text contains no line breaks. Defaults to {@link EndOfLineSequence.LF}. */
  readonly defaultEOL?: EndOfLineSequence;
  /** Maximum number of grouped elements retained in the undo/redo stack. */
  readonly maxUndoStackSize?: number;
}

/**
 * Monaco-compatible text document model interface supporting piece-tree edits,
 * undo/redo history, search, decorations, indentation helpers, and typed events.
 */
export interface ITextModel extends EditorDisposable {
  /** Deterministic unique model identifier (e.g. `"$model1"`). */
  readonly id: string;
  /** Canonical {@link Uri} identifying this model. */
  readonly uri: Uri;

  /** Returns `true` if this model has been disposed. */
  isDisposed(): boolean;

  /**
   * Returns the complete text of the model, converting line endings according
   * to `eol` and optionally prepending the original UTF-8 BOM.
   */
  getValue(eol?: EndOfLinePreference, preserveBOM?: boolean): string;

  /**
   * Returns the total UTF-16 code-unit length of the model under `eol`.
   */
  getValueLength(eol?: EndOfLinePreference): number;

  /**
   * Replaces the entire document text, clears undo/redo history, updates
   * tracked decorations, and emits a content-changed event with `isFlush: true`.
   */
  setValue(newValue: string): void;

  /** Returns all lines of the model without trailing EOL characters. */
  getLinesContent(): string[];

  /** Returns the total number of lines in the model (always at least `1`). */
  getLineCount(): number;

  /** Returns the text of the 1-based line `lineNumber` without trailing EOLs. */
  getLineContent(lineNumber: number): string;

  /** Returns the UTF-16 length of the 1-based line `lineNumber` excluding EOLs. */
  getLineLength(lineNumber: number): number;

  /** Returns the minimum 1-based column on `lineNumber` (always `1`). */
  getLineMinColumn(lineNumber: number): number;

  /** Returns the maximum 1-based column on `lineNumber` (`getLineLength(lineNumber) + 1`). */
  getLineMaxColumn(lineNumber: number): number;

  /**
   * Returns the 1-based column of the first non-whitespace character on
   * `lineNumber`, or `0` if the line is empty or whitespace-only.
   */
  getLineFirstNonWhitespaceColumn(lineNumber: number): number;

  /**
   * Returns the 1-based column immediately after the last non-whitespace
   * character on `lineNumber`, or `0` if the line is empty or whitespace-only.
   */
  getLineLastNonWhitespaceColumn(lineNumber: number): number;

  /** Returns a {@link Range} spanning the entire document. */
  getFullModelRange(): Range;

  /** Returns the text inside `range` using the requested EOL preference. */
  getValueInRange(range: IRange, eol?: EndOfLinePreference): string;

  /** Returns the UTF-16 code-unit length of the text inside `range`. */
  getValueLengthInRange(range: IRange, eol?: EndOfLinePreference): number;

  /**
   * Returns the number of Unicode code points (treating UTF-16 surrogate pairs
   * as single characters) inside `range`.
   */
  getCharacterCountInRange(range: IRange, eol?: EndOfLinePreference): number;

  /** Converts a 1-based {@link IPosition} to a 0-based UTF-16 buffer offset. */
  getOffsetAt(position: IPosition): number;

  /** Converts a 0-based UTF-16 buffer offset to a 1-based {@link Position}. */
  getPositionAt(offset: number): Position;

  /**
   * Clamps `position` to valid model bounds and avoids splitting UTF-16
   * surrogate pairs.
   */
  validatePosition(position: IPosition): Position;

  /**
   * Orders and clamps `range` to valid model bounds without splitting UTF-16
   * surrogate pairs.
   */
  validateRange(range: IRange): Range;

  /**
   * Returns the {@link Position} reached by advancing `offset` UTF-16 code units
   * (positive or negative) from `position`, clamped to document bounds.
   */
  modifyPosition(position: IPosition, offset: number): Position;

  /**
   * Returns the word intersecting `position`, or `null` if no word is present
   * at that position.
   */
  getWordAtPosition(
    position: IPosition,
    wordDefinition?: RegExp,
  ): WordAtPosition | null;

  /**
   * Returns the prefix of the word at `position` ending at `position.column`
   * (or an empty word at `position.column` when outside a word).
   */
  getWordUntilPosition(
    position: IPosition,
    wordDefinition?: RegExp,
  ): WordAtPosition;

  /** Returns the active end-of-line string (`"\n"` or `"\r\n"`). */
  getEOL(): string;

  /** Returns the active {@link EndOfLineSequence}. */
  getEndOfLineSequence(): EndOfLineSequence;

  /**
   * Converts all line endings to `eol` and emits a content change with
   * `isEolChange: true`. Does not push onto the undo stack.
   */
  setEOL(eol: EndOfLineSequence): void;

  /**
   * Converts all line endings to `eol`, pushes the EOL transition onto the
   * undo stack so {@link undo} restores the previous EOL, and emits a content
   * change with `isEolChange: true`.
   */
  pushEOL(eol: EndOfLineSequence): void;

  /** Returns the current language identifier (e.g. `"typescript"`). */
  getLanguageId(): string;

  /** Updates the language identifier and emits {@link onDidChangeLanguage} if changed. */
  setLanguage(languageId: string): void;

  /** Returns the monotonically increasing content version identifier. */
  getVersionId(): number;

  /**
   * Returns the alternative version identifier representing logical content
   * equivalence across undo/redo operations.
   */
  getAlternativeVersionId(): number;

  /** Returns a snapshot of the current resolved model options. */
  getOptions(): TextModelResolvedOptions;

  /** Updates model formatting options and emits {@link onDidChangeOptions} if any changed. */
  updateOptions(newOpts: ITextModelUpdateOptions): void;

  /**
   * Scans up to the first 1000 lines to infer tabs vs spaces and common indent
   * step (`2`, `4`, or `8`), updating model options accordingly.
   */
  detectIndentation(defaultInsertSpaces: boolean, defaultTabSize: number): void;

  /**
   * Normalizes leading whitespace on every line of `str` to match the model's
   * current `insertSpaces` and `tabSize` options.
   */
  normalizeIndentation(str: string): string;

  /**
   * Validates, checks for non-overlapping ranges, and applies `operations` to
   * the document without recording them on the undo stack. Returns inverse edit
   * operations aligned with the input array.
   */
  applyEdits(
    operations: readonly IIdentifiedSingleEditOperation[],
  ): IValidEditOperation[];

  /**
   * Applies `editOperations`, records forward and inverse edits plus cursor
   * states on the undo stack, and returns the computed post-edit cursor state.
   */
  pushEditOperations(
    beforeCursorState: readonly Selection[] | null,
    editOperations: readonly IIdentifiedSingleEditOperation[],
    cursorStateComputer?: CursorStateComputer | null,
    groupLabel?: string,
  ): readonly Selection[] | null;

  /** Closes the current undo coalescing group to start a new undo boundary. */
  pushStackElement(): void;

  /**
   * Undoes the most recent grouped edit (or EOL transition) and returns the
   * restored cursor state, or `null` if nothing can be undone.
   */
  undo(): readonly Selection[] | null;

  /**
   * Redoes the most recently undone grouped edit (or EOL transition) and
   * returns the restored cursor state, or `null` if nothing can be redone.
   */
  redo(): readonly Selection[] | null;

  /** Returns `true` if at least one edit can be undone. */
  canUndo(): boolean;

  /** Returns `true` if at least one edit can be redone. */
  canRedo(): boolean;

  /** Creates a point-in-time chunked {@link ITextSnapshot} of the model. */
  createSnapshot(preserveBOM?: boolean): ITextSnapshot;

  /**
   * Searches the model (or the provided scope range(s)) for matches of
   * `searchString`.
   */
  findMatches(
    searchString: string,
    searchOnlyEditableRangeOrScope: boolean | IRange | readonly IRange[],
    isRegex: boolean,
    matchCase: boolean,
    wordSeparators: string | null,
    captureMatches: boolean,
    limitResultCount?: number,
  ): FindMatch[];

  /**
   * Finds the first match starting at or after `searchStart`, wrapping around
   * to the start of the document if needed.
   */
  findNextMatch(
    searchString: string,
    searchStart: IPosition,
    isRegex: boolean,
    matchCase: boolean,
    wordSeparators: string | null,
    captureMatches: boolean,
  ): FindMatch | null;

  /**
   * Finds the last match ending at or before `searchStart`, wrapping around to
   * the end of the document if needed.
   */
  findPreviousMatch(
    searchString: string,
    searchStart: IPosition,
    isRegex: boolean,
    matchCase: boolean,
    wordSeparators: string | null,
    captureMatches: boolean,
  ): FindMatch | null;

  /**
   * Atomically removes `oldDecorations` and adds `newDecorations` for
   * `ownerId` (default `0`), returning the new decoration IDs.
   */
  deltaDecorations(
    oldDecorations: readonly string[],
    newDecorations: readonly IModelDeltaDecoration[],
    ownerId?: number,
  ): string[];

  /**
   * Creates a scoped {@link IEditorDecorationsCollection} bound to `ownerId`
   * (default `0`).
   */
  createDecorationsCollection(
    initialDecorations?: readonly IModelDeltaDecoration[],
    ownerId?: number,
  ): IEditorDecorationsCollection;

  /** Returns the current tracked {@link Range} for decoration `id`, or `null`. */
  getDecorationRange(id: string): Range | null;

  /** Returns the {@link IModelDecorationOptions} for decoration `id`, or `null`. */
  getDecorationOptions(id: string): IModelDecorationOptions | null;

  /**
   * Returns all decorations visible to `ownerId`, optionally excluding
   * validation squiggle decorations.
   */
  getAllDecorations(
    ownerId?: number,
    filterOutValidation?: boolean,
  ): IModelDecoration[];

  /** Returns all decorations overlapping `lineNumber` visible to `ownerId`. */
  getLineDecorations(lineNumber: number, ownerId?: number): IModelDecoration[];

  /**
   * Returns all decorations overlapping `[startLineNumber, endLineNumber]`
   * visible to `ownerId`.
   */
  getLinesDecorations(
    startLineNumber: number,
    endLineNumber: number,
    ownerId?: number,
  ): IModelDecoration[];

  /** Returns all decorations intersecting or touching `range` visible to `ownerId`. */
  getDecorationsInRange(range: IRange, ownerId?: number): IModelDecoration[];

  /** Event fired whenever document content or EOL changes. */
  readonly onDidChangeContent: IEvent<IModelContentChangedEvent>;

  /** Event fired whenever the model's language ID changes. */
  readonly onDidChangeLanguage: IEvent<IModelLanguageChangedEvent>;

  /** Event fired whenever resolved formatting options change. */
  readonly onDidChangeOptions: IEvent<IModelOptionsChangedEvent>;

  /** Event fired whenever decorations are added, removed, or moved. */
  readonly onDidChangeDecorations: IEvent<IModelDecorationsChangedEvent>;

  /** Event fired immediately before the model is disposed. */
  readonly onWillDispose: IEvent<void>;

  /** Disposes the model, clearing history, decorations, and listeners. */
  dispose(): void;
}

// -----------------------------------------------------------------------------
// Pure helper functions: UTF-16, BOM, validation, words, indentation, search
// -----------------------------------------------------------------------------

function isHighSurrogate(code: number): boolean {
  return code >= HIGH_SURROGATE_START && code <= HIGH_SURROGATE_END;
}

function isLowSurrogate(code: number): boolean {
  return code >= LOW_SURROGATE_START && code <= LOW_SURROGATE_END;
}

/** Normalizes an optional positive integer option, clamping below 1 to `1`. */
export function normalizePositiveInt(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  const floored = Math.floor(value);
  return floored >= 1 ? floored : 1;
}

/** Escapes all RegExp metacharacters in `text`. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Extracts an optional leading UTF-8 BOM from `value`. */
export function extractBom(value: string): {
  readonly bom: string;
  readonly text: string;
} {
  if (value.startsWith(UTF8_BOM)) {
    return { bom: UTF8_BOM, text: value.slice(1) };
  }
  return { bom: "", text: value };
}

/** Builds a 0-based LF line-start offset array over LF-normalized `text`. */
export function buildLineStartsLF(text: string): number[] {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === CHAR_LF) {
      starts.push(i + 1);
    }
  }
  return starts;
}

/** Converts an LF-text offset into a 1-based {@link Position}. */
export function lfIndexToPosition(
  lineStarts: readonly number[],
  baseLineNumber: number,
  index: number,
): Position {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= index) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return new Position(baseLineNumber + lo, index - lineStarts[lo] + 1);
}

/** Returns `true` if `ch` is a configured word separator or whitespace. */
export function isWordBoundaryChar(
  ch: string,
  separatorSet: ReadonlySet<string>,
): boolean {
  if (separatorSet.has(ch)) {
    return true;
  }
  return /\s/.test(ch);
}

/** Type guard distinguishing a range array from a single {@link IRange}. */
export function isRangeArray(
  value: IRange | readonly IRange[],
): value is readonly IRange[] {
  return Array.isArray(value);
}

/** Returns the 1-based column of the first non-space/non-tab character, or `0`. */
export function findFirstNonWhitespaceColumn(line: string): number {
  for (let i = 0; i < line.length; i++) {
    const ch = line.charCodeAt(i);
    if (ch !== CHAR_SPACE && ch !== CHAR_TAB) {
      return i + 1;
    }
  }
  return 0;
}

/** Returns the 1-based column after the last non-space/non-tab character, or `0`. */
export function findLastNonWhitespaceColumn(line: string): number {
  for (let i = line.length - 1; i >= 0; i--) {
    const ch = line.charCodeAt(i);
    if (ch !== CHAR_SPACE && ch !== CHAR_TAB) {
      return i + 2;
    }
  }
  return 0;
}

/** Counts Unicode code points (treating surrogate pairs as single characters). */
export function countCodePoints(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      isHighSurrogate(code) &&
      i + 1 < text.length &&
      isLowSurrogate(text.charCodeAt(i + 1))
    ) {
      i++;
    }
    count++;
  }
  return count;
}

/**
 * Clamps `position` to valid buffer bounds and backs up by one UTF-16 code
 * unit if it would split a surrogate pair.
 */
export function clampPositionToBuffer(
  position: IPosition,
  lineCount: number,
  getLineLength: (lineNumber: number) => number,
  getLineCharCode: (lineNumber: number, index: number) => number,
): Position {
  const rawLine = Number.isFinite(position.lineNumber)
    ? Math.floor(position.lineNumber)
    : 1;
  const lineNumber = Math.max(1, Math.min(lineCount, rawLine));

  const lineLen = getLineLength(lineNumber);
  const maxColumn = lineLen + 1;
  const rawCol = Number.isFinite(position.column)
    ? Math.floor(position.column)
    : 1;
  let column = Math.max(1, Math.min(maxColumn, rawCol));

  if (column > 1 && column <= lineLen) {
    const prevCode = getLineCharCode(lineNumber, column - 2);
    const currCode = getLineCharCode(lineNumber, column - 1);
    if (isHighSurrogate(prevCode) && isLowSurrogate(currCode)) {
      column--;
    }
  }

  return new Position(lineNumber, column);
}

/**
 * Orders and clamps `range` to valid buffer bounds without splitting UTF-16
 * surrogate pairs at either endpoint.
 */
export function clampRangeToBuffer(
  range: IRange,
  lineCount: number,
  getLineLength: (lineNumber: number) => number,
  getLineCharCode: (lineNumber: number, index: number) => number,
): Range {
  const ordered = Range.lift(range);
  const start = clampPositionToBuffer(
    {
      lineNumber: ordered.startLineNumber,
      column: ordered.startColumn,
    },
    lineCount,
    getLineLength,
    getLineCharCode,
  );
  if (ordered.isEmpty()) {
    return new Range(
      start.lineNumber,
      start.column,
      start.lineNumber,
      start.column,
    );
  }

  const rawEndLine = Number.isFinite(ordered.endLineNumber)
    ? Math.floor(ordered.endLineNumber)
    : 1;
  const endLine = Math.max(1, Math.min(lineCount, rawEndLine));
  const endLineLen = getLineLength(endLine);
  const rawEndCol = Number.isFinite(ordered.endColumn)
    ? Math.floor(ordered.endColumn)
    : 1;
  let endCol = Math.max(1, Math.min(endLineLen + 1, rawEndCol));

  if (endCol > 1 && endCol <= endLineLen) {
    const prevCode = getLineCharCode(endLine, endCol - 2);
    const currCode = getLineCharCode(endLine, endCol - 1);
    if (isHighSurrogate(prevCode) && isLowSurrogate(currCode)) {
      endCol++;
    }
  }

  return new Range(start.lineNumber, start.column, endLine, endCol);
}

/** Locates the word intersecting 1-based `column` within `lineContent`. */
export function findWordAtColumn(
  lineContent: string,
  column: number,
  wordDefinition?: RegExp,
): WordAtPosition | null {
  const cursorIdx = column - 1;

  const flags = wordDefinition
    ? wordDefinition.flags.includes("g")
      ? wordDefinition.flags
      : `${wordDefinition.flags}g`
    : "g";
  const regex = new RegExp(
    wordDefinition ? wordDefinition.source : DEFAULT_WORD_PATTERN.source,
    flags,
  );

  let match: RegExpExecArray | null = regex.exec(lineContent);
  while (match !== null) {
    const matched = match[0];
    if (matched.length === 0) {
      regex.lastIndex++;
      match = regex.exec(lineContent);
      continue;
    }
    const startIdx = match.index;
    const endIdx = startIdx + matched.length;
    if (startIdx > cursorIdx) {
      break;
    }
    if (startIdx <= cursorIdx && cursorIdx <= endIdx) {
      return {
        word: matched,
        startColumn: startIdx + 1,
        endColumn: endIdx + 1,
      };
    }
    match = regex.exec(lineContent);
  }

  return null;
}

/** Returns the prefix of the word at 1-based `column` ending at `column`. */
export function findWordUntilColumn(
  lineContent: string,
  column: number,
  wordDefinition?: RegExp,
): WordAtPosition {
  const word = findWordAtColumn(lineContent, column, wordDefinition);
  if (word === null) {
    return {
      word: "",
      startColumn: column,
      endColumn: column,
    };
  }
  return {
    word: word.word.substring(0, column - word.startColumn),
    startColumn: word.startColumn,
    endColumn: column,
  };
}

/**
 * Scans up to {@link MAX_DETECT_INDENTATION_LINES} lines to infer tabs vs
 * spaces and common indent step (`2`, `4`, or `8`).
 */
export function detectIndentationFromLines(
  lineCount: number,
  getLineContent: (lineNumber: number) => string,
  defaultInsertSpaces: boolean,
  defaultTabSize: number,
): { readonly insertSpaces: boolean; readonly tabSize: number } {
  const normalizedDefaultTab = normalizePositiveInt(defaultTabSize, 4);
  const maxLines = Math.min(MAX_DETECT_INDENTATION_LINES, lineCount);

  let tabIndentedLines = 0;
  let spaceIndentedLines = 0;
  const stepCounts = new Map<number, number>([
    [2, 0],
    [4, 0],
    [8, 0],
  ]);

  let prevSpaces = 0;
  let prevHadTabs = false;

  for (let lineNumber = 1; lineNumber <= maxLines; lineNumber++) {
    const line = getLineContent(lineNumber);
    if (line.length === 0) continue;

    let spaces = 0;
    let tabs = 0;
    let firstNonWs = -1;
    for (let i = 0; i < line.length; i++) {
      const ch = line.charCodeAt(i);
      if (ch === CHAR_SPACE) {
        spaces++;
      } else if (ch === CHAR_TAB) {
        tabs++;
      } else {
        firstNonWs = i;
        break;
      }
    }

    if (firstNonWs === -1) {
      // Whitespace-only line; skip without disturbing previous indent level.
      continue;
    }

    if (tabs > 0) {
      tabIndentedLines++;
    } else if (spaces > 1) {
      spaceIndentedLines++;
    }

    if (tabs === 0 && !prevHadTabs) {
      const diff = Math.abs(spaces - prevSpaces);
      if (diff === 2 || diff === 4 || diff === 8) {
        stepCounts.set(diff, (stepCounts.get(diff) ?? 0) + 1);
      }
    }

    prevSpaces = spaces;
    prevHadTabs = tabs > 0;
  }

  let detectedInsertSpaces = defaultInsertSpaces;
  if (tabIndentedLines > 0 || spaceIndentedLines > 0) {
    detectedInsertSpaces = spaceIndentedLines >= tabIndentedLines;
  }

  let detectedTabSize = normalizedDefaultTab;
  if (detectedInsertSpaces) {
    const c2 = stepCounts.get(2) ?? 0;
    const c4 = stepCounts.get(4) ?? 0;
    const c8 = stepCounts.get(8) ?? 0;
    const maxCount = Math.max(c2, c4, c8);
    if (maxCount > 0) {
      if (
        (normalizedDefaultTab === 2 ||
          normalizedDefaultTab === 4 ||
          normalizedDefaultTab === 8) &&
        (stepCounts.get(normalizedDefaultTab) ?? 0) === maxCount
      ) {
        detectedTabSize = normalizedDefaultTab;
      } else if (c2 === maxCount) {
        detectedTabSize = 2;
      } else if (c4 === maxCount) {
        detectedTabSize = 4;
      } else {
        detectedTabSize = 8;
      }
    }
  }

  return {
    insertSpaces: detectedInsertSpaces,
    tabSize: detectedTabSize,
  };
}

/**
 * Normalizes leading whitespace on every line of `str` to match `tabSize` and
 * `insertSpaces`.
 */
export function normalizeIndentationString(
  str: string,
  tabSize: number,
  insertSpaces: boolean,
): string {
  if (str.length === 0) return "";

  const parts = str.split(/(\r\n|\n|\r)/);

  for (let p = 0; p < parts.length; p += 2) {
    const line = parts[p];
    if (line.length === 0) continue;

    let wsEnd = 0;
    let visualCol = 0;
    while (wsEnd < line.length) {
      const ch = line.charCodeAt(wsEnd);
      if (ch === CHAR_SPACE) {
        visualCol += 1;
        wsEnd++;
      } else if (ch === CHAR_TAB) {
        visualCol += tabSize - (visualCol % tabSize);
        wsEnd++;
      } else {
        break;
      }
    }

    if (wsEnd === 0) continue;

    const normalizedIndent = insertSpaces
      ? " ".repeat(visualCol)
      : "\t".repeat(Math.floor(visualCol / tabSize)) +
        " ".repeat(visualCol % tabSize);
    parts[p] = normalizedIndent + line.slice(wsEnd);
  }

  return parts.join("");
}

/** Compiles a literal or regex search string into a global multiline `RegExp`. */
export function compileSearchRegex(
  searchString: string,
  isRegex: boolean,
  matchCase: boolean,
): RegExp | null {
  const flags = matchCase ? "gm" : "gim";
  if (!isRegex) {
    const normalized = normalizeTextEol(searchString, "\n");
    return new RegExp(escapeRegExp(normalized), flags);
  }
  try {
    return new RegExp(searchString, flags);
  } catch {
    return null;
  }
}

/** Checks whether `range` satisfies whole-word boundaries under `separatorSet`. */
export function matchesWordBoundaries(
  range: Range,
  separatorSet: ReadonlySet<string> | null,
  getLineContent: (lineNumber: number) => string,
): boolean {
  if (separatorSet === null) {
    return true;
  }

  const startLine = getLineContent(range.startLineNumber);
  if (range.startColumn > 1) {
    const prevChar = startLine.charAt(range.startColumn - 2);
    if (!isWordBoundaryChar(prevChar, separatorSet)) {
      return false;
    }
  }

  const endLine =
    range.endLineNumber === range.startLineNumber
      ? startLine
      : getLineContent(range.endLineNumber);
  if (range.endColumn <= endLine.length) {
    const nextChar = endLine.charAt(range.endColumn - 1);
    if (!isWordBoundaryChar(nextChar, separatorSet)) {
      return false;
    }
  }

  return true;
}

/** Executes a compiled search `regex` across `scopes`, honoring `limit`. */
export function executeFindMatchesInScopes(
  scopes: readonly Range[],
  regex: RegExp,
  separatorSet: ReadonlySet<string> | null,
  captureMatches: boolean,
  limit: number,
  getLineLength: (lineNumber: number) => number,
  getLineContent: (lineNumber: number) => string,
  getValueInRangeLF: (range: Range) => string,
): FindMatch[] {
  const results: FindMatch[] = [];
  // Keep scope boundaries independent, but count a hit in their overlap once.
  const seen = scopes.length > 1 ? new Set<string>() : null;

  for (const scope of scopes) {
    if (results.length >= limit) {
      break;
    }

    // Extract line-aligned LF text so ^ and $ anchors reflect true line
    // boundaries even when scope starts or ends mid-line.
    const alignedRange = new Range(
      scope.startLineNumber,
      1,
      scope.endLineNumber,
      getLineLength(scope.endLineNumber) + 1,
    );
    const lfText = getValueInRangeLF(alignedRange);
    const lineStarts = buildLineStartsLF(lfText);

    regex.lastIndex = 0;
    let match: RegExpExecArray | null = regex.exec(lfText);
    while (match !== null && results.length < limit) {
      const matchedText = match[0];
      const matchStartIdx = match.index;
      const matchEndIdx = matchStartIdx + matchedText.length;

      const startPos = lfIndexToPosition(
        lineStarts,
        scope.startLineNumber,
        matchStartIdx,
      );
      const endPos = lfIndexToPosition(
        lineStarts,
        scope.startLineNumber,
        matchEndIdx,
      );
      const matchRange = Range.fromPositions(startPos, endPos);

      if (
        Range.containsRange(scope, matchRange) &&
        matchesWordBoundaries(matchRange, separatorSet, getLineContent)
      ) {
        const key = seen ? matchRange.toString() : "";
        if (!seen?.has(key)) {
          seen?.add(key);
          results.push({
            range: matchRange,
            matches: captureMatches ? Array.from(match, (g) => g ?? "") : null,
          });
        }
      }

      if (matchedText.length === 0) {
        if (matchStartIdx >= lfText.length) {
          break;
        }
        regex.lastIndex = matchStartIdx + 1;
      }

      match = regex.exec(lfText);
    }
  }

  return results;
}

/** Selects the first match starting at or after `start`, wrapping to index 0. */
export function selectNextMatch(
  allMatches: readonly FindMatch[],
  start: Position,
): FindMatch | null {
  if (allMatches.length === 0) {
    return null;
  }
  for (const m of allMatches) {
    if (Position.compare(m.range.getStartPosition(), start) >= 0) {
      return m;
    }
  }
  return allMatches[0];
}

/** Validated single edit paired with its caller-supplied array index. */
export interface IndexedValidatedEdit {
  readonly originalIndex: number;
  readonly range: Range;
  readonly text: string;
}

/**
 * Validates, EOL-normalizes, sorts, and verifies non-overlapping edit
 * operations, throwing `FourError` on overlap.
 */
export function validateAndSortEdits(
  operations: readonly IIdentifiedSingleEditOperation[],
  activeEol: "\n" | "\r\n",
  validateRange: (range: IRange) => Range,
  inverseOrder: WeakMap<IIdentifiedSingleEditOperation, number>,
): IndexedValidatedEdit[] {
  const indexed: IndexedValidatedEdit[] = operations.map((op, index) => ({
    originalIndex: index,
    range: validateRange(op.range),
    text: op.text === null ? "" : normalizeTextEol(op.text, activeEol),
  }));

  const order = (index: number) => inverseOrder.get(operations[index]) ?? index;
  const sorted = [...indexed].sort((a, b) => {
    const cmp = Range.compareRangesUsingStarts(a.range, b.range);
    return cmp !== 0 ? cmp : order(a.originalIndex) - order(b.originalIndex);
  });

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (
      Position.compare(
        curr.range.getStartPosition(),
        prev.range.getEndPosition(),
      ) < 0
    ) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Overlapping edit ranges are not allowed: ${prev.range.toString()} and ${curr.range.toString()}.`,
        {
          context: {
            previousRange: prev.range.toString(),
            currentRange: curr.range.toString(),
          },
        },
      );
    }
  }

  return sorted;
}

/** Adjusts a UTF-16 length across `lineBreaks` for a requested EOL preference. */
export function adjustLengthForEolPreference(
  baseLen: number,
  lineBreaks: number,
  currentEolLen: number,
  eol: EndOfLinePreference,
): number {
  if (eol === EndOfLinePreference.TextDefined) {
    return baseLen;
  }
  const targetEolLen = eol === EndOfLinePreference.CRLF ? 2 : 1;
  if (currentEolLen === targetEolLen) {
    return baseLen;
  }
  return baseLen + lineBreaks * (targetEolLen - currentEolLen);
}

/** Selects the last match ending at or before `start`, wrapping to the end. */
export function selectPreviousMatch(
  allMatches: readonly FindMatch[],
  start: Position,
): FindMatch | null {
  if (allMatches.length === 0) {
    return null;
  }
  for (let i = allMatches.length - 1; i >= 0; i--) {
    const m = allMatches[i];
    if (Position.compare(m.range.getEndPosition(), start) <= 0) {
      return m;
    }
  }
  return allMatches[allMatches.length - 1];
}
