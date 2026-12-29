/**
 * Clipboard (copy, cut, paste with whole-line and multi-cursor semantics) and
 * IME composition controllers for the `@fourjs/ui` code editor subsystem.
 *
 * Original clean TypeScript implementation for fourJS. Whole-line copy/paste
 * placement, multi-cursor paste distribution, and atomic undoable IME
 * composition lifecycle are inspired by the MIT-licensed Monaco Editor / VS
 * Code editor architecture.
 */

import { Position, Range, Selection } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IValidEditOperation,
} from "../model/uri-events.js";

/**
 * Platform-agnostic clipboard storage interface allowing headless, worker,
 * test, and browser host integrations without relying on DOM globals.
 */
export interface ClipboardAdapter {
  /** Writes plain text to the clipboard. */
  writeText(text: string): void | Promise<void>;
  /** Reads plain text from the clipboard. */
  readText(): string | Promise<string>;
}

/**
 * Deterministic in-memory {@link ClipboardAdapter} for headless, worker, and
 * test environments.
 */
export class MemoryClipboardAdapter implements ClipboardAdapter {
  #text: string;

  /**
   * Creates a new in-memory clipboard optionally seeded with `initialText`.
   */
  constructor(initialText = "") {
    this.#text = initialText;
  }

  /** Stores `text` in memory. */
  writeText(text: string): void {
    this.#text = text;
  }

  /** Returns the currently stored clipboard text. */
  readText(): string {
    return this.#text;
  }

  /** Resets the stored clipboard text to an empty string. */
  clear(): void {
    this.#text = "";
  }
}

/**
 * Metadata recorded when text is copied or cut by {@link ClipboardController}.
 */
export interface ClipboardPayloadMetadata {
  /** Full text written to the clipboard adapter. */
  readonly text: string;
  /** `true` when the payload came from copying whole lines of collapsed cursors. */
  readonly isWholeLine: boolean;
  /** Per-cursor copied snippets for multi-cursor operations, or `null` otherwise. */
  readonly multicursorText: readonly string[] | null;
}

/**
 * Result produced by {@link ClipboardController.cut}, containing the copied
 * payload along with the deletion edits and resulting cursor selections.
 */
export interface ClipboardResult {
  /** Full text copied to the clipboard. */
  readonly text: string;
  /** `true` when whole lines were cut from collapsed cursors. */
  readonly isWholeLine: boolean;
  /** Non-overlapping deletion edit operations to apply to the model. */
  readonly edits: readonly IIdentifiedSingleEditOperation[];
  /** Post-cut cursor selections after applying {@link edits}. */
  readonly selections: readonly Selection[];
}

/**
 * Planned paste edit batch and resulting post-paste cursor selections returned
 * by {@link ClipboardController.computePasteEdits}.
 */
export interface ClipboardPasteEdits {
  /** Non-overlapping edit operations implementing the paste. */
  readonly edits: readonly IIdentifiedSingleEditOperation[];
  /** Post-paste cursor selections after applying {@link edits}. */
  readonly afterSelections: readonly Selection[];
}

/**
 * Snapshot of the current IME composition state exposed by
 * {@link IMEController}.
 */
export interface IMECompositionState {
  /** `true` while an IME composition session is in progress. */
  readonly isComposing: boolean;
  /** Current document range occupied by the composition preview text, or `null` when idle. */
  readonly range: Range | null;
  /** Current composition preview text (empty string when idle). */
  readonly text: string;
  /** Anchor position where the active composition started, or `null` when idle. */
  readonly startPosition: Position | null;
}

/**
 * Event payload emitted on IME composition lifecycle transitions.
 */
export interface IMECompositionEvent {
  /** Composition state snapshot at the time the event fired. */
  readonly state: IMECompositionState;
}

/**
 * Result returned by {@link IMEController.endComposition}.
 */
export interface IMECompositionCommitResult {
  /** Final committed text written into the model. */
  readonly committedText: string;
  /** Post-commit cursor selection. */
  readonly selection: Selection;
}

interface PlannedEditMetrics {
  readonly editRange: Range;
  readonly insertText: string;
  readonly postStartLine: number;
  readonly postStartCol: number;
  readonly postEndLine: number;
  readonly postEndCol: number;
}

interface IndexedPastePlan {
  readonly selectionIndex: number;
  readonly originalSelection: Selection;
  readonly editRange: Range;
  readonly insertText: string;
  readonly isWholeLineCursor: boolean;
}

