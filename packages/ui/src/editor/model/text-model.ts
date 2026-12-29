/**
 * Core text document model (`TextModel`) for the `@fourjs/ui` code editor
 * subsystem.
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
  Range,
  type IPosition,
  type IRange,
  type Position,
  type Selection,
} from "./primitives.js";
import {
  adjustLengthForEolPreference,
  clampPositionToBuffer,
  clampRangeToBuffer,
  compileSearchRegex,
  countCodePoints,
  detectIndentationFromLines,
  executeFindMatchesInScopes,
  extractBom,
  findFirstNonWhitespaceColumn,
  findLastNonWhitespaceColumn,
  findWordAtColumn,
  findWordUntilColumn,
  isRangeArray,
  normalizeIndentationString,
  normalizePositiveInt,
  selectNextMatch,
  selectPreviousMatch,
  validateAndSortEdits,
  type IModelLanguageChangedEvent,
  type IModelOptionsChangedEvent,
  type ITextModel,
  type ITextModelOptions,
} from "./text-model-types.js";
import {
  UndoRedoStack,
  type UndoRedoEditRecord,
  type UndoRedoEolSequence,
} from "./undo-redo.js";
import {
  EndOfLinePreference,
  EndOfLineSequence,
  EventSignal,
  Uri,
  type CursorStateComputer,
  type FindMatch,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IModelContentChange,
  type IModelContentChangedEvent,
  type ITextModelUpdateOptions,
  type ITextSnapshot,
  type IValidEditOperation,
  type TextModelResolvedOptions,
  type WordAtPosition,
} from "./uri-events.js";

/** Monotonic deterministic counter for `TextModel.id` values. */
let nextModelId = 1;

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
  // Adjacent deletions collapse to the same insertion point. Keep their
  // document order without changing the caller-aligned inverse edit array.
  readonly #inverseOrder = new WeakMap<
    IIdentifiedSingleEditOperation,
    number
  >();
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
    return adjustLengthForEolPreference(
      this.#buffer.getLength(),
      this.#buffer.getLineCount() - 1,
      this.#buffer.getEOL().length,
      eol,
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
    return findFirstNonWhitespaceColumn(
      this.#buffer.getLineContent(lineNumber),
    );
  }

  /**
   * Returns the 1-based column immediately after the last non-whitespace
   * character on `lineNumber`, or `0` if the line is empty or whitespace-only.
   */
  getLineLastNonWhitespaceColumn(lineNumber: number): number {
    this.#assertNotDisposed();
    return findLastNonWhitespaceColumn(this.#buffer.getLineContent(lineNumber));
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
    return adjustLengthForEolPreference(
      endOffset - startOffset,
      valid.endLineNumber - valid.startLineNumber,
      this.#buffer.getEOL().length,
      eol,
    );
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
    return countCodePoints(this.getValueInRange(range, eol));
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
    return clampPositionToBuffer(
      position,
      this.#buffer.getLineCount(),
      (line) => this.#buffer.getLineLength(line),
      (line, idx) => this.#buffer.getLineCharCode(line, idx),
    );
  }

  /**
   * Orders and clamps `range` to valid model bounds without splitting UTF-16
   * surrogate pairs.
   */
  validateRange(range: IRange): Range {
    this.#assertNotDisposed();
    return clampRangeToBuffer(
      range,
      this.#buffer.getLineCount(),
      (line) => this.#buffer.getLineLength(line),
      (line, idx) => this.#buffer.getLineCharCode(line, idx),
    );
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
    return findWordAtColumn(
      this.#buffer.getLineContent(valid.lineNumber),
      valid.column,
      wordDefinition,
    );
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
    return findWordUntilColumn(
      this.#buffer.getLineContent(valid.lineNumber),
      valid.column,
      wordDefinition,
    );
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
    const detected = detectIndentationFromLines(
      this.#buffer.getLineCount(),
      (line) => this.#buffer.getLineContent(line),
      defaultInsertSpaces,
      defaultTabSize,
    );
    this.updateOptions({
      insertSpaces: detected.insertSpaces,
      tabSize: detected.tabSize,
    });
  }

  /**
   * Normalizes leading whitespace on every line of `str` to match the model's
   * current `insertSpaces` and `tabSize` options.
   */
  normalizeIndentation(str: string): string {
    this.#assertNotDisposed();
    return normalizeIndentationString(str, this.#tabSize, this.#insertSpaces);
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
    this.#applyHistoryRecords(element.edits, true);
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
    this.#applyHistoryRecords(element.edits, false);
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

    const regex = compileSearchRegex(searchString, isRegex, matchCase);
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

    return executeFindMatchesInScopes(
      scopes,
      regex,
      separatorSet,
      captureMatches,
      limit,
      (line) => this.#buffer.getLineLength(line),
      (line) => this.#buffer.getLineContent(line),
      (range) => this.#buffer.getValueInRange(range, EndOfLinePreference.LF),
    );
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
    return selectNextMatch(allMatches, start);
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
    return selectPreviousMatch(allMatches, start);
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

  #applyHistoryRecords(
    records: readonly UndoRedoEditRecord[],
    isUndoing: boolean,
  ): void {
    const allChanges: IModelContentChange[] = [];
    let isEolChange = false;

    const start = isUndoing ? records.length - 1 : 0;
    const end = isUndoing ? -1 : records.length;
    const step = isUndoing ? -1 : 1;

    for (let i = start; i !== end; i += step) {
      const rec = records[i];
      const ops = isUndoing ? rec.inverseEdits : rec.forwardEdits;
      if (ops.length > 0) {
        const applied = this.#applyEditBatch(ops);
        for (const change of applied.changes) allChanges.push(change);
      }
      if (rec.eolChange !== undefined) {
        const targetEol = isUndoing
          ? rec.eolChange.before
          : rec.eolChange.after;
        if (this.#buffer.getEOL() !== targetEol) {
          this.#buffer.setEOL(targetEol);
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
        isUndoing,
        isRedoing: !isUndoing,
        isFlush: false,
        isEolChange,
      });
    }
  }

  #applyEditBatch(operations: readonly IIdentifiedSingleEditOperation[]): {
    readonly changes: IModelContentChange[];
    readonly forwardEdits: IValidEditOperation[];
    readonly inverseEdits: IValidEditOperation[];
  } {
    const activeEol: UndoRedoEolSequence =
      this.#buffer.getEOL() === "\r\n" ? "\r\n" : "\n";

    const sorted = validateAndSortEdits(
      operations,
      activeEol,
      (r) => this.validateRange(r),
      this.#inverseOrder,
    );

    // Snapshot pre-edit offsets and replaced text in ascending order.
    const startOffsets: number[] = new Array<number>(sorted.length);
    const rangeLengths: number[] = new Array<number>(sorted.length);
    const deletedTexts: string[] = new Array<string>(sorted.length);
    const forwardEdits: IValidEditOperation[] = new Array<IValidEditOperation>(
      sorted.length,
    );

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
      // History can replay the normalized edits directly in document order.
      forwardEdits[i] = {
        range: edit.range,
        text: edit.text,
        ...(operations[edit.originalIndex].forceMoveMarkers && {
          forceMoveMarkers: true,
        }),
      };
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
        ...forwardEdits[i],
        rangeOffset: startOff,
        rangeLength: len,
      });
    }

    // Compute exact post-edit inverse ranges using cumulative offset deltas,
    // mapped back to the caller's original operation order.
    const inverseEdits: IValidEditOperation[] = new Array<IValidEditOperation>(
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
      if (sorted.length > 1 && edit.text.length === 0) {
        this.#inverseOrder.set(inverseEdits[edit.originalIndex], i);
      }
    }

    return { changes, forwardEdits, inverseEdits };
  }
}
