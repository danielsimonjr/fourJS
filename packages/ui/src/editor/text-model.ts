/**
 * Core text document model (`TextModel` / `ITextModel`) and URI-keyed model
 * registry (`ModelRegistry`) for the `@fourjs/ui` code editor subsystem.
 *
 * Original clean TypeScript implementation for fourJS combining
 * {@link PieceTreeBuffer}, {@link UndoRedoStack}, and {@link DecorationStore}.
 * Public API shape, position/range validation, indentation detection, search
 * semantics, and model lifecycle design are compatible with the MIT-licensed
 * Monaco Editor / VS Code `ITextModel` architecture.
 */

import { FourError } from "@fourjs/core";

import {
  DecorationStore,
  type IEditorDecorationsCollection,
  type IModelDecoration,
  type IModelDecorationOptions,
  type IModelDecorationsChangedEvent,
  type IModelDeltaDecoration,
} from "./decorations.js";
import { PieceTreeBuffer } from "./piece-tree.js";
import {
  EndOfLinePreference,
  EndOfLineSequence,
  EventSignal,
  Position,
  Range,
  Uri,
  type CursorStateComputer,
  type EditorDisposable,
  type FindMatch,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IModelContentChange,
  type IModelContentChangedEvent,
  type IPosition,
  type IRange,
  type ITextModelUpdateOptions,
  type ITextSnapshot,
  type IValidEditOperation,
  type Selection,
  type TextModelResolvedOptions,
  type WordAtPosition,
} from "./types.js";
import { UndoRedoStack, type UndoRedoEolSequence } from "./undo-redo.js";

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

/** Monotonic deterministic counter for `TextModel.id` values. */
let nextModelId = 1;

/** Lazy singleton backing module-level model registry helpers. */
let defaultRegistry: ModelRegistry | null = null;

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

function isHighSurrogate(code: number): boolean {
  return code >= HIGH_SURROGATE_START && code <= HIGH_SURROGATE_END;
}

function isLowSurrogate(code: number): boolean {
  return code >= LOW_SURROGATE_START && code <= LOW_SURROGATE_END;
}

function normalizePositiveInt(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  const floored = Math.floor(value);
  return floored >= 1 ? floored : 1;
}