interface LineRun {
  readonly startLine: number;
  readonly endLine: number;
}

interface ActiveCompositionSession {
  readonly originalSelection: Selection;
  readonly originalText: string;
  readonly startPosition: Position;
  currentRange: Range;
  currentText: string;
}

function normalizeEol(text: string, targetEol: string): string {
  if (targetEol === "\r\n") {
    return text.replace(/\r\n|\r|\n/g, "\r\n");
  }
  return text.replace(/\r\n|\r/g, "\n");
}

function validateSelection(model: ITextModel, selection: Selection): Selection {
  const start = model.validatePosition(selection.getSelectionStart());
  const pos = model.validatePosition(selection.getPosition());
  return Selection.fromPositions(start, pos);
}

function sortValidatedSelections(
  model: ITextModel,
  selections: readonly Selection[],
): Selection[] {
  return selections
    .map((sel) => validateSelection(model, sel))
    .sort((a, b) => Range.compareRangesUsingStarts(a, b));
}

function collectUniqueLines(sortedSelections: readonly Selection[]): number[] {
  const lines: number[] = [];
  for (const sel of sortedSelections) {
    const line = sel.startLineNumber;
    if (lines.length === 0 || lines[lines.length - 1] !== line) {
      lines.push(line);
    }
  }
  return lines;
}

function groupContiguousLines(uniqueLines: readonly number[]): LineRun[] {
  const runs: LineRun[] = [];
  let start = uniqueLines[0];
  let end = uniqueLines[0];
  for (let i = 1; i < uniqueLines.length; i++) {
    const line = uniqueLines[i];
    if (line === end + 1) {
      end = line;
    } else {
      runs.push({ startLine: start, endLine: end });
      start = line;
      end = line;
    }
  }
  runs.push({ startLine: start, endLine: end });
  return runs;
}

function computeSortedEditMetrics(
  edits: readonly { readonly range: Range; readonly text: string }[],
  eol: string,
): PlannedEditMetrics[] {
  const metrics: PlannedEditMetrics[] = [];
  let lineDelta = 0;
  let lastEditEndLine = -1;
  let colDeltaOnLastLine = 0;

  for (const edit of edits) {
    const sLine = edit.range.startLineNumber;
    const sCol = edit.range.startColumn;
    const eLine = edit.range.endLineNumber;
    const eCol = edit.range.endColumn;

    const postStartLine = sLine + lineDelta;
    const postStartCol =
      sLine === lastEditEndLine ? sCol + colDeltaOnLastLine : sCol;

    const parts = edit.text.split(eol);
    const addedNewlines = parts.length - 1;
    let postEndLine: number;
    let postEndCol: number;
    if (addedNewlines === 0) {
      postEndLine = postStartLine;
      postEndCol = postStartCol + edit.text.length;
    } else {
      postEndLine = postStartLine + addedNewlines;
      postEndCol = parts[parts.length - 1].length + 1;
    }

    metrics.push({
      editRange: edit.range,
      insertText: edit.text,
      postStartLine,
      postStartCol,
      postEndLine,
      postEndCol,
    });

    lineDelta = postEndLine - eLine;
    colDeltaOnLastLine = postEndCol - eCol;
    lastEditEndLine = eLine;
  }

  return metrics;
}

function mapOriginalPositionAfterEdits(
  position: Position,
  metrics: readonly PlannedEditMetrics[],
): Position {
  let lineDelta = 0;
  let lastEditEndLine = -1;
  let colDeltaOnLastLine = 0;

  for (const m of metrics) {
    const startLine = m.editRange.startLineNumber;
    const startCol = m.editRange.startColumn;
    const endLine = m.editRange.endLineNumber;
    const endCol = m.editRange.endColumn;
    if (
      endLine < position.lineNumber ||
      (endLine === position.lineNumber && endCol <= position.column)
    ) {
      lineDelta = m.postEndLine - endLine;
      colDeltaOnLastLine = m.postEndCol - endCol;
      lastEditEndLine = endLine;
    } else if (
      startLine < position.lineNumber ||
      (startLine === position.lineNumber && startCol <= position.column)
    ) {
      return new Position(m.postStartLine, m.postStartCol);
    } else {
      break;
    }
  }

  const newLine = position.lineNumber + lineDelta;
  const newCol =
    position.lineNumber === lastEditEndLine
      ? position.column + colDeltaOnLastLine
      : position.column;
  return new Position(newLine, newCol);
}

