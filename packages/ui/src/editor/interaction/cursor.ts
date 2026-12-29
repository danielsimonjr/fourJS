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

import {
  Position,
  Range,
  Selection,
  SelectionDirection,
  type IPosition,
  type IRange,
  type ISelection,
} from "../model/primitives.js";
import {
  normalizePositiveInt,
  type ITextModel,
} from "../model/text-model-types.js";
import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IModelContentChangedEvent,
  type IValidEditOperation,
} from "../model/uri-events.js";

import {
  buildDeleteLeftPlan,
  buildDeleteLinesEdit,
  buildDeleteRightPlan,
  buildDeleteWordLeftPlan,
  buildDeleteWordRightPlan,
  buildDuplicateLinesEdit,
  buildEnterEdit,
  buildIndentLinesEdit,
  buildInsertLineAboveEdit,
  buildInsertLineBelowEdit,
  buildJoinLinesEdit,
  buildMoveLinesEdit,
  buildOutdentLinesEdit,
  buildSortLinesEdit,
  buildTabEdit,
  buildToggleBlockCommentEdit,
  buildToggleLineCommentEdit,
  buildTransformCaseEdit,
  buildTransposeEdit,
  buildTrimTrailingWhitespaceEdit,
  buildTypeEdit,
  type CursorEditPlan,
} from "./cursor-edits.js";
import {
  CursorChangeReason,
  DEFAULT_WORD_SEPARATORS,
  computeAddCursorVertical,
  computeAddCursorsToLineEnds,
  computeColumnSelect,
  computeExpandLineSelection,
  computeMoveLeft,
  computeMoveLineEnd,
  computeMoveLineStart,
  computeMoveRight,
  computeMoveToPosition,
  computeMoveVertical,
  computeMoveWord,
  getWordRangeAtPosition,
  normalizeCursorEntries,
  selectionsPositionsEqual,
  type CursorControllerOptions,
  type CursorEntry,
  type ICursorPositionChangedEvent,
  type ICursorSelectionChangedEvent,
  type MergedDeletePlan,
} from "./cursor-helpers.js";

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
    this.#commitExplicit(
      [
        {
          selection: Selection.fromPositions(valid, valid),
          leftoverVisibleColumn: 0,
        },
      ],
      source,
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
    this.#commitExplicit(
      [{ selection: lifted, leftoverVisibleColumn: 0 }],
      source,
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
    this.#commitExplicit([this.#cursors[0]], source);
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
    this.#commitExplicit(
      computeMoveLeft(this.#model, this.#cursors, inSelectionMode),
      "cursorMove",
    );
  }

  /**
   * Moves all cursors one grapheme cluster to the right (wrapping to column 1
   * of the next line at end of line), optionally extending selections.
   */
  moveRight(inSelectionMode = false): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeMoveRight(this.#model, this.#cursors, inSelectionMode),
      "cursorMove",
    );
  }

  /**
   * Moves all cursors up by `lines` (default `1`), preserving each cursor's
   * desired column across shorter lines.
   */
  moveUp(inSelectionMode = false, lines = 1): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeMoveVertical(
        this.#model,
        this.#cursors,
        "up",
        inSelectionMode,
        lines,
      ),
      "cursorMove",
    );
  }

  /**
   * Moves all cursors down by `lines` (default `1`), preserving each cursor's
   * desired column across shorter lines.
   */
  moveDown(inSelectionMode = false, lines = 1): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeMoveVertical(
        this.#model,
        this.#cursors,
        "down",
        inSelectionMode,
        lines,
      ),
      "cursorMove",
    );
  }

  /**
   * Moves all cursors left to the previous word boundary, optionally extending
   * selections.
   */
  moveWordLeft(inSelectionMode = false): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeMoveWord(
        this.#model,
        this.#cursors,
        "left",
        inSelectionMode,
        this.#wordSeparatorSet,
      ),
      "cursorMove",
    );
  }

  /**
   * Moves all cursors right to the next word boundary, optionally extending
   * selections.
   */
  moveWordRight(inSelectionMode = false): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeMoveWord(
        this.#model,
        this.#cursors,
        "right",
        inSelectionMode,
        this.#wordSeparatorSet,
      ),
      "cursorMove",
    );
  }

  /**
   * Performs smart Home navigation on all cursors, toggling between the line's
   * first non-whitespace column and column 1.
   */
  moveLineStart(inSelectionMode = false): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeMoveLineStart(this.#model, this.#cursors, inSelectionMode),
      "cursorMove",
    );
  }

  /**
   * Moves all cursors to the end of their respective lines, optionally
   * extending selections.
   */
  moveLineEnd(inSelectionMode = false): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeMoveLineEnd(this.#model, this.#cursors, inSelectionMode),
      "cursorMove",
    );
  }

  /**
   * Moves all cursors to the start of the document `(1, 1)`, optionally
   * extending selections.
   */
  moveTop(inSelectionMode = false): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeMoveToPosition(this.#cursors, new Position(1, 1), inSelectionMode),
      "cursorMove",
    );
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
    this.#commitExplicit(
      computeMoveToPosition(this.#cursors, target, inSelectionMode),
      "cursorMove",
    );
  }

  /**
   * Selects the entire document from `(1, 1)` to the end of the last line.
   */
  selectAll(): void {
    if (this.#disposed) return;
    const full = this.#model.getFullModelRange();
    this.#commitExplicit(
      [
        {
          selection: Selection.fromRange(full, SelectionDirection.LTR),
          leftoverVisibleColumn: 0,
        },
      ],
      "selectAll",
    );
  }

  /**
   * Expands each selection to encompass its full line(s), including the
   * trailing line break when another line follows.
   */
  expandLineSelection(): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeExpandLineSelection(this.#model, this.#cursors),
      "expandLineSelection",
    );
  }

  /**
   * Selects the word under each cursor according to the configured word
   * separators.
   */
  selectWordAtCursor(): void {
    if (this.#disposed) return;
    const next: CursorEntry[] = this.#cursors.map((entry) => {
      const wordRange = getWordRangeAtPosition(
        this.#model,
        entry.selection.getPosition(),
        this.#wordSeparatorSet,
      );
      return wordRange === null
        ? entry
        : {
            selection: Selection.fromRange(wordRange, SelectionDirection.LTR),
            leftoverVisibleColumn: 0,
          };
    });
    this.#commitExplicit(next, "selectWordAtCursor");
  }

  /**
   * Adds a new cursor one line above each existing cursor that is not already
   * on line 1, preserving desired columns across shorter lines.
   */
  addCursorAbove(): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeAddCursorVertical(this.#model, this.#cursors, "above"),
      "addCursorAbove",
    );
  }

  /**
   * Adds a new cursor one line below each existing cursor that is not already
   * on the last line, preserving desired columns across shorter lines.
   */
  addCursorBelow(): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeAddCursorVertical(this.#model, this.#cursors, "below"),
      "addCursorBelow",
    );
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
      const wordRange = getWordRangeAtPosition(
        this.#model,
        primary.getPosition(),
        this.#wordSeparatorSet,
      );
      if (wordRange === null) return false;
      this.#commitExplicit(
        [
          {
            selection: Selection.fromRange(wordRange, SelectionDirection.LTR),
            leftoverVisibleColumn: 0,
          },
          ...this.#cursors.slice(1),
        ],
        "addSelectionToNextFindMatch",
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
    if (matches.length === 0) return false;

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
      if (alreadyCovered) continue;

      const addedSel = Selection.fromRange(
        candidate.range,
        primary.getDirection(),
      );
      this.#commitExplicit(
        [...this.#cursors, { selection: addedSel, leftoverVisibleColumn: 0 }],
        "addSelectionToNextFindMatch",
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
      const wordRange = getWordRangeAtPosition(
        this.#model,
        primary.getPosition(),
        this.#wordSeparatorSet,
      );
      if (wordRange === null) return 0;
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
    if (matches.length === 0) return 0;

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

    this.#commitExplicit(
      primaryEntry !== null ? [primaryEntry, ...entries] : entries,
      "selectAllOccurrences",
    );
    return this.#cursors.length;
  }

  /**
   * Places a collapsed cursor at the end of every line spanned by the current
   * selection(s).
   */
  addCursorsToLineEnds(): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeAddCursorsToLineEnds(this.#model, this.#cursors),
      "addCursorsToLineEnds",
    );
  }

  /**
   * Creates a rectangular column/box selection spanning lines from
   * `fromPosition` to `toPosition`, clamping columns per line and preserving
   * both horizontal (LTR/RTL) direction and active `toPosition` cursor identity.
   */
  columnSelect(fromPosition: IPosition, toPosition: IPosition): void {
    if (this.#disposed) return;
    this.#commitExplicit(
      computeColumnSelect(this.#model, fromPosition, toPosition),
      "columnSelect",
    );
  }

  /**
   * Inserts `text` at every cursor, replacing any active selections.
   * Respects {@link CursorControllerOptions.readOnly}.
   */
  type(text: string, source = "keyboard"): void {
    if (this.#disposed || this.#readOnly) return;
    const reason =
      source === "paste" ? CursorChangeReason.Paste : CursorChangeReason.NotSet;
    this.#applyEditPlan(buildTypeEdit(this.#cursors, text), source, reason);
  }

  /**
   * Inserts a line break at every cursor, optionally followed by `indentText`
   * (or the current line's leading whitespace up to the cursor when omitted).
   */
  enter(indentText?: string): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildEnterEdit(this.#model, this.#cursors, indentText),
      "enter",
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
    this.#applyEditPlan(
      buildTabEdit(
        this.#model,
        this.#cursors,
        this.#getInsertSpaces(),
        this.#getTabSize(),
      ),
      "tab",
    );
  }

  /**
   * Performs grapheme-safe Backspace at every cursor, deleting active
   * selections or merging with the previous line when at column 1.
   */
  deleteLeft(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyDeletePlan(
      buildDeleteLeftPlan(this.#model, this.#cursors),
      "deleteLeft",
    );
  }

  /**
   * Performs grapheme-safe forward Delete at every cursor, deleting active
   * selections or joining the next line when at the end of a line.
   */
  deleteRight(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyDeletePlan(
      buildDeleteRightPlan(this.#model, this.#cursors),
      "deleteRight",
    );
  }

  /**
   * Deletes from each collapsed cursor left to the previous word boundary, or
   * deletes non-empty selections.
   */
  deleteWordLeft(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyDeletePlan(
      buildDeleteWordLeftPlan(
        this.#model,
        this.#cursors,
        this.#wordSeparatorSet,
      ),
      "deleteWordLeft",
    );
  }

  /**
   * Deletes from each collapsed cursor right to the next word boundary, or
   * deletes non-empty selections.
   */
  deleteWordRight(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyDeletePlan(
      buildDeleteWordRightPlan(
        this.#model,
        this.#cursors,
        this.#wordSeparatorSet,
      ),
      "deleteWordRight",
    );
  }

  /**
   * Deletes all lines spanned by the current cursor(s).
   */
  deleteLines(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildDeleteLinesEdit(this.#model, this.#cursors),
      "deleteLines",
    );
  }

  /**
   * Duplicates all lines covered by the current cursor(s) either `"up"`
   * (keeping cursors on the original upper copy) or `"down"` (moving cursors
   * to the duplicated lower copy).
   */
  duplicateLines(direction: "up" | "down"): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildDuplicateLinesEdit(this.#model, this.#cursors, direction),
      direction === "up" ? "duplicateLinesUp" : "duplicateLinesDown",
    );
  }

  /**
   * Moves all lines covered by the current cursor(s) one line `"up"` or
   * `"down"`, preserving relative selections.
   */
  moveLines(direction: "up" | "down"): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildMoveLinesEdit(this.#model, this.#cursors, direction),
      direction === "up" ? "moveLinesUp" : "moveLinesDown",
    );
  }

  /**
   * Inserts a new indented line immediately above each unique line containing
   * a cursor and places cursors on the newly inserted lines.
   */
  insertLineAbove(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildInsertLineAboveEdit(this.#model, this.#cursors),
      "insertLineAbove",
    );
  }

  /**
   * Inserts a new indented line immediately below each unique line containing
   * a cursor and places cursors on the newly inserted lines.
   */
  insertLineBelow(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildInsertLineBelowEdit(this.#model, this.#cursors),
      "insertLineBelow",
    );
  }

  /**
   * Indents every line spanned by the current selection(s) by one indentation
   * level according to `insertSpaces` and `tabSize`.
   */
  indentLines(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildIndentLinesEdit(
        this.#cursors,
        this.#getInsertSpaces(),
        this.#getTabSize(),
      ),
      "indentLines",
    );
  }

  /**
   * Outdents every line spanned by the current selection(s) by up to one tab
   * stop (one leading tab character or up to `tabSize` leading spaces).
   */
  outdentLines(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildOutdentLinesEdit(this.#model, this.#cursors, this.#getTabSize()),
      "outdentLines",
    );
  }

  /**
   * Toggles single-line comments using `lineCommentToken` across all lines
   * spanned by the current selection(s).
   */
  toggleLineComment(lineCommentToken: string): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildToggleLineCommentEdit(this.#model, this.#cursors, lineCommentToken),
      "toggleLineComment",
    );
  }

  /**
   * Toggles block comments delimited by `openToken` and `closeToken` around
   * each cursor selection.
   */
  toggleBlockComment(openToken: string, closeToken: string): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildToggleBlockCommentEdit(
        this.#model,
        this.#cursors,
        openToken,
        closeToken,
      ),
      "toggleBlockComment",
    );
  }

  /**
   * Joins selected lines (or the current line with the following line when a
   * selection does not span multiple lines), collapsing leading indentation on
   * joined lines to a single space.
   */
  joinLines(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildJoinLinesEdit(this.#model, this.#cursors),
      "joinLines",
    );
  }

  /**
   * Deterministically sorts the selected multi-line range(s) lexicographically
   * in ascending order (or descending when `descending` is `true`). When no
   * selection spans multiple lines, sorts the entire document.
   */
  sortLines(descending = false): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildSortLinesEdit(this.#model, this.#cursors, descending),
      descending ? "sortLinesDescending" : "sortLinesAscending",
    );
  }

  /**
   * Trims trailing spaces and tabs from every line in the document.
   */
  trimTrailingWhitespace(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildTrimTrailingWhitespaceEdit(this.#model, this.#cursors),
      "trimTrailingWhitespace",
    );
  }

  /**
   * Transposes (swaps) the two grapheme clusters surrounding each collapsed
   * cursor, or the last two grapheme clusters on the line when at end of line.
   */
  transpose(): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildTransposeEdit(this.#model, this.#cursors),
      "transpose",
    );
  }

  /**
   * Transforms the case of each active selection (or the word at each collapsed
   * cursor) to `"upper"`, `"lower"`, or `"title"` case.
   */
  transformCase(mode: "upper" | "lower" | "title"): void {
    if (this.#disposed || this.#readOnly) return;
    this.#applyEditPlan(
      buildTransformCaseEdit(
        this.#model,
        this.#cursors,
        mode,
        this.#wordSeparatorSet,
      ),
      `transformCase:${mode}`,
    );
  }

  /**
   * Delegates undo to the underlying model and restores the recorded pre-edit
   * cursor selections with {@link CursorChangeReason.Undo}.
   *
   * Returns `true` if an undo step was performed, `false` otherwise.
   */
  undo(): boolean {
    return this.#runUndoRedo("undo", CursorChangeReason.Undo);
  }

  /**
   * Delegates redo to the underlying model and restores the recorded post-edit
   * cursor selections with {@link CursorChangeReason.Redo}.
   *
   * Returns `true` if a redo step was performed, `false` otherwise.
   */
  redo(): boolean {
    return this.#runUndoRedo("redo", CursorChangeReason.Redo);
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

  #commitEntries(
    rawEntries: readonly CursorEntry[],
    source: string,
    reason: CursorChangeReason,
    forceEmit = false,
  ): void {
    const prevSelections = this.#cursors.map((c) => c.selection);
    const normalized = normalizeCursorEntries(this.#model, rawEntries);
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

  #commitExplicit(entries: readonly CursorEntry[], source: string): void {
    this.#commitEntries(entries, source, CursorChangeReason.Explicit);
  }

  #runUndoRedo(action: "undo" | "redo", reason: CursorChangeReason): boolean {
    const canRun =
      action === "undo" ? this.#model.canUndo() : this.#model.canRedo();
    if (this.#disposed || this.#readOnly || !canRun) {
      return false;
    }

    this.#isHandlingModelEdit = true;
    let restored: readonly Selection[] | null = null;
    try {
      restored = action === "undo" ? this.#model.undo() : this.#model.redo();
    } finally {
      this.#isHandlingModelEdit = false;
    }

    if (restored !== null && restored.length > 0) {
      const entries: CursorEntry[] = restored.map((sel) => ({
        selection: sel,
        leftoverVisibleColumn: 0,
      }));
      this.#commitEntries(entries, action, reason);
    } else {
      this.#recoverCursors(action, reason);
    }
    return true;
  }

  #applyEditPlan(
    plan: CursorEditPlan | null,
    source: string,
    reason: CursorChangeReason = CursorChangeReason.NotSet,
  ): void {
    if (plan === null) return;
    this.#executeEdits(plan.operations, plan.computeSelections, source, reason);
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
          return normalizeCursorEntries(
            this.#model,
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

  #applyDeletePlan(plan: MergedDeletePlan | null, source: string): void {
    if (plan === null) return;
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
}