function normalizeTextEol(text: string, targetEol: "\n" | "\r\n"): string {
  if (targetEol === "\r\n") {
    return text.replace(/\r\n|\r|\n/g, "\r\n");
  }
  return text.replace(/\r\n|\r/g, "\n");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractBom(value: string): {
  readonly bom: string;
  readonly text: string;
} {
  if (value.startsWith(UTF8_BOM)) {
    return { bom: UTF8_BOM, text: value.slice(1) };
  }
  return { bom: "", text: value };
}

function buildLineStartsLF(text: string): number[] {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === CHAR_LF) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function lfIndexToPosition(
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

function isWordBoundaryChar(
  ch: string,
  separatorSet: ReadonlySet<string>,
): boolean {
  if (separatorSet.has(ch)) {
    return true;
  }
  return /\s/.test(ch);
}

function isRangeArray(
  value: IRange | readonly IRange[],
): value is readonly IRange[] {
  return Array.isArray(value);
}

interface IndexedValidatedEdit {
  readonly originalIndex: number;
  readonly range: Range;
  readonly text: string;
}

/**
 * Concrete implementation of {@link ITextModel} backed by
 * {@link PieceTreeBuffer}, {@link UndoRedoStack}, and {@link DecorationStore}.
 */
export class TextModel implements ITextModel {
  /** Deterministic unique model identifier (e.g. `"$model1"`). */
  readonly id: string;
  /** Canonical {@link Uri} identifying this model. */
  readonly uri: Uri;

  #buffer: PieceTreeBuffer;
  #bom: string;
  #languageId: string;
  #versionId = 1;
  #alternativeVersionId = 1;
  #tabSize: number;
  #indentSize: number;
  #indentSizeIsTabSize: boolean;
  #insertSpaces: boolean;
  #trimAutoWhitespace: boolean;
  readonly #defaultEOL: EndOfLineSequence;
  readonly #undoStack: UndoRedoStack;
  readonly #decorations: DecorationStore;
  readonly #onDidChangeContent = new EventSignal<IModelContentChangedEvent>();
  readonly #onDidChangeLanguage = new EventSignal<IModelLanguageChangedEvent>();
  readonly #onDidChangeOptions = new EventSignal<IModelOptionsChangedEvent>();
  readonly #onWillDispose = new EventSignal<void>();
  #disposing = false;
  #disposed = false;

  /** Event fired whenever document content or EOL changes. */
  readonly onDidChangeContent: IEvent<IModelContentChangedEvent> =
    this.#onDidChangeContent.event;

  /** Event fired whenever the model's language ID changes. */
  readonly onDidChangeLanguage: IEvent<IModelLanguageChangedEvent> =
    this.#onDidChangeLanguage.event;

  /** Event fired whenever resolved formatting options change. */
  readonly onDidChangeOptions: IEvent<IModelOptionsChangedEvent> =
    this.#onDidChangeOptions.event;

  /** Event fired whenever decorations are added, removed, or moved. */
  readonly onDidChangeDecorations: IEvent<IModelDecorationsChangedEvent>;

  /** Event fired immediately before the model is disposed. */
  readonly onWillDispose: IEvent<void> = this.#onWillDispose.event;

  /**
   * Creates a new {@link TextModel} with initial text, language, URI, and
   * optional formatting/history settings.
   */
  constructor(
    value: string,
    languageId = "plaintext",
    uri?: Uri,
    options: ITextModelOptions = {},
  ) {
    const modelNum = nextModelId++;
    this.id = `$model${modelNum}`;
    this.uri = uri ?? Uri.parse(`inmemory://model/${modelNum}`);
    this.#languageId = languageId;

    this.#defaultEOL = options.defaultEOL ?? EndOfLineSequence.LF;
    this.#tabSize = normalizePositiveInt(options.tabSize, 4);
    if (options.indentSize === undefined || options.indentSize === "tabSize") {
      this.#indentSizeIsTabSize = true;
      this.#indentSize = this.#tabSize;
    } else {
      this.#indentSizeIsTabSize = false;
      this.#indentSize = normalizePositiveInt(
        options.indentSize,
        this.#tabSize,
      );
    }
    this.#insertSpaces = options.insertSpaces ?? true;
    this.#trimAutoWhitespace = options.trimAutoWhitespace ?? true;

    const extracted = extractBom(value);
    this.#bom = extracted.bom;
    this.#buffer = PieceTreeBuffer.fromString(extracted.text, this.#defaultEOL);
    this.#undoStack = new UndoRedoStack(
      options.maxUndoStackSize !== undefined
        ? { maxStackSize: options.maxUndoStackSize }
        : {},
    );
    this.#decorations = new DecorationStore();
    this.onDidChangeDecorations = this.#decorations.onDidChangeDecorations;
  }

  /** Returns `true` if this model has been disposed. */
  isDisposed(): boolean {
    return this.#disposed;
  }

  /**
   * Returns the complete text of the model, converting line endings according
   * to `eol` and optionally prepending the original UTF-8 BOM.
   */
  getValue(
    eol: EndOfLinePreference = EndOfLinePreference.TextDefined,
    preserveBOM = false,
  ): string {
    this.#assertNotDisposed();
    const content = this.#buffer.getValue(eol);
    return preserveBOM && this.#bom.length > 0 ? this.#bom + content : content;
  }

  /** Returns the total UTF-16 code-unit length of the model under `eol`. */
  getValueLength(
    eol: EndOfLinePreference = EndOfLinePreference.TextDefined,
  ): number {
    this.#assertNotDisposed();
    const baseLen = this.#buffer.getLength();
    if (eol === EndOfLinePreference.TextDefined) {
      return baseLen;
    }
    const currentEolLen = this.#buffer.getEOL().length;
    const targetEolLen = eol === EndOfLinePreference.CRLF ? 2 : 1;
    if (currentEolLen === targetEolLen) {
      return baseLen;
    }
    return (
      baseLen +
      (this.#buffer.getLineCount() - 1) * (targetEolLen - currentEolLen)
    );
  }

  /**
   * Replaces the entire document text, clears undo/redo history, applies the
   * full-range edit to decorations, and emits a flush content-change event.
   */
  setValue(newValue: string): void {
    this.#assertNotDisposed();
    const oldFullRange = this.getFullModelRange();
    const oldLength = this.#buffer.getLength();

    const extracted = extractBom(newValue);
    this.#bom = extracted.bom;
    this.#buffer = PieceTreeBuffer.fromString(extracted.text, this.#defaultEOL);
    this.#undoStack.clear();

    this.#versionId++;
    this.#alternativeVersionId = this.#versionId;

    const newText = this.#buffer.getValue(EndOfLinePreference.TextDefined);
    const change: IModelContentChange = {
      range: oldFullRange,
      rangeOffset: 0,
      rangeLength: oldLength,
      text: newText,
    };

    this.#decorations.applyEdits([change]);
    this.#onDidChangeContent.fire({
      changes: [change],
      eol: this.#buffer.getEOL(),
      versionId: this.#versionId,
      isUndoing: false,
      isRedoing: false,
      isFlush: true,
      isEolChange: false,
    });
  }

  /** Returns all lines of the model without trailing EOL characters. */
  getLinesContent(): string[] {
    this.#assertNotDisposed();
    return this.#buffer.getLinesContent();
  }

  /** Returns the total number of lines in the model (always at least `1`). */
  getLineCount(): number {
    this.#assertNotDisposed();
    return this.#buffer.getLineCount();
  }

  /** Returns the text of the 1-based line `lineNumber` without trailing EOLs. */
  getLineContent(lineNumber: number): string {
    this.#assertNotDisposed();
    return this.#buffer.getLineContent(lineNumber);
  }

  /** Returns the UTF-16 length of the 1-based line `lineNumber` excluding EOLs. */
  getLineLength(lineNumber: number): number {
    this.#assertNotDisposed();
    return this.#buffer.getLineLength(lineNumber);
  }

  /** Returns the minimum 1-based column on `lineNumber` (always `1`). */
  getLineMinColumn(_lineNumber: number): number {
    this.#assertNotDisposed();
    return 1;
  }

  /** Returns the maximum 1-based column on `lineNumber` (`getLineLength(lineNumber) + 1`). */
  getLineMaxColumn(lineNumber: number): number {
    this.#assertNotDisposed();
    return this.#buffer.getLineLength(lineNumber) + 1;
  }

  /**
   * Returns the 1-based column of the first non-whitespace character on
   * `lineNumber`, or `0` if the line is empty or whitespace-only.
   */
  getLineFirstNonWhitespaceColumn(lineNumber: number): number {
    this.#assertNotDisposed();
    const line = this.#buffer.getLineContent(lineNumber);
    for (let i = 0; i < line.length; i++) {
      const ch = line.charCodeAt(i);
      if (ch !== CHAR_SPACE && ch !== CHAR_TAB) {
        return i + 1;
      }
    }
    return 0;
  }

  /**
   * Returns the 1-based column immediately after the last non-whitespace
   * character on `lineNumber`, or `0` if the line is empty or whitespace-only.
   */
  getLineLastNonWhitespaceColumn(lineNumber: number): number {
    this.#assertNotDisposed();
    const line = this.#buffer.getLineContent(lineNumber);
    for (let i = line.length - 1; i >= 0; i--) {
      const ch = line.charCodeAt(i);
      if (ch !== CHAR_SPACE && ch !== CHAR_TAB) {
        return i + 2;
      }
    }
    return 0;
  }

  /** Returns a {@link Range} spanning the entire document. */
  getFullModelRange(): Range {
    this.#assertNotDisposed();
    const lineCount = this.#buffer.getLineCount();
    return new Range(
      1,
      1,
      lineCount,
      this.#buffer.getLineLength(lineCount) + 1,
    );
  }

  /** Returns the text inside `range` using the requested EOL preference. */
  getValueInRange(
    range: IRange,
    eol: EndOfLinePreference = EndOfLinePreference.TextDefined,
  ): string {
    this.#assertNotDisposed();
    const valid = this.validateRange(range);
    return this.#buffer.getValueInRange(valid, eol);
  }

  /** Returns the UTF-16 code-unit length of the text inside `range`. */
  getValueLengthInRange(
    range: IRange,
    eol: EndOfLinePreference = EndOfLinePreference.TextDefined,
  ): number {
    this.#assertNotDisposed();
    const valid = this.validateRange(range);
    const startOffset = this.#buffer.getOffsetAt(
      valid.startLineNumber,
      valid.startColumn,
    );
    const endOffset = this.#buffer.getOffsetAt(
      valid.endLineNumber,
      valid.endColumn,
    );
    let len = endOffset - startOffset;
    if (eol !== EndOfLinePreference.TextDefined) {
      const currentEolLen = this.#buffer.getEOL().length;
      const targetEolLen = eol === EndOfLinePreference.CRLF ? 2 : 1;
      if (currentEolLen !== targetEolLen) {
        const lineBreaks = valid.endLineNumber - valid.startLineNumber;
        len += lineBreaks * (targetEolLen - currentEolLen);
      }
    }
    return len;
  }

  /**
   * Returns the number of Unicode code points (treating UTF-16 surrogate pairs
   * as single characters) inside `range`.
   */
  getCharacterCountInRange(
    range: IRange,
    eol: EndOfLinePreference = EndOfLinePreference.TextDefined,
  ): number {
    this.#assertNotDisposed();
    const text = this.getValueInRange(range, eol);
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

  /** Converts a 1-based {@link IPosition} to a 0-based UTF-16 buffer offset. */
  getOffsetAt(position: IPosition): number {
    this.#assertNotDisposed();
    const valid = this.validatePosition(position);
    return this.#buffer.getOffsetAt(valid.lineNumber, valid.column);
  }

  /** Converts a 0-based UTF-16 buffer offset to a 1-based {@link Position}. */
  getPositionAt(offset: number): Position {
    this.#assertNotDisposed();
    return this.#buffer.getPositionAt(offset);
  }

  /**
   * Clamps `position` to valid model bounds and avoids splitting UTF-16
   * surrogate pairs.
   */
  validatePosition(position: IPosition): Position {
    this.#assertNotDisposed();
    const lineCount = this.#buffer.getLineCount();
    const rawLine = Number.isFinite(position.lineNumber)
      ? Math.floor(position.lineNumber)
      : 1;
    const lineNumber = Math.max(1, Math.min(lineCount, rawLine));

    const lineLen = this.#buffer.getLineLength(lineNumber);
    const maxColumn = lineLen + 1;
    const rawCol = Number.isFinite(position.column)
      ? Math.floor(position.column)
      : 1;
    let column = Math.max(1, Math.min(maxColumn, rawCol));

    if (column > 1 && column <= lineLen) {
      const prevCode = this.#buffer.getLineCharCode(lineNumber, column - 2);
      const currCode = this.#buffer.getLineCharCode(lineNumber, column - 1);
      if (isHighSurrogate(prevCode) && isLowSurrogate(currCode)) {
        column--;
      }
    }

    return new Position(lineNumber, column);
  }

  /**
   * Orders and clamps `range` to valid model bounds without splitting UTF-16
   * surrogate pairs.
   */
  validateRange(range: IRange): Range {
    this.#assertNotDisposed();
    const ordered = Range.lift(range);
    const start = this.validatePosition({
      lineNumber: ordered.startLineNumber,
      column: ordered.startColumn,
    });
    if (ordered.isEmpty()) {
      return new Range(
        start.lineNumber,
        start.column,
        start.lineNumber,
        start.column,
      );
    }

    const lineCount = this.#buffer.getLineCount();
    const rawEndLine = Number.isFinite(ordered.endLineNumber)
      ? Math.floor(ordered.endLineNumber)
      : 1;
    const endLine = Math.max(1, Math.min(lineCount, rawEndLine));
    const endLineLen = this.#buffer.getLineLength(endLine);
    const rawEndCol = Number.isFinite(ordered.endColumn)
      ? Math.floor(ordered.endColumn)
      : 1;
    let endCol = Math.max(1, Math.min(endLineLen + 1, rawEndCol));

    if (endCol > 1 && endCol <= endLineLen) {
      const prevCode = this.#buffer.getLineCharCode(endLine, endCol - 2);
      const currCode = this.#buffer.getLineCharCode(endLine, endCol - 1);
      if (isHighSurrogate(prevCode) && isLowSurrogate(currCode)) {
        endCol++;
      }
    }

    return new Range(start.lineNumber, start.column, endLine, endCol);
  }

  /**
   * Returns the {@link Position} reached by advancing `offset` UTF-16 code units
   * from `position`, clamped to document bounds.
   */
  modifyPosition(position: IPosition, offset: number): Position {
    this.#assertNotDisposed();
    const currentOffset = this.getOffsetAt(position);
    const target = Math.max(
      0,
      Math.min(this.#buffer.getLength(), currentOffset + offset),
    );
    return this.#buffer.getPositionAt(target);
  }

  /**
   * Returns the word intersecting `position`, or `null` if no word is present
   * at that position.
   */
  getWordAtPosition(
    position: IPosition,
    wordDefinition?: RegExp,
  ): WordAtPosition | null {
    this.#assertNotDisposed();
    const valid = this.validatePosition(position);
    const lineContent = this.#buffer.getLineContent(valid.lineNumber);
    const cursorIdx = valid.column - 1;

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

  /**
   * Returns the prefix of the word at `position` ending at `position.column`
   * (or an empty word at `position.column` when outside a word).
   */
  getWordUntilPosition(
    position: IPosition,
    wordDefinition?: RegExp,
  ): WordAtPosition {
    this.#assertNotDisposed();
    const valid = this.validatePosition(position);
    const word = this.getWordAtPosition(valid, wordDefinition);
    if (word === null) {
      return {
        word: "",
        startColumn: valid.column,
        endColumn: valid.column,
      };
    }
    return {
      word: word.word.substring(0, valid.column - word.startColumn),
      startColumn: word.startColumn,
      endColumn: valid.column,
    };
  }

  /** Returns the active end-of-line string (`"\n"` or `"\r\n"`). */
  getEOL(): string {
    this.#assertNotDisposed();
    return this.#buffer.getEOL();
  }

  /** Returns the active {@link EndOfLineSequence}. */
  getEndOfLineSequence(): EndOfLineSequence {
    this.#assertNotDisposed();
    return this.#buffer.getEOL() === "\r\n"
      ? EndOfLineSequence.CRLF
      : EndOfLineSequence.LF;
  }

  /**
   * Converts all line endings to `eol` and emits a content change with
   * `isEolChange: true`. Does not push onto the undo stack.
   */
  setEOL(eol: EndOfLineSequence): void {
    this.#assertNotDisposed();
    const newEol: UndoRedoEolSequence =
      eol === EndOfLineSequence.CRLF ? "\r\n" : "\n";
    if (this.#buffer.getEOL() === newEol) {
      return;
    }
    this.#buffer.setEOL(newEol);
    this.#versionId++;
    this.#alternativeVersionId = this.#versionId;
    this.#onDidChangeContent.fire({
      changes: [],
      eol: newEol,
      versionId: this.#versionId,
      isUndoing: false,
      isRedoing: false,
      isFlush: false,
      isEolChange: true,
    });
  }

  /**
   * Converts all line endings to `eol`, pushes the EOL transition onto the
   * undo stack so {@link undo} restores the previous EOL, and emits a content
   * change with `isEolChange: true`.
   */
  pushEOL(eol: EndOfLineSequence): void {
    this.#assertNotDisposed();
    const prevEol: UndoRedoEolSequence =
      this.#buffer.getEOL() === "\r\n" ? "\r\n" : "\n";
    const newEol: UndoRedoEolSequence =
      eol === EndOfLineSequence.CRLF ? "\r\n" : "\n";
    if (prevEol === newEol) {
      return;
    }

    const beforeVersionId = this.#versionId;
    this.#buffer.setEOL(newEol);
    this.#versionId++;
    this.#undoStack.pushEdit(
      {
        forwardEdits: [],
        inverseEdits: [],
        beforeCursorState: null,
        afterCursorState: null,
        eolChange: { before: prevEol, after: newEol },
      },
      beforeVersionId,
      this.#versionId,
    );
    this.#alternativeVersionId = this.#undoStack.getAlternativeVersionId(
      this.#versionId,
    );

    this.#onDidChangeContent.fire({
      changes: [],
      eol: newEol,
      versionId: this.#versionId,
      isUndoing: false,
      isRedoing: false,
      isFlush: false,
      isEolChange: true,
    });
  }

  /** Returns the current language identifier. */
  getLanguageId(): string {
    return this.#languageId;
  }

  /** Updates the language identifier and emits {@link onDidChangeLanguage} if changed. */
  setLanguage(languageId: string): void {
    this.#assertNotDisposed();
    if (languageId === this.#languageId) {
      return;
    }
    const oldLanguage = this.#languageId;
    this.#languageId = languageId;
    this.#onDidChangeLanguage.fire({
      oldLanguage,
      newLanguage: languageId,
    });
  }

  /** Returns the monotonically increasing content version identifier. */
  getVersionId(): number {
    return this.#versionId;
  }

  /**
   * Returns the alternative version identifier representing logical content
   * equivalence across undo/redo operations.
   */
  getAlternativeVersionId(): number {
    return this.#alternativeVersionId;
  }

  /** Returns a snapshot of the current resolved model options. */
  getOptions(): TextModelResolvedOptions {
    return {
      tabSize: this.#tabSize,
      indentSize: this.#indentSize,
      insertSpaces: this.#insertSpaces,
      trimAutoWhitespace: this.#trimAutoWhitespace,
      defaultEOL: this.#defaultEOL,
    };
  }

  /** Updates model formatting options and emits {@link onDidChangeOptions} if any changed. */
  updateOptions(newOpts: ITextModelUpdateOptions): void {
    this.#assertNotDisposed();
    const oldTabSize = this.#tabSize;
    const oldIndentSize = this.#indentSize;
    const oldInsertSpaces = this.#insertSpaces;
    const oldTrimAutoWhitespace = this.#trimAutoWhitespace;

    if (newOpts.tabSize !== undefined) {
      this.#tabSize = normalizePositiveInt(newOpts.tabSize, this.#tabSize);
    }

    if (newOpts.indentSize !== undefined) {
      if (newOpts.indentSize === "tabSize") {
        this.#indentSizeIsTabSize = true;
        this.#indentSize = this.#tabSize;
      } else {
        this.#indentSizeIsTabSize = false;
        this.#indentSize = normalizePositiveInt(
          newOpts.indentSize,
          this.#indentSize,
        );
      }
    } else if (this.#indentSizeIsTabSize) {
      this.#indentSize = this.#tabSize;
    }

    if (newOpts.insertSpaces !== undefined) {
      this.#insertSpaces = newOpts.insertSpaces;
    }

    if (newOpts.trimAutoWhitespace !== undefined) {
      this.#trimAutoWhitespace = newOpts.trimAutoWhitespace;
    }

    const tabSizeChanged = this.#tabSize !== oldTabSize;
    const indentSizeChanged = this.#indentSize !== oldIndentSize;
    const insertSpacesChanged = this.#insertSpaces !== oldInsertSpaces;
    const trimAutoWhitespaceChanged =
      this.#trimAutoWhitespace !== oldTrimAutoWhitespace;

    if (
      tabSizeChanged ||
      indentSizeChanged ||
      insertSpacesChanged ||
      trimAutoWhitespaceChanged
    ) {
      this.#onDidChangeOptions.fire({
        tabSize: tabSizeChanged,
        indentSize: indentSizeChanged,
        insertSpaces: insertSpacesChanged,
        trimAutoWhitespace: trimAutoWhitespaceChanged,
      });
    }
  }

  /**
   * Scans up to the first 1000 lines to infer tabs vs spaces and common indent
   * step (`2`, `4`, or `8`), updating model options accordingly.
   */
  detectIndentation(
    defaultInsertSpaces: boolean,
    defaultTabSize: number,
  ): void {
    this.#assertNotDisposed();
    const normalizedDefaultTab = normalizePositiveInt(defaultTabSize, 4);
    const maxLines = Math.min(
      MAX_DETECT_INDENTATION_LINES,
      this.#buffer.getLineCount(),
    );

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
      const line = this.#buffer.getLineContent(lineNumber);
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

    this.updateOptions({
      insertSpaces: detectedInsertSpaces,
      tabSize: detectedTabSize,
    });
  }

  /**
   * Normalizes leading whitespace on every line of `str` to match the model's
   * current `insertSpaces` and `tabSize` options.
   */
  normalizeIndentation(str: string): string {
    this.#assertNotDisposed();
    if (str.length === 0) return "";

    const tabSize = this.#tabSize;
    const insertSpaces = this.#insertSpaces;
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

  /**
   * Validates, rejects overlapping ranges, and applies `operations` in reverse
   * offset order without pushing to the undo stack. Returns inverse edits
   * aligned with `operations`.
   */
  applyEdits(
    operations: readonly IIdentifiedSingleEditOperation[],
  ): IValidEditOperation[] {
    this.#assertNotDisposed();
    if (operations.length === 0) {
      return [];
    }

    const applied = this.#applyEditBatch(operations);
    if (applied.changes.length > 0) {
      this.#versionId++;
      this.#alternativeVersionId = this.#versionId;
      this.#decorations.applyEdits(applied.changes);
      this.#onDidChangeContent.fire({
        changes: applied.changes,
        eol: this.#buffer.getEOL(),
        versionId: this.#versionId,
        isUndoing: false,
        isRedoing: false,
        isFlush: false,
        isEolChange: false,
      });
    }

    return applied.inverseEdits;
  }

  /**
   * Applies `editOperations`, records forward and inverse edits plus cursor
   * states on the undo stack, and returns the computed post-edit cursor state.
   */
  pushEditOperations(
    beforeCursorState: readonly Selection[] | null,
    editOperations: readonly IIdentifiedSingleEditOperation[],
    cursorStateComputer?: CursorStateComputer | null,
    groupLabel?: string,
  ): readonly Selection[] | null {
    this.#assertNotDisposed();
    if (editOperations.length === 0) {
      return cursorStateComputer ? cursorStateComputer([]) : null;
    }

    const beforeVersionId = this.#versionId;
    const applied = this.#applyEditBatch(editOperations);
    const afterCursorState = cursorStateComputer
      ? cursorStateComputer(applied.inverseEdits)
      : null;

    if (applied.changes.length > 0) {
      this.#versionId++;
      this.#undoStack.pushEdit(
        {
          forwardEdits: applied.forwardEdits,
          inverseEdits: applied.inverseEdits,
          beforeCursorState,
          afterCursorState,
        },
        beforeVersionId,
        this.#versionId,
        groupLabel,
      );
      this.#alternativeVersionId = this.#undoStack.getAlternativeVersionId(
        this.#versionId,
      );
      this.#decorations.applyEdits(applied.changes);
      this.#onDidChangeContent.fire({
        changes: applied.changes,
        eol: this.#buffer.getEOL(),
        versionId: this.#versionId,
        isUndoing: false,
        isRedoing: false,
        isFlush: false,
        isEolChange: false,
      });
    }

    return afterCursorState;
  }

  /** Closes the current undo coalescing group to start a new undo boundary. */
  pushStackElement(): void {
    this.#assertNotDisposed();
    this.#undoStack.pushStackElement();
  }

  /**
   * Undoes the most recent grouped edit (or EOL transition) and returns the
   * restored cursor state, or `null` if nothing can be undone.
   */
  undo(): readonly Selection[] | null {
    this.#assertNotDisposed();
    const element = this.#undoStack.peekUndo();
    const step = this.#undoStack.undo();
    if (element === null || step === null) {
      return null;
    }

    const allChanges: IModelContentChange[] = [];
    let isEolChange = false;

    for (let i = element.edits.length - 1; i >= 0; i--) {
      const rec = element.edits[i];
      if (rec.inverseEdits.length > 0) {
        const applied = this.#applyEditBatch(rec.inverseEdits);
        allChanges.push(...applied.changes);
      }
      if (rec.eolChange !== undefined) {
        if (this.#buffer.getEOL() !== rec.eolChange.before) {
          this.#buffer.setEOL(rec.eolChange.before);
          isEolChange = true;
        }
      }
    }

    this.#versionId++;
    this.#alternativeVersionId = this.#undoStack.getAlternativeVersionId(
      this.#versionId,
    );

    if (allChanges.length > 0) {
      this.#decorations.applyEdits(allChanges);
    }

    if (allChanges.length > 0 || isEolChange) {
      this.#onDidChangeContent.fire({
        changes: allChanges,
        eol: this.#buffer.getEOL(),
        versionId: this.#versionId,
        isUndoing: true,
        isRedoing: false,
        isFlush: false,
        isEolChange,
      });
    }

    return step.cursorState;
  }

  /**
   * Redoes the most recently undone grouped edit (or EOL transition) and
   * returns the restored cursor state, or `null` if nothing can be redone.
   */
  redo(): readonly Selection[] | null {
    this.#assertNotDisposed();
    const element = this.#undoStack.peekRedo();
    const step = this.#undoStack.redo();
    if (element === null || step === null) {
      return null;
    }

    const allChanges: IModelContentChange[] = [];
    let isEolChange = false;

    for (const rec of element.edits) {
      if (rec.forwardEdits.length > 0) {
        const applied = this.#applyEditBatch(rec.forwardEdits);
        allChanges.push(...applied.changes);
      }
      if (rec.eolChange !== undefined) {
        if (this.#buffer.getEOL() !== rec.eolChange.after) {
          this.#buffer.setEOL(rec.eolChange.after);
          isEolChange = true;
        }
      }
    }

    this.#versionId++;
    this.#alternativeVersionId = this.#undoStack.getAlternativeVersionId(
      this.#versionId,
    );

    if (allChanges.length > 0) {
      this.#decorations.applyEdits(allChanges);
    }

    if (allChanges.length > 0 || isEolChange) {
      this.#onDidChangeContent.fire({
        changes: allChanges,
        eol: this.#buffer.getEOL(),
        versionId: this.#versionId,
        isUndoing: false,
        isRedoing: true,
        isFlush: false,
        isEolChange,
      });
    }

    return step.cursorState;
  }

  /** Returns `true` if at least one edit can be undone. */
  canUndo(): boolean {
    return this.#undoStack.canUndo();
  }

  /** Returns `true` if at least one edit can be redone. */
  canRedo(): boolean {
    return this.#undoStack.canRedo();
  }

  /** Creates a point-in-time chunked {@link ITextSnapshot} of the model. */
  createSnapshot(preserveBOM = false): ITextSnapshot {
    this.#assertNotDisposed();
    return this.#buffer.createSnapshot(preserveBOM ? this.#bom : "");
  }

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
  ): FindMatch[] {
    this.#assertNotDisposed();
    if (searchString.length === 0) {
      return [];
    }

    const limit =
      limitResultCount === undefined
        ? Number.POSITIVE_INFINITY
        : Math.max(0, Math.floor(limitResultCount));
    if (limit === 0) {
      return [];
    }

    const regex = this.#compileSearchRegex(searchString, isRegex, matchCase);
    if (regex === null) {
      return [];
    }

    const separatorSet =
      wordSeparators !== null ? new Set(Array.from(wordSeparators)) : null;

    let scopes: Range[];
    if (typeof searchOnlyEditableRangeOrScope === "boolean") {
      scopes = [this.getFullModelRange()];
    } else if (isRangeArray(searchOnlyEditableRangeOrScope)) {
      scopes = searchOnlyEditableRangeOrScope.map((r) => this.validateRange(r));
    } else {
      scopes = [this.validateRange(searchOnlyEditableRangeOrScope)];
    }

    const results: FindMatch[] = [];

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
        this.#buffer.getLineLength(scope.endLineNumber) + 1,
      );
      const lfText = this.#buffer.getValueInRange(
        alignedRange,
        EndOfLinePreference.LF,
      );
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
          this.#matchesWordBoundaries(matchRange, separatorSet)
        ) {
          results.push({
            range: matchRange,
            matches: captureMatches ? Array.from(match, (g) => g ?? "") : null,
          });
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
  ): FindMatch | null {
    this.#assertNotDisposed();
    if (searchString.length === 0) {
      return null;
    }

    const start = this.validatePosition(searchStart);
    const allMatches = this.findMatches(
      searchString,
      true,
      isRegex,
      matchCase,
      wordSeparators,
      captureMatches,
    );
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
  ): FindMatch | null {
    this.#assertNotDisposed();
    if (searchString.length === 0) {
      return null;
    }

    const start = this.validatePosition(searchStart);
    const allMatches = this.findMatches(
      searchString,
      true,
      isRegex,
      matchCase,
      wordSeparators,
      captureMatches,
    );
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

  /**
   * Atomically removes `oldDecorations` and adds `newDecorations` for
   * `ownerId` (default `0`), returning the new decoration IDs.
   */
  deltaDecorations(
    oldDecorations: readonly string[],
    newDecorations: readonly IModelDeltaDecoration[],
    ownerId = 0,
  ): string[] {
    this.#assertNotDisposed();
    return this.#decorations.deltaDecorations(
      ownerId,
      oldDecorations,
      newDecorations,
      (r) => this.validateRange(r),
    );
  }

  /**
   * Creates a scoped {@link IEditorDecorationsCollection} bound to `ownerId`
   * (default `0`).
   */
  createDecorationsCollection(
    initialDecorations?: readonly IModelDeltaDecoration[],
    ownerId = 0,
  ): IEditorDecorationsCollection {
    this.#assertNotDisposed();
    return this.#decorations.createDecorationsCollection(
      ownerId,
      initialDecorations,
      (r) => this.validateRange(r),
    );
  }

  /** Returns the current tracked {@link Range} for decoration `id`, or `null`. */
  getDecorationRange(id: string): Range | null {
    return this.#decorations.getDecorationRange(id);
  }

  /** Returns the {@link IModelDecorationOptions} for decoration `id`, or `null`. */
  getDecorationOptions(id: string): IModelDecorationOptions | null {
    return this.#decorations.getDecorationOptions(id);
  }

  /**
   * Returns all decorations visible to `ownerId`, optionally excluding
   * validation squiggle decorations.
   */
  getAllDecorations(
    ownerId?: number,
    filterOutValidation = false,
  ): IModelDecoration[] {
    return this.#decorations.getAllDecorations(ownerId, filterOutValidation);
  }

  /** Returns all decorations overlapping `lineNumber` visible to `ownerId`. */
  getLineDecorations(lineNumber: number, ownerId?: number): IModelDecoration[] {
    return this.#decorations.getLineDecorations(lineNumber, ownerId);
  }

  /**
   * Returns all decorations overlapping `[startLineNumber, endLineNumber]`
   * visible to `ownerId`.
   */
  getLinesDecorations(
    startLineNumber: number,
    endLineNumber: number,
    ownerId?: number,
  ): IModelDecoration[] {
    return this.#decorations.getLinesDecorations(
      startLineNumber,
      endLineNumber,
      ownerId,
    );
  }

  /** Returns all decorations intersecting or touching `range` visible to `ownerId`. */
  getDecorationsInRange(range: IRange, ownerId?: number): IModelDecoration[] {
    const valid = this.#disposed
      ? Range.lift(range)
      : this.validateRange(range);
    return this.#decorations.getDecorationsInRange(valid, ownerId);
  }

  /** Disposes the model, clearing history, decorations, and event listeners. */
  dispose(): void {
    if (this.#disposed || this.#disposing) {
      return;
    }
    this.#disposing = true;
    this.#onWillDispose.fire();
    this.#disposed = true;
    this.#disposing = false;

    this.#decorations.dispose();
    this.#undoStack.clear();
    this.#onDidChangeContent.dispose();
    this.#onDidChangeLanguage.dispose();
    this.#onDidChangeOptions.dispose();
    this.#onWillDispose.dispose();
  }

  #assertNotDisposed(): void {
    if (this.#disposed) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Cannot use disposed TextModel ${this.id}.`,
        { context: { id: this.id, uri: this.uri.toString() } },
      );
    }
  }

  #applyEditBatch(operations: readonly IIdentifiedSingleEditOperation[]): {
    readonly changes: IModelContentChange[];
    readonly forwardEdits: IValidEditOperation[];
    readonly inverseEdits: IValidEditOperation[];
  } {
    const activeEol: UndoRedoEolSequence =
      this.#buffer.getEOL() === "\r\n" ? "\r\n" : "\n";

    const indexed: IndexedValidatedEdit[] = operations.map((op, index) => ({
      originalIndex: index,
      range: this.validateRange(op.range),
      text: op.text === null ? "" : normalizeTextEol(op.text, activeEol),
    }));

    // Sort ascending by range start, then end, then original index.
    const sorted = [...indexed].sort((a, b) => {
      const cmp = Range.compareRangesUsingStarts(a.range, b.range);
      return cmp !== 0 ? cmp : a.originalIndex - b.originalIndex;
    });

    // Reject overlapping ranges (where a subsequent edit starts strictly before
    // the previous edit ends). Touching adjacent ranges and co-located empty
    // insertions are permitted.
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

    // Snapshot pre-edit offsets and replaced text in ascending order.
    const startOffsets: number[] = new Array<number>(sorted.length);
    const rangeLengths: number[] = new Array<number>(sorted.length);
    const deletedTexts: string[] = new Array<string>(sorted.length);

    for (let i = 0; i < sorted.length; i++) {
      const edit = sorted[i];
      const startOff = this.#buffer.getOffsetAt(
        edit.range.startLineNumber,
        edit.range.startColumn,
      );
      const endOff = this.#buffer.getOffsetAt(
        edit.range.endLineNumber,
        edit.range.endColumn,
      );
      const len = endOff - startOff;
      startOffsets[i] = startOff;
      rangeLengths[i] = len;
      deletedTexts[i] =
        len > 0
          ? this.#buffer.getValueInRange(
              edit.range,
              EndOfLinePreference.TextDefined,
            )
          : "";
    }

    // Apply in reverse offset order so earlier offsets remain valid.
    const changes: IModelContentChange[] = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
      const edit = sorted[i];
      const startOff = startOffsets[i];
      const len = rangeLengths[i];
      if (len === 0 && edit.text.length === 0) {
        continue;
      }
      if (len > 0) {
        this.#buffer.delete(startOff, len);
      }
      if (edit.text.length > 0) {
        this.#buffer.insert(startOff, edit.text, true);
      }
      changes.push({
        range: edit.range,
        rangeOffset: startOff,
        rangeLength: len,
        text: edit.text,
      });
    }

    // Compute exact post-edit inverse ranges using cumulative offset deltas,
    // mapped back to the caller's original operation order.
    const inverseEdits: IValidEditOperation[] = new Array<IValidEditOperation>(
      sorted.length,
    );
    const forwardEdits: IValidEditOperation[] = new Array<IValidEditOperation>(
      sorted.length,
    );
    let cumulativeDelta = 0;

    for (let i = 0; i < sorted.length; i++) {
      const edit = sorted[i];
      const newStartOff = startOffsets[i] + cumulativeDelta;
      const newEndOff = newStartOff + edit.text.length;
      cumulativeDelta += edit.text.length - rangeLengths[i];

      const invStart = this.#buffer.getPositionAt(newStartOff);
      const invEnd = this.#buffer.getPositionAt(newEndOff);
      inverseEdits[edit.originalIndex] = {
        range: Range.fromPositions(invStart, invEnd),
        text: deletedTexts[i],
      };
      forwardEdits[edit.originalIndex] = {
        range: edit.range,
        text: edit.text,
      };
    }

    return { changes, forwardEdits, inverseEdits };
  }

  #compileSearchRegex(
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

  #matchesWordBoundaries(
    range: Range,
    separatorSet: ReadonlySet<string> | null,
  ): boolean {
    if (separatorSet === null) {
      return true;
    }

    const startLine = this.#buffer.getLineContent(range.startLineNumber);
    if (range.startColumn > 1) {
      const prevChar = startLine.charAt(range.startColumn - 2);
      if (!isWordBoundaryChar(prevChar, separatorSet)) {
        return false;
      }
    }

    const endLine =
      range.endLineNumber === range.startLineNumber
        ? startLine
        : this.#buffer.getLineContent(range.endLineNumber);
    if (range.endColumn <= endLine.length) {
      const nextChar = endLine.charAt(range.endColumn - 1);
      if (!isWordBoundaryChar(nextChar, separatorSet)) {
        return false;
      }
    }

    return true;
  }
}