function isNoOpEditBatch(
  edits: readonly IIdentifiedSingleEditOperation[],
): boolean {
  for (const edit of edits) {
    if (
      !Range.isEmpty(edit.range) ||
      (edit.text !== null && edit.text.length > 0)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Coordinates editor copy, cut, and paste operations including whole-line
 * copy/cut/paste for collapsed cursors, multi-cursor snippet distribution,
 * EOL normalization, and pluggable {@link ClipboardAdapter} backends.
 */
export class ClipboardController {
  #adapter: ClipboardAdapter;
  #defaultAdapter: boolean;
  #lastMetadata: ClipboardPayloadMetadata | null = null;

  /**
   * Creates a new {@link ClipboardController} backed by `adapter` (defaults to
   * {@link MemoryClipboardAdapter}).
   */
  constructor(adapter?: ClipboardAdapter) {
    this.#adapter = adapter ?? new MemoryClipboardAdapter();
    this.#defaultAdapter = adapter === undefined;
  }

  /** Whether the editor can defer clipboard shortcuts to the browser. */
  usesDefaultAdapter(): boolean {
    return this.#defaultAdapter;
  }

  /** Returns the active {@link ClipboardAdapter}. */
  getAdapter(): ClipboardAdapter {
    return this.#adapter;
  }

  /** Replaces the active {@link ClipboardAdapter}. */
  setAdapter(adapter: ClipboardAdapter): void {
    this.#adapter = adapter;
    this.#defaultAdapter = false;
  }

  /**
   * Returns metadata captured by the most recent {@link copy} or {@link cut}
   * call, or `null` if none has occurred yet.
   */
  getLastMetadata(): ClipboardPayloadMetadata | null {
    return this.#lastMetadata;
  }

  /**
   * Copies text for `selections` from `model` to the configured clipboard
   * adapter and caches the resulting {@link ClipboardPayloadMetadata}.
   *
   * When all selections are empty (collapsed cursors), copies each unique
   * cursor's full line including trailing EOL and marks `isWholeLine: true`.
   */
  async copy(
    model: ITextModel,
    selections: readonly Selection[],
  ): Promise<ClipboardPayloadMetadata> {
    const metadata = this.#payload(model, selections);
    if (selections.length > 0) {
      await this.#adapter.writeText(metadata.text);
      this.#lastMetadata = metadata;
    }
    return metadata;
  }

  /** Captures the complete selection for a synchronous browser copy event. */
  capture(
    model: ITextModel,
    selections: readonly Selection[],
  ): ClipboardPayloadMetadata {
    const metadata = this.#payload(model, selections);
    if (selections.length > 0) this.#lastMetadata = metadata;
    return metadata;
  }

  #payload(
    model: ITextModel,
    selections: readonly Selection[],
  ): ClipboardPayloadMetadata {
    if (selections.length === 0) {
      return {
        text: "",
        isWholeLine: false,
        multicursorText: null,
      };
    }

    const sorted = sortValidatedSelections(model, selections);
    const eol = model.getEOL();
    const allEmpty = sorted.every((sel) => sel.isEmpty());

    let metadata: ClipboardPayloadMetadata;
    if (allEmpty) {
      const uniqueLines = collectUniqueLines(sorted);
      const snippets = uniqueLines.map(
        (lineNumber) => model.getLineContent(lineNumber) + eol,
      );
      metadata = {
        text: snippets.join(""),
        isWholeLine: true,
        multicursorText: snippets.length > 1 ? snippets : null,
      };
    } else {
      const snippets = sorted.map((sel) => model.getValueInRange(sel));
      metadata = {
        text: snippets.join(eol),
        isWholeLine: false,
        multicursorText: sorted.length > 1 ? snippets : null,
      };
    }

    return metadata;
  }

  /**
   * Copies `selections` to the clipboard and computes the non-overlapping
   * deletion edits and post-cut selections without mutating `model`.
   *
   * For whole-line cuts on collapsed cursors, deletes each line along with its
   * EOL (deleting the preceding EOL when cutting the last line so no orphaned
   * trailing line break remains).
   */
  async cut(
    model: ITextModel,
    selections: readonly Selection[],
  ): Promise<ClipboardResult> {
    if (selections.length === 0) {
      return {
        text: "",
        isWholeLine: false,
        edits: [],
        selections: [],
      };
    }

    const version = model.getVersionId();
    const metadata = await this.copy(model, selections);
    if (model.isDisposed() || model.getVersionId() !== version) {
      return {
        text: metadata.text,
        isWholeLine: metadata.isWholeLine,
        edits: [],
        selections: [],
      };
    }
    return this.#planCut(model, selections, metadata);
  }

  /** Captures a browser cut event and computes its deletions without adapter I/O. */
  captureCut(
    model: ITextModel,
    selections: readonly Selection[],
  ): ClipboardResult {
    return this.#planCut(model, selections, this.capture(model, selections));
  }

  #planCut(
    model: ITextModel,
    selections: readonly Selection[],
    metadata: ClipboardPayloadMetadata,
  ): ClipboardResult {
    const sorted = sortValidatedSelections(model, selections);
    const eol = model.getEOL();

    if (metadata.isWholeLine) {
      const uniqueLines = collectUniqueLines(sorted);
      const lineCount = model.getLineCount();
      const runs = groupContiguousLines(uniqueLines);

      const deletionRanges: Range[] = [];
      for (const run of runs) {
        let range: Range;
        if (run.startLine === 1 && run.endLine === lineCount) {
          range = new Range(1, 1, lineCount, model.getLineMaxColumn(lineCount));
        } else if (run.endLine < lineCount) {
          range = new Range(run.startLine, 1, run.endLine + 1, 1);
        } else {
          range = new Range(
            run.startLine - 1,
            model.getLineMaxColumn(run.startLine - 1),
            run.endLine,
            model.getLineMaxColumn(run.endLine),
          );
        }
        deletionRanges.push(range);
      }

      const metrics = computeSortedEditMetrics(
        deletionRanges.map((range) => ({ range, text: "" })),
        eol,
      );
      const edits: IIdentifiedSingleEditOperation[] = [];
      const afterSelections: Selection[] = [];
      for (const m of metrics) {
        if (!m.editRange.isEmpty()) {
          edits.push({ range: m.editRange, text: "" });
        }
        afterSelections.push(
          new Selection(
            m.postStartLine,
            m.postStartCol,
            m.postStartLine,
            m.postStartCol,
          ),
        );
      }

      return {
        text: metadata.text,
        isWholeLine: true,
        edits,
        selections: afterSelections,
      };
    }

    // Merge overlapping non-empty selection ranges into disjoint deletions.
    const mergedRanges: Range[] = [];
    for (const sel of sorted) {
      if (sel.isEmpty()) {
        continue;
      }
      const range = new Range(
        sel.startLineNumber,
        sel.startColumn,
        sel.endLineNumber,
        sel.endColumn,
      );
      const prev = mergedRanges[mergedRanges.length - 1];
      if (prev !== undefined && Range.areIntersecting(prev, range)) {
        mergedRanges[mergedRanges.length - 1] = Range.plusRange(prev, range);
      } else {
        mergedRanges.push(range);
      }
    }

    const metrics = computeSortedEditMetrics(
      mergedRanges.map((range) => ({ range, text: "" })),
      eol,
    );
    const edits: IIdentifiedSingleEditOperation[] = mergedRanges.map(
      (range) => ({ range, text: "" }),
    );

    const afterSelections: Selection[] = sorted.map((sel) => {
      const mapped = mapOriginalPositionAfterEdits(
        sel.getStartPosition(),
        metrics,
      );
      return Selection.fromPositions(mapped, mapped);
    });

    return {
      text: metadata.text,
      isWholeLine: false,
      edits,
      selections: afterSelections,
    };
  }

  /**
   * Executes {@link cut} and applies the resulting edits atomically via
   * {@link ITextModel.pushEditOperations}, returning the updated selections.
   *
   * When `readOnly` is `true`, leaves both the model and clipboard untouched
   * and returns cloned original selections. If the document has changed
   * or `canApply` rejects the pending operation, returns no selections.
   */
  async cutAndApply(
    model: ITextModel,
    selections: readonly Selection[],
    readOnly = false,
    canApply?: () => boolean,
  ): Promise<readonly Selection[]> {
    if (readOnly) {
      return selections.map((sel) => sel.clone());
    }
    if (selections.length === 0) {
      return [];
    }

    const version = model.getVersionId();
    const result = await this.cut(model, selections);
    if (
      model.isDisposed() ||
      model.getVersionId() !== version ||
      canApply?.() === false
    )
      return [];
    if (result.edits.length === 0) {
      return result.selections;
    }

    model.pushStackElement();
    model.pushEditOperations(
      selections,
      result.edits,
      () => result.selections,
      "cut",
    );
    model.pushStackElement();
    return result.selections;
  }

  /**
   * Computes paste edits and post-paste selections for inserting `text` at
   * `selections` without mutating `model`.
   *
   * Normalizes line endings to `model.getEOL()`, supports whole-line paste
   * above empty cursors (preserving cursor column), and distributes
   * multi-cursor payloads by cached metadata, line count, or broadcast.
   */
  computePasteEdits(
    model: ITextModel,
    selections: readonly Selection[],
    text: string,
    pasteOnNewLine?: boolean,
  ): ClipboardPasteEdits {
    if (selections.length === 0) {
      return { edits: [], afterSelections: [] };
    }

    const sorted = sortValidatedSelections(model, selections);
    const eol = model.getEOL();
    const normalizedText = normalizeEol(text, eol);

    // Native clipboard providers can translate CRLF to LF and vice versa.
    const metadata =
      this.#lastMetadata &&
      normalizeEol(this.#lastMetadata.text, eol) === normalizedText
        ? this.#lastMetadata
        : null;
    const isWholeLinePaste = pasteOnNewLine ?? metadata?.isWholeLine ?? false;

    const perCursorTexts = this.#resolvePerCursorTexts(
      sorted.length,
      metadata,
      normalizedText,
      eol,
    );

    const plans: IndexedPastePlan[] = sorted.map((sel, index) => {
      const snippet = perCursorTexts[index];
      const isWholeLineCursor = isWholeLinePaste && sel.isEmpty();
      if (isWholeLineCursor) {
        const insertText = snippet.endsWith(eol) ? snippet : snippet + eol;
        return {
          selectionIndex: index,
          originalSelection: sel,
          editRange: new Range(sel.startLineNumber, 1, sel.startLineNumber, 1),
          insertText,
          isWholeLineCursor: true,
        };
      }
      return {
        selectionIndex: index,
        originalSelection: sel,
        editRange: new Range(
          sel.startLineNumber,
          sel.startColumn,
          sel.endLineNumber,
          sel.endColumn,
        ),
        insertText: snippet,
        isWholeLineCursor: false,
      };
    });

    // Sort plans by edit range start so whole-line insertions at column 1 on
    // the same line precede inline edits on that line.
    const sortedPlans = [...plans].sort((a, b) => {
      const cmp = Range.compareRangesUsingStarts(a.editRange, b.editRange);
      return cmp !== 0 ? cmp : a.selectionIndex - b.selectionIndex;
    });

    const metrics = computeSortedEditMetrics(
      sortedPlans.map((plan) => ({
        range: plan.editRange,
        text: plan.insertText,
      })),
      eol,
    );

    const edits: IIdentifiedSingleEditOperation[] = sortedPlans.map((plan) => ({
      range: plan.editRange,
      text: plan.insertText,
    }));

    const afterBySelectionIndex: Selection[] = new Array<Selection>(
      sorted.length,
    );
    for (let i = 0; i < sortedPlans.length; i++) {
      const plan = sortedPlans[i];
      const m = metrics[i];
      if (plan.isWholeLineCursor) {
        const shifted = mapOriginalPositionAfterEdits(
          plan.originalSelection.getStartPosition(),
          metrics,
        );
        afterBySelectionIndex[plan.selectionIndex] = Selection.fromPositions(
          shifted,
          shifted,
        );
      } else {
        afterBySelectionIndex[plan.selectionIndex] = new Selection(
          m.postEndLine,
          m.postEndCol,
          m.postEndLine,
          m.postEndCol,
        );
      }
    }

    return {
      edits,
      afterSelections: afterBySelectionIndex,
    };
  }

  /**
   * Pastes `overrideText` (or reads from the configured
   * {@link ClipboardAdapter}) into `model` at `selections`, applying the edit
   * batch atomically via {@link ITextModel.pushEditOperations}.
   *
   * When `readOnly` is `true`, leaves the model unchanged and returns cloned
   * original selections. If the document has changed or `canApply`
   * rejects the pending operation, returns no selections.
   */
  async paste(
    model: ITextModel,
    selections: readonly Selection[],
    overrideText?: string,
    readOnly = false,
    canApply?: () => boolean,
  ): Promise<readonly Selection[]> {
    if (readOnly) {
      return selections.map((sel) => sel.clone());
    }
    if (selections.length === 0) {
      return [];
    }

    const version = model.getVersionId();
    const text =
      overrideText !== undefined
        ? overrideText
        : await this.#adapter.readText();
    if (
      model.isDisposed() ||
      model.getVersionId() !== version ||
      canApply?.() === false
    )
      return [];
    const { edits, afterSelections } = this.computePasteEdits(
      model,
      selections,
      text,
    );
    if (isNoOpEditBatch(edits)) {
      return afterSelections;
    }

    model.pushStackElement();
    model.pushEditOperations(selections, edits, () => afterSelections, "paste");
    model.pushStackElement();
    return afterSelections;
  }

  #resolvePerCursorTexts(
    cursorCount: number,
    metadata: ClipboardPayloadMetadata | null,
    normalizedText: string,
    eol: string,
  ): string[] {
    if (cursorCount === 1) {
      return [normalizedText];
    }

    if (metadata?.multicursorText?.length === cursorCount) {
      return metadata.multicursorText.map((part) => normalizeEol(part, eol));
    }

    const splitLines = normalizedText.split(eol);
    if (splitLines.length === cursorCount) {
      return splitLines;
    }

    return Array.from({ length: cursorCount }, () => normalizedText);
  }
}

/**
 * Manages IME (Input Method Editor) composition sessions on an
 * {@link ITextModel}.
 *
 * Intermediate composition updates bypass the undo stack via
 * {@link ITextModel.applyEdits}; committing via {@link endComposition} restores
 * the original text and applies the final replacement as a single atomic
 * {@link ITextModel.pushEditOperations} step so Undo reverts the entire
 * composition commit and restores any originally replaced selection.
 */
export class IMEController implements EditorDisposable {
  readonly #model: ITextModel;
  #readOnly: boolean;
  #session: ActiveCompositionSession | null = null;
  #disposed = false;

  readonly #onDidStartComposition = new EventSignal<IMECompositionEvent>();
  readonly #onDidUpdateComposition = new EventSignal<IMECompositionEvent>();
  readonly #onDidEndComposition = new EventSignal<IMECompositionEvent>();

  /** Event fired when a new IME composition session begins. */
  readonly onDidStartComposition: IEvent<IMECompositionEvent> =
    this.#onDidStartComposition.event;

  /** Event fired whenever the active IME composition preview text updates. */
  readonly onDidUpdateComposition: IEvent<IMECompositionEvent> =
    this.#onDidUpdateComposition.event;

  /** Event fired when an IME composition session commits or is cancelled. */
  readonly onDidEndComposition: IEvent<IMECompositionEvent> =
    this.#onDidEndComposition.event;