/**
 * Registry managing active {@link TextModel} instances keyed by canonical
 * {@link Uri} string, with lifecycle events and automatic cleanup on disposal.
 */
export class ModelRegistry {
  readonly #models = new Map<string, TextModel>();
  readonly #onDidCreateModel = new EventSignal<TextModel>();
  readonly #onWillDisposeModel = new EventSignal<TextModel>();
  #nextUriCounter = 1;

  /** Event fired immediately after a model is created and registered. */
  readonly onDidCreateModel: IEvent<TextModel> = this.#onDidCreateModel.event;

  /** Event fired immediately before a registered model is disposed. */
  readonly onWillDisposeModel: IEvent<TextModel> =
    this.#onWillDisposeModel.event;

  /**
   * Creates and registers a new {@link TextModel}.
   *
   * When `uri` is omitted, a deterministic `inmemory://model/<counter>` URI is
   * assigned. Throws {@link FourError} (`INVALID_APPLICATION_STATE`) if an
   * active model with the same canonical URI already exists.
   */
  createModel(
    value: string,
    language = "plaintext",
    uri?: Uri,
    options?: ITextModelOptions,
  ): TextModel {
    let resolvedUri: Uri;
    if (uri !== undefined) {
      resolvedUri = uri;
    } else {
      let candidate: Uri;
      do {
        candidate = Uri.parse(`inmemory://model/${this.#nextUriCounter++}`);
      } while (this.#models.has(candidate.toString()));
      resolvedUri = candidate;
    }

    const key = resolvedUri.toString();
    if (this.#models.has(key)) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `A model with URI ${JSON.stringify(key)} is already registered.`,
        { context: { uri: key } },
      );
    }

    const model = new TextModel(value, language, resolvedUri, options);
    this.#models.set(key, model);

    model.onWillDispose(() => {
      if (this.#models.get(key) === model) {
        this.#models.delete(key);
      }
      this.#onWillDisposeModel.fire(model);
    });

    this.#onDidCreateModel.fire(model);
    return model;
  }