  /**
   * Creates a new {@link IMEController} bound to `model`.
   */
  constructor(model: ITextModel, readOnly = false) {
    this.#model = model;
    this.#readOnly = readOnly;
  }

  /** Returns a snapshot of the current {@link IMECompositionState}. */
  getState(): IMECompositionState {
    if (this.#session === null) {
      return {
        isComposing: false,
        range: null,
        text: "",
        startPosition: null,
      };
    }
    return {
      isComposing: true,
      range: this.#session.currentRange.clone(),
      text: this.#session.currentText,
      startPosition: this.#session.startPosition.clone(),
    };
  }

  /** Returns `true` when an IME composition session is active. */
  isComposing(): boolean {
    return this.#session !== null;
  }

  /** Returns `true` when the controller is configured as read-only. */
  isReadOnly(): boolean {
    return this.#readOnly;
  }

  /**
   * Updates the read-only flag. Switching to read-only while a composition is
   * active cancels the in-progress composition first.
   */
  setReadOnly(readOnly: boolean): void {
    if (readOnly && this.#session !== null) {
      this.cancelComposition();
    }
    this.#readOnly = readOnly;
  }

  /**
   * Begins a new IME composition session at `selection`.
   *
   * If `selection` is non-empty, the replaced text is remembered (so
   * {@link cancelComposition} can restore it) and removed via
   * {@link ITextModel.applyEdits} without pushing to the undo stack. If a
   * composition is already active, it is committed first before starting the
   * new session.
   */
  startComposition(selection: Selection): IMECompositionState {
    if (this.#disposed || this.#readOnly) {
      return this.getState();
    }

    if (this.#session !== null) {
      this.endComposition();
    }

    const validSel = validateSelection(this.#model, selection);
    const startPos = validSel.getStartPosition();
    let originalText = "";
    if (!validSel.isEmpty()) {
      originalText = this.#model.getValueInRange(validSel);
      this.#model.applyEdits([{ range: validSel, text: "" }]);
    }

    const emptyRange = Range.fromPositions(startPos, startPos);
    this.#session = {
      originalSelection: validSel,
      originalText,
      startPosition: startPos,
      currentRange: emptyRange,
      currentText: "",
    };

    const state = this.getState();
    this.#onDidStartComposition.fire({ state });
    return state;
  }

  /**
   * Replaces the active composition preview range with `text` via
   * {@link ITextModel.applyEdits} without recording an undo entry.
   */
  updateComposition(text: string): IMECompositionState {
    if (this.#disposed || this.#readOnly || this.#session === null) {
      return this.getState();
    }

    const normalizedText = normalizeEol(text, this.#model.getEOL());
    const inverse: IValidEditOperation[] = this.#model.applyEdits([
      { range: this.#session.currentRange, text: normalizedText },
    ]);

    this.#session.currentRange = inverse[0].range;
    this.#session.currentText = normalizedText;

    const state = this.getState();
    this.#onDidUpdateComposition.fire({ state });
    return state;
  }

  /**
   * Finalizes the active composition session by restoring the original
   * pre-composition text via {@link ITextModel.applyEdits} and applying the
   * final replacement as a single atomic {@link ITextModel.pushEditOperations}
   * edit so Undo reverts the entire commit and restores the original selection.
   */
  endComposition(finalText?: string): IMECompositionCommitResult {
    if (this.#disposed || this.#session === null) {
      return {
        committedText: "",
        selection: new Selection(1, 1, 1, 1),
      };
    }

    const session = this.#session;
    this.#session = null;

    const rawFinal = finalText !== undefined ? finalText : session.currentText;
    const committedText = normalizeEol(rawFinal, this.#model.getEOL());

    // Revert the preview text back to original pre-composition text without
    // polluting the undo stack.
    if (!session.currentRange.isEmpty() || session.originalText.length > 0) {
      this.#model.applyEdits([
        { range: session.currentRange, text: session.originalText },
      ]);
    }