  /**
   * Looks up an active model by {@link Uri} or URI string, returning `null` if
   * not registered.
   */
  getModel(uri: Uri | string): TextModel | null {
    if (typeof uri === "string") {
      return (
        this.#models.get(uri) ??
        this.#models.get(Uri.parse(uri).toString()) ??
        null
      );
    }
    return this.#models.get(uri.toString()) ?? null;
  }

  /** Returns a snapshot array of all active models registered in insertion order. */
  getModels(): TextModel[] {
    return Array.from(this.#models.values());
  }

  /** Updates the language identifier of `model`. */
  setModelLanguage(model: ITextModel, languageId: string): void {
    model.setLanguage(languageId);
  }

  /** Disposes every active model managed by this registry. */
  disposeAll(): void {
    const snapshot = this.getModels();
    for (const model of snapshot) {
      model.dispose();
    }
  }
}

/**
 * Returns the lazily created default {@link ModelRegistry} singleton.
 */
export function getDefaultModelRegistry(): ModelRegistry {
  if (defaultRegistry === null) {
    defaultRegistry = new ModelRegistry();
  }
  return defaultRegistry;
}

/**
 * Creates and registers a {@link TextModel} in the default {@link ModelRegistry}.
 */
export function createModel(
  value: string,
  language?: string,
  uri?: Uri,
  options?: ITextModelOptions,
): TextModel {
  return getDefaultModelRegistry().createModel(value, language, uri, options);
}

/**
 * Retrieves an active {@link TextModel} from the default {@link ModelRegistry}
 * by {@link Uri} or URI string, or `null` if not found.
 */
export function getModel(uri: Uri | string): TextModel | null {
  return getDefaultModelRegistry().getModel(uri);
}

/**
 * Returns all active {@link TextModel} instances in the default
 * {@link ModelRegistry}.
 */
export function getModels(): TextModel[] {
  return getDefaultModelRegistry().getModels();
}

/**
 * Sets the language identifier of `model` via the default {@link ModelRegistry}.
 */
export function setModelLanguage(model: ITextModel, languageId: string): void {
  getDefaultModelRegistry().setModelLanguage(model, languageId);
}

/**
 * Subscribes to model creation events on the default {@link ModelRegistry}.
 */
export const onDidCreateModel: IEvent<TextModel> = (listener) =>
  getDefaultModelRegistry().onDidCreateModel(listener);

/**
 * Subscribes to model disposal events on the default {@link ModelRegistry}.
 */
export const onWillDisposeModel: IEvent<TextModel> = (listener) =>
  getDefaultModelRegistry().onWillDisposeModel(listener);