    let finalSelection = Selection.fromPositions(
      session.startPosition,
      session.startPosition,
    );

    if (!session.originalSelection.isEmpty() || committedText.length > 0) {
      this.#model.pushStackElement();
      this.#model.pushEditOperations(
        [session.originalSelection],
        [{ range: session.originalSelection, text: committedText }],
        (inverseEdits) => {
          const endPos = inverseEdits[0].range.getEndPosition();
          finalSelection = Selection.fromPositions(endPos, endPos);
          return [finalSelection];
        },
        "ime-composition",
      );
      this.#model.pushStackElement();
    }

    this.#onDidEndComposition.fire({ state: this.getState() });
    return {
      committedText,
      selection: finalSelection,
    };
  }

  /**
   * Cancels the active composition session, reverting the preview range back
   * to the original pre-composition text via {@link ITextModel.applyEdits}
   * with zero undo stack entries, and returns the restored selection.
   */
  cancelComposition(): Selection {
    if (this.#disposed || this.#session === null) {
      return new Selection(1, 1, 1, 1);
    }

    const session = this.#session;
    this.#session = null;

    if (!session.currentRange.isEmpty() || session.originalText.length > 0) {
      this.#model.applyEdits([
        { range: session.currentRange, text: session.originalText },
      ]);
    }

    this.#onDidEndComposition.fire({ state: this.getState() });
    return session.originalSelection.clone();
  }

  /**
   * Cancels any active composition (if the model is still alive) and disposes
   * all internal event listeners.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    if (this.#session !== null) {
      if (!this.#model.isDisposed()) {
        this.cancelComposition();
      } else {
        this.#session = null;
      }
    }
    this.#disposed = true;
    this.#onDidStartComposition.dispose();
    this.#onDidUpdateComposition.dispose();
    this.#onDidEndComposition.dispose();
  }
}
