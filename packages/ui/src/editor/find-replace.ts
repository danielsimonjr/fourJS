/**
 * Find and Replace controller (`FindController`), state snapshots
 * (`FindStateSnapshot` / `FindState`), regex replacement expansion, and
 * preserve-case replacement utilities for the `@fourjs/ui` code editor
 * subsystem.
 *
 * Original clean TypeScript implementation for fourJS. Search state lifecycle,
 * capture-group replacement syntax, preserve-case heuristics, and match
 * highlight decoration projection are inspired by the MIT-licensed VS Code /
 * Monaco Editor find controller architecture.
 */

import { DEFAULT_WORD_SEPARATORS } from "./cursor.js";
import {
  type IEditorDecorationsCollection,
  type IModelDecorationOptions,
  type IModelDeltaDecoration,
} from "./decorations.js";
import { type ITextModel } from "./text-model.js";
import {
  EventSignal,
  OverviewRulerLane,
  Position,
  Range,
  Selection,
  SelectionDirection,
  TrackedRangeStickiness,
  type EditorDisposable,
  type FindMatch,
  type IEvent,
  type IModelContentChange,
  type IModelContentChangedEvent,
  type IPosition,
  type IRange,
} from "./types.js";

/**
 * Default maximum number of matches collected per find operation.
 */
export const DEFAULT_FIND_MATCH_LIMIT = 19999;

/**
 * CSS/skin class name applied to highlighted find-match decorations.
 */
export const FIND_MATCH_CLASS_NAME = "four-editor-find-match";

/**
 * CSS/skin class name applied to the currently active find-match decoration.
 */
export const FIND_CURRENT_MATCH_CLASS_NAME = "four-editor-find-match-current";

/**
 * Immutable snapshot of the active find-and-replace query, flags, visibility
 * state, match results, and regex validation status.
 */
export interface FindStateSnapshot {
  /** Active search query string. */
  readonly searchString: string;
  /** Active replacement text or regex replacement template. */
  readonly replaceString: string;
  /** Whether {@link searchString} is interpreted as a regular expression. */
  readonly isRegex: boolean;
  /** Whether matching is case-sensitive. */
  readonly matchCase: boolean;
  /** Whether matches must start and end on whole-word boundaries. */
  readonly wholeWord: boolean;
  /** Whether replacements preserve the casing pattern of matched text. */
  readonly preserveCase: boolean;
  /** Validated document ranges restricting the search scope, or `null` for the full model. */
  readonly searchScope: readonly Range[] | null;
  /** Whether next/previous match navigation wraps around the ends of the match list. */
  readonly loop: boolean;
  /** Maximum number of matches collected per search. */
  readonly matchLimit: number;
  /** Whether the find session/widget is currently revealed. */
  readonly isRevealed: boolean;
  /** Whether the replace controls are currently revealed. */
  readonly isReplaceRevealed: boolean;
  /** Ordered list of active matches found in the model (up to {@link matchLimit}). */
  readonly matches: readonly FindMatch[];
  /** Zero-based index of the active match in {@link matches}, or `-1` when none is active. */
  readonly currentMatchIndex: number;
  /** Total number of matches currently in {@link matches}. */
  readonly totalMatches: number;
  /** Regular expression compilation error message when {@link isRegex} is enabled and invalid, or `null`. */
  readonly regexError: string | null;
}

/**
 * Alias for {@link FindStateSnapshot} representing the current find/replace state.
 */
export type FindState = FindStateSnapshot;

/**
 * Partial update payload accepted by {@link FindController.updateState}.
 */
export interface FindStateUpdate {
  /** Updated search query string. */
  readonly searchString?: string;
  /** Updated replacement text or regex replacement template. */
  readonly replaceString?: string;
  /** Enables or disables regular expression search mode. */
  readonly isRegex?: boolean;
  /** Enables or disables case-sensitive matching. */
  readonly matchCase?: boolean;
  /** Enables or disables whole-word boundary matching. */
  readonly wholeWord?: boolean;
  /** Enables or disables preserve-case replacement. */
  readonly preserveCase?: boolean;
  /** Restricts search to one or more document ranges, or `null` to search the entire document. */
  readonly searchScope?: readonly IRange[] | null;
  /** Enables or disables wrap-around navigation. */
  readonly loop?: boolean;
  /** Maximum number of matches collected per search. */
  readonly matchLimit?: number;
  /** Sets whether the find widget/session is revealed. */
  readonly isRevealed?: boolean;
  /** Sets whether the replace controls are revealed. */
  readonly isReplaceRevealed?: boolean;
}

/**
 * Configuration options for constructing a {@link FindController}.
 */
export interface FindControllerOptions {
  /**
   * Characters treated as word separators when whole-word matching is enabled.
   * Defaults to {@link DEFAULT_WORD_SEPARATORS}.
   */
  readonly wordSeparators?: string;
  /**
   * Maximum number of matches collected per search.
   * Defaults to {@link DEFAULT_FIND_MATCH_LIMIT}.
   */
  readonly matchLimit?: number;
  /**
   * Whether {@link FindController.findNext} and
   * {@link FindController.findPrevious} wrap around. Defaults to `true`.
   */
  readonly loop?: boolean;
  /**
   * When `true`, {@link FindController.replace} and
   * {@link FindController.replaceAll} perform no edits. Defaults to `false`.
   */
  readonly readOnly?: boolean;
  /**
   * Decoration owner identifier passed to
   * {@link ITextModel.createDecorationsCollection}. Defaults to `0`.
   */
  readonly ownerId?: number;
}

const FIND_MATCH_DECORATION_OPTIONS: IModelDecorationOptions = {
  className: FIND_MATCH_CLASS_NAME,
  stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
  overviewRuler: {
    color: "#d18616cc",
    darkColor: "#d18616cc",
    position: OverviewRulerLane.Center,
  },
  minimap: {
    color: "#d18616cc",
    darkColor: "#d18616cc",
    position: 1,
  },
  description: "find-match",
};

const FIND_CURRENT_MATCH_DECORATION_OPTIONS: IModelDecorationOptions = {
  className: FIND_CURRENT_MATCH_CLASS_NAME,
  stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
  zIndex: 1,
  overviewRuler: {
    color: "#ea5c00ff",
    darkColor: "#ea5c00ff",
    position: OverviewRulerLane.Center,
  },
  minimap: {
    color: "#ea5c00ff",
    darkColor: "#ea5c00ff",
    position: 1,
  },
  description: "find-match-current",
};

const CHAR_ZERO = 48;
const CHAR_NINE = 57;

function isAsciiDigit(code: number): boolean {
  return code >= CHAR_ZERO && code <= CHAR_NINE;
}

function normalizeMatchLimit(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.floor(value));
}

function validateRegexError(
  pattern: string,
  matchCase: boolean,
): string | null {
  try {
    const flags = matchCase ? "gm" : "gim";
    new RegExp(pattern, flags);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

function rangesEqual(
  a: readonly Range[] | null,
  b: readonly Range[] | null,
): boolean {
  if (a === b) return true;
  if (a === null || b === null || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!a[i].equalsRange(b[i])) {
      return false;
    }
  }
  return true;
}

function deduplicateMatches(matches: readonly FindMatch[]): FindMatch[] {
  if (matches.length <= 1) {
    return [...matches];
  }
  const sorted = [...matches].sort((a, b) =>
    Range.compareRangesUsingStarts(a.range, b.range),
  );
  const result: FindMatch[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i];
    const prev = result[result.length - 1];
    if (
      Position.compare(
        curr.range.getStartPosition(),
        prev.range.getEndPosition(),
      ) < 0 ||
      curr.range.equalsRange(prev.range)
    ) {
      continue;
    }
    result.push(curr);
  }
  return result;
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
): Position {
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

function adjustScopeRangeForEdit(
  scope: Range,
  editRange: Range,
  newEnd: IPosition,
): Range {
  const editStart = editRange.getStartPosition();
  const editEnd = editRange.getEndPosition();
  const scopeStart = scope.getStartPosition();
  const scopeEnd = scope.getEndPosition();

  if (Position.compare(scopeEnd, editStart) <= 0) {
    return scope;
  }

  if (Position.compare(editEnd, scopeStart) <= 0) {
    return Range.fromPositions(
      shiftPositionAfterEdit(scopeStart, editEnd, newEnd),
      shiftPositionAfterEdit(scopeEnd, editEnd, newEnd),
    );
  }

  const nextStart =
    Position.compare(scopeStart, editStart) <= 0
      ? scopeStart
      : Position.lift(newEnd);
  const nextEnd =
    Position.compare(editEnd, scopeEnd) <= 0
      ? shiftPositionAfterEdit(scopeEnd, editEnd, newEnd)
      : editStart;

  return Range.fromPositions(nextStart, nextEnd);
}

/**
 * Adapts `replacement` to preserve the casing pattern of `original`:
 * - All-uppercase `original` yields `replacement.toUpperCase()`.
 * - All-lowercase `original` yields `replacement.toLowerCase()`.
 * - Title-case `original` (uppercase first character, lowercase remainder)
 *   capitalizes the first character of `replacement` and lowercases the rest.
 * - Mixed-case, empty, or uncased strings return `replacement` unchanged.
 */
export function preserveCaseReplace(
  original: string,
  replacement: string,
): string {
  if (original.length === 0 || replacement.length === 0) {
    return replacement;
  }

  const origUpper = original.toUpperCase();
  const origLower = original.toLowerCase();
  if (origUpper === origLower) {
    return replacement;
  }

  if (original === origUpper) {
    return replacement.toUpperCase();
  }

  if (original === origLower) {
    return replacement.toLowerCase();
  }

  const firstChar = original.charAt(0);
  const rest = original.slice(1);
  if (
    firstChar === firstChar.toUpperCase() &&
    firstChar !== firstChar.toLowerCase() &&
    rest === rest.toLowerCase()
  ) {
    return (
      replacement.charAt(0).toUpperCase() + replacement.slice(1).toLowerCase()
    );
  }

  return replacement;
}

/**
 * Expands regex replacement escape sequences and capture-group references in
 * `template` against `match` using `eol` for `\n` expansions.
 *
 * Supported tokens:
 * - `$$` → literal `$`
 * - `$&` or `$0` → full matched text
 * - `$1`..`$99` → numbered capture group (empty string if undefined)
 * - `\n` → `eol`
 * - `\t` → tab (`"\t"`)
 * - `\r` → carriage return (`"\r"`)
 * - `\\` → literal backslash (`"\\"`)
 */
export function expandRegexReplacement(
  template: string,
  match: FindMatch,
  eol: string,
): string {
  const groups = match.matches;
  const getGroup = (index: number): string =>
    groups !== null && index < groups.length ? groups[index] : "";

  let output = "";
  let i = 0;

  while (i < template.length) {
    const ch = template.charAt(i);

    if (ch === "\\" && i + 1 < template.length) {
      const next = template.charAt(i + 1);
      if (next === "n") {
        output += eol;
        i += 2;
        continue;
      }
      if (next === "t") {
        output += "\t";
        i += 2;
        continue;
      }
      if (next === "r") {
        output += "\r";
        i += 2;
        continue;
      }
      if (next === "\\") {
        output += "\\";
        i += 2;
        continue;
      }
      output += "\\";
      i += 1;
      continue;
    }

    if (ch === "$" && i + 1 < template.length) {
      const next = template.charAt(i + 1);
      if (next === "$") {
        output += "$";
        i += 2;
        continue;
      }
      if (next === "&" || next === "0") {
        output += getGroup(0);
        i += 2;
        continue;
      }
      const nextCode = template.charCodeAt(i + 1);
      if (isAsciiDigit(nextCode)) {
        let groupIndex = nextCode - CHAR_ZERO;
        let step = 2;
        if (i + 2 < template.length) {
          const secondCode = template.charCodeAt(i + 2);
          if (isAsciiDigit(secondCode)) {
            groupIndex = groupIndex * 10 + (secondCode - CHAR_ZERO);
            step = 3;
          }
        }
        output += getGroup(groupIndex);
        i += step;
        continue;
      }
    }

    output += ch;
    i += 1;
  }

  return output;
}

/**
 * Stateful Find & Replace controller managing live search matches, navigation,
 * regex capture expansion, preserve-case replacement, atomic single-undo
 * Replace All, and match highlight decorations on an {@link ITextModel}.
 */
export class FindController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #decorations: IEditorDecorationsCollection;
  readonly #modelChangeSub: EditorDisposable;
  readonly #onDidChangeFindState = new EventSignal<FindStateSnapshot>();

  #wordSeparators: string;
  #readOnly: boolean;

  #searchString = "";
  #replaceString = "";
  #isRegex = false;
  #matchCase = false;
  #wholeWord = false;
  #preserveCase = false;
  #searchScope: Range[] | null = null;
  #loop: boolean;
  #matchLimit: number;
  #isRevealed = false;
  #isReplaceRevealed = false;
  #decorationsActive = false;

  #matches: FindMatch[] = [];
  #currentMatchIndex = -1;
  #regexError: string | null = null;

  #isInternalEdit = false;
  #disposed = false;

  /**
   * Event fired whenever the find/replace state, active match, or match list
   * changes.
   */
  readonly onDidChangeFindState: IEvent<FindStateSnapshot> =
    this.#onDidChangeFindState.event;

  /**
   * Creates a new {@link FindController} bound to `model`.
   */
  constructor(model: ITextModel, options: FindControllerOptions = {}) {
    this.#model = model;
    this.#wordSeparators = options.wordSeparators ?? DEFAULT_WORD_SEPARATORS;
    this.#matchLimit = normalizeMatchLimit(
      options.matchLimit,
      DEFAULT_FIND_MATCH_LIMIT,
    );
    this.#loop = options.loop ?? true;
    this.#readOnly = options.readOnly ?? false;

    const ownerId = options.ownerId ?? 0;
    this.#decorations = this.#model.createDecorationsCollection([], ownerId);
    this.#modelChangeSub = this.#model.onDidChangeContent((event) => {
      this.#handleModelContentChanged(event);
    });
  }

  /**
   * Returns an immutable {@link FindStateSnapshot} describing the current
   * query, options, matches, active match index, and regex validation status.
   */
  getState(): FindStateSnapshot {
    return {
      searchString: this.#searchString,
      replaceString: this.#replaceString,
      isRegex: this.#isRegex,
      matchCase: this.#matchCase,
      wholeWord: this.#wholeWord,
      preserveCase: this.#preserveCase,
      searchScope: this.#searchScope === null ? null : [...this.#searchScope],
      loop: this.#loop,
      matchLimit: this.#matchLimit,
      isRevealed: this.#isRevealed,
      isReplaceRevealed: this.#isReplaceRevealed,
      matches: [...this.#matches],
      currentMatchIndex: this.#currentMatchIndex,
      totalMatches: this.#matches.length,
      regexError: this.#regexError,
    };
  }

  /**
   * Reveals the find session, optionally seeding the search query, replace-box
   * visibility, and search-in-selection scope, then refreshes matches and
   * highlight decorations.
   */
  open(
    initialSearch?: string,
    showReplace?: boolean,
    searchScope?: readonly IRange[] | null,
  ): void {
    if (this.#disposed) return;

    this.#isRevealed = true;
    this.#decorationsActive = true;
    if (showReplace !== undefined) {
      this.#isReplaceRevealed = showReplace;
    }

    const preserveCurrent = initialSearch === undefined;
    if (initialSearch !== undefined) {
      this.#searchString = initialSearch;
    }
    if (searchScope !== undefined) {
      this.#searchScope =
        searchScope === null
          ? null
          : searchScope.map((r) => this.#model.validateRange(r));
    }

    this.#recomputeMatches(preserveCurrent);
    this.#syncDecorations();
    this.#onDidChangeFindState.fire(this.getState());
  }

  /**
   * Hides the find/replace session and clears all match highlight decorations.
   */
  close(): void {
    if (this.#disposed) return;

    const changed =
      this.#isRevealed || this.#isReplaceRevealed || this.#decorationsActive;
    this.#isRevealed = false;
    this.#isReplaceRevealed = false;
    this.#decorationsActive = false;
    this.#decorations.clear();

    if (changed) {
      this.#onDidChangeFindState.fire(this.getState());
    }
  }

  /**
   * Applies partial query, option, scope, or visibility updates, refreshing
   * matches and decorations as needed, and returns the updated state snapshot.
   */
  updateState(update: FindStateUpdate): FindStateSnapshot {
    if (this.#disposed) {
      return this.getState();
    }

    let searchChanged = false;
    let stateChanged = false;

    if (
      update.searchString !== undefined &&
      update.searchString !== this.#searchString
    ) {
      this.#searchString = update.searchString;
      searchChanged = true;
      stateChanged = true;
    }

    if (
      update.replaceString !== undefined &&
      update.replaceString !== this.#replaceString
    ) {
      this.#replaceString = update.replaceString;
      stateChanged = true;
    }

    if (update.isRegex !== undefined && update.isRegex !== this.#isRegex) {
      this.#isRegex = update.isRegex;
      searchChanged = true;
      stateChanged = true;
    }

    if (
      update.matchCase !== undefined &&
      update.matchCase !== this.#matchCase
    ) {
      this.#matchCase = update.matchCase;
      searchChanged = true;
      stateChanged = true;
    }

    if (
      update.wholeWord !== undefined &&
      update.wholeWord !== this.#wholeWord
    ) {
      this.#wholeWord = update.wholeWord;
      searchChanged = true;
      stateChanged = true;
    }

    if (
      update.preserveCase !== undefined &&
      update.preserveCase !== this.#preserveCase
    ) {
      this.#preserveCase = update.preserveCase;
      stateChanged = true;
    }

    if (update.searchScope !== undefined) {
      const nextScope =
        update.searchScope === null
          ? null
          : update.searchScope.map((r) => this.#model.validateRange(r));
      if (!rangesEqual(this.#searchScope, nextScope)) {
        this.#searchScope = nextScope;
        searchChanged = true;
        stateChanged = true;
      }
    }

    if (update.loop !== undefined && update.loop !== this.#loop) {
      this.#loop = update.loop;
      stateChanged = true;
    }

    if (update.matchLimit !== undefined) {
      const nextLimit = normalizeMatchLimit(
        update.matchLimit,
        this.#matchLimit,
      );
      if (nextLimit !== this.#matchLimit) {
        this.#matchLimit = nextLimit;
        searchChanged = true;
        stateChanged = true;
      }
    }

    if (update.isRevealed !== undefined) {
      if (update.isRevealed !== this.#isRevealed) {
        this.#isRevealed = update.isRevealed;
        stateChanged = true;
      }
      this.#decorationsActive = update.isRevealed;
    } else if (
      update.searchString !== undefined &&
      update.searchString.length > 0
    ) {
      this.#decorationsActive = true;
    }

    if (
      update.isReplaceRevealed !== undefined &&
      update.isReplaceRevealed !== this.#isReplaceRevealed
    ) {
      this.#isReplaceRevealed = update.isReplaceRevealed;
      stateChanged = true;
    }

    if (searchChanged) {
      this.#recomputeMatches(true);
    }

    this.#syncDecorations();

    const snapshot = this.getState();
    if (stateChanged) {
      this.#onDidChangeFindState.fire(snapshot);
    }
    return snapshot;
  }

  /**
   * Enables or disables read-only protection for replace operations.
   */
  setReadOnly(readOnly: boolean): void {
    this.#readOnly = readOnly;
  }

  /**
   * Updates the word separator characters used when whole-word matching is
   * active, refreshing matches immediately if applicable.
   */
  setWordSeparators(separators: string): void {
    if (this.#disposed || this.#wordSeparators === separators) {
      return;
    }
    this.#wordSeparators = separators;
    if (this.#wholeWord && this.#searchString.length > 0) {
      this.#recomputeMatches(true);
      this.#syncDecorations();
      this.#onDidChangeFindState.fire(this.getState());
    }
  }

  /**
   * Returns a copy of the currently active {@link FindMatch} list.
   */
  findMatches(): readonly FindMatch[] {
    return [...this.#matches];
  }

  /**
   * Advances to the next match (either sequentially from the active match or
   * from `fromPosition`), respecting {@link FindStateSnapshot.loop}, updating
   * the current-match decoration, and returning the newly active match or
   * `null`.
   */
  findNext(fromPosition?: IPosition): FindMatch | null {
    if (this.#disposed || this.#matches.length === 0) {
      return null;
    }

    let nextIndex = -1;
    if (fromPosition !== undefined) {
      const validPos = this.#model.validatePosition(fromPosition);
      nextIndex = this.#findFirstMatchIndexAtOrAfter(validPos, false);
    } else if (this.#currentMatchIndex < 0) {
      nextIndex = 0;
    } else if (this.#currentMatchIndex + 1 < this.#matches.length) {
      nextIndex = this.#currentMatchIndex + 1;
    } else if (this.#loop) {
      nextIndex = 0;
    }

    if (nextIndex < 0) {
      return null;
    }

    this.#currentMatchIndex = nextIndex;
    this.#syncDecorations();
    this.#onDidChangeFindState.fire(this.getState());
    return this.#matches[nextIndex];
  }

  /**
   * Moves backward to the previous match (either sequentially from the active
   * match or before `fromPosition`), respecting {@link FindStateSnapshot.loop},
   * updating the current-match decoration, and returning the newly active match
   * or `null`.
   */
  findPrevious(fromPosition?: IPosition): FindMatch | null {
    if (this.#disposed || this.#matches.length === 0) {
      return null;
    }

    let prevIndex = -1;
    if (fromPosition !== undefined) {
      const validPos = this.#model.validatePosition(fromPosition);
      for (let i = this.#matches.length - 1; i >= 0; i--) {
        if (
          Position.compare(this.#matches[i].range.getEndPosition(), validPos) <=
          0
        ) {
          prevIndex = i;
          break;
        }
      }
      if (prevIndex < 0 && this.#loop) {
        prevIndex = this.#matches.length - 1;
      }
    } else if (this.#currentMatchIndex < 0) {
      prevIndex = this.#matches.length - 1;
    } else if (this.#currentMatchIndex > 0) {
      prevIndex = this.#currentMatchIndex - 1;
    } else if (this.#loop) {
      prevIndex = this.#matches.length - 1;
    }

    if (prevIndex < 0) {
      return null;
    }

    this.#currentMatchIndex = prevIndex;
    this.#syncDecorations();
    this.#onDidChangeFindState.fire(this.getState());
    return this.#matches[prevIndex];
  }

  /**
   * Replaces the active match (or the match at/after `cursorPosition`) via
   * {@link ITextModel.pushEditOperations}, expanding regex capture groups and
   * applying preserve-case transformation when enabled, then advances to and
   * returns the next match (or `null` if none).
   */
  replace(cursorPosition?: IPosition): FindMatch | null {
    if (this.#disposed || this.#readOnly || this.#matches.length === 0) {
      return null;
    }

    let targetIndex = -1;
    if (cursorPosition !== undefined) {
      const validPos = this.#model.validatePosition(cursorPosition);
      for (let i = 0; i < this.#matches.length; i++) {
        if (Range.containsPosition(this.#matches[i].range, validPos)) {
          targetIndex = i;
          break;
        }
      }
      if (targetIndex < 0) {
        targetIndex = this.#findFirstMatchIndexAtOrAfter(validPos, false);
      }
    } else {
      targetIndex = this.#currentMatchIndex >= 0 ? this.#currentMatchIndex : 0;
    }

    if (targetIndex < 0) {
      return null;
    }

    const targetMatch = this.#matches[targetIndex];
    const replacementText = this.#computeReplacementText(targetMatch);
    let afterEndPos: Position = targetMatch.range.getEndPosition();
    const isEmptyNoOp =
      targetMatch.range.isEmpty() && replacementText.length === 0;

    this.#isInternalEdit = true;
    try {
      this.#model.pushStackElement();
      this.#model.pushEditOperations(
        null,
        [{ range: targetMatch.range, text: replacementText }],
        (inverseEdits) => {
          afterEndPos = inverseEdits[0].range.getEndPosition();
          return [Selection.fromRange(inverseEdits[0].range)];
        },
        "replace",
      );
      this.#model.pushStackElement();
    } finally {
      this.#isInternalEdit = false;
    }

    if (this.#searchScope !== null) {
      this.#searchScope = this.#searchScope.map((scope) =>
        this.#model.validateRange(
          adjustScopeRangeForEdit(scope, targetMatch.range, afterEndPos),
        ),
      );
    }

    this.#recomputeMatches(false);

    if (this.#matches.length === 0) {
      this.#currentMatchIndex = -1;
    } else {
      this.#currentMatchIndex = this.#findFirstMatchIndexAtOrAfter(
        afterEndPos,
        isEmptyNoOp,
      );
    }

    this.#syncDecorations();
    this.#onDidChangeFindState.fire(this.getState());
    return this.#currentMatchIndex >= 0
      ? this.#matches[this.#currentMatchIndex]
      : null;
  }

  /**
   * Replaces every currently matched occurrence in a single atomic
   * {@link ITextModel.pushEditOperations} batch so a single undo reverts the
   * entire operation. Returns the number of replaced matches.
   */
  replaceAll(): number {
    if (this.#disposed || this.#readOnly || this.#matches.length === 0) {
      return 0;
    }

    const edits: Array<{ readonly range: Range; readonly text: string }> =
      this.#matches.map((match) => ({
        range: match.range,
        text: this.#computeReplacementText(match),
      }));

    const replacedCount = edits.length;
    const scopeChanges: IModelContentChange[] = [];

    this.#isInternalEdit = true;
    try {
      this.#model.pushStackElement();
      this.#model.pushEditOperations(
        null,
        edits,
        (inverseEdits) => {
          if (this.#searchScope !== null) {
            for (let i = edits.length - 1; i >= 0; i--) {
              scopeChanges.push({
                range: edits[i].range,
                rangeOffset: 0,
                rangeLength: 0,
                text: edits[i].text,
              });
            }
          }
          return inverseEdits.map((inv) => Selection.fromRange(inv.range));
        },
        "replaceAll",
      );
      this.#model.pushStackElement();
    } finally {
      this.#isInternalEdit = false;
    }

    if (this.#searchScope !== null && scopeChanges.length > 0) {
      this.#searchScope = this.#adjustScopesForChanges(
        this.#searchScope,
        scopeChanges,
      );
    }

    this.#recomputeMatches(false);
    this.#currentMatchIndex = this.#matches.length > 0 ? 0 : -1;
    this.#syncDecorations();
    this.#onDidChangeFindState.fire(this.getState());
    return replacedCount;
  }

  /**
   * Returns a left-to-right {@link Selection} for every currently matched
   * occurrence.
   */
  selectAllMatches(): Selection[] {
    return this.#matches.map((match) =>
      Selection.fromRange(match.range, SelectionDirection.LTR),
    );
  }

  /**
   * Clears match decorations, unsubscribes from the text model, and disposes
   * internal event listeners.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#modelChangeSub.dispose();
    if (!this.#model.isDisposed()) {
      this.#decorations.clear();
    }
    this.#matches = [];
    this.#currentMatchIndex = -1;
    this.#onDidChangeFindState.dispose();
  }

  #findFirstMatchIndexAtOrAfter(
    position: Position,
    strictlyAfter: boolean,
  ): number {
    for (let i = 0; i < this.#matches.length; i++) {
      const cmp = Position.compare(
        this.#matches[i].range.getStartPosition(),
        position,
      );
      if (strictlyAfter ? cmp > 0 : cmp >= 0) {
        return i;
      }
    }
    return this.#loop ? 0 : -1;
  }

  #computeReplacementText(match: FindMatch): string {
    const raw = this.#isRegex
      ? expandRegexReplacement(this.#replaceString, match, this.#model.getEOL())
      : this.#replaceString;
    if (!this.#preserveCase) {
      return raw;
    }
    const original =
      match.matches !== null && match.matches.length > 0
        ? match.matches[0]
        : this.#model.getValueInRange(match.range);
    return preserveCaseReplace(original, raw);
  }

  #recomputeMatches(preserveCurrent: boolean): void {
    const previousMatch =
      preserveCurrent &&
      this.#currentMatchIndex >= 0 &&
      this.#currentMatchIndex < this.#matches.length
        ? this.#matches[this.#currentMatchIndex]
        : null;

    if (this.#searchString.length === 0) {
      this.#regexError = null;
      this.#matches = [];
      this.#currentMatchIndex = -1;
      return;
    }

    if (this.#isRegex) {
      const error = validateRegexError(this.#searchString, this.#matchCase);
      if (error !== null) {
        this.#regexError = error;
        this.#matches = [];
        this.#currentMatchIndex = -1;
        return;
      }
    }

    this.#regexError = null;

    const scopeArg: boolean | readonly IRange[] =
      this.#searchScope !== null ? this.#searchScope : true;
    const separators = this.#wholeWord ? this.#wordSeparators : null;

    const rawMatches = this.#model.findMatches(
      this.#searchString,
      scopeArg,
      this.#isRegex,
      this.#matchCase,
      separators,
      this.#isRegex,
      this.#matchLimit,
    );

    const nextMatches =
      this.#searchScope !== null && this.#searchScope.length > 1
        ? deduplicateMatches(rawMatches)
        : rawMatches;

    this.#matches = nextMatches;

    if (nextMatches.length === 0) {
      this.#currentMatchIndex = -1;
      return;
    }

    if (previousMatch === null) {
      this.#currentMatchIndex = 0;
      return;
    }

    for (let i = 0; i < nextMatches.length; i++) {
      if (nextMatches[i].range.equalsRange(previousMatch.range)) {
        this.#currentMatchIndex = i;
        return;
      }
    }

    const prevStart = previousMatch.range.getStartPosition();
    for (let i = 0; i < nextMatches.length; i++) {
      if (
        Position.compare(nextMatches[i].range.getStartPosition(), prevStart) >=
        0
      ) {
        this.#currentMatchIndex = i;
        return;
      }
    }

    this.#currentMatchIndex = nextMatches.length - 1;
  }

  #syncDecorations(): void {
    if (!this.#decorationsActive || this.#matches.length === 0) {
      this.#decorations.clear();
      return;
    }

    const deltas: IModelDeltaDecoration[] = this.#matches.map((match, idx) => ({
      range: match.range,
      options:
        idx === this.#currentMatchIndex
          ? FIND_CURRENT_MATCH_DECORATION_OPTIONS
          : FIND_MATCH_DECORATION_OPTIONS,
    }));

    this.#decorations.set(deltas);
  }

  #adjustScopesForChanges(
    currentScopes: readonly Range[],
    changes: readonly IModelContentChange[],
  ): Range[] {
    let scopes = currentScopes;
    for (const change of changes) {
      const newEnd = computeNewEndPosition(
        change.range.startLineNumber,
        change.range.startColumn,
        change.text,
      );
      scopes = scopes.map((scope) =>
        adjustScopeRangeForEdit(scope, change.range, newEnd),
      );
    }
    return scopes.map((scope) => this.#model.validateRange(scope));
  }

  #handleModelContentChanged(event: IModelContentChangedEvent): void {
    if (this.#isInternalEdit) {
      return;
    }

    if (this.#searchScope !== null) {
      if (event.isFlush) {
        this.#searchScope = this.#searchScope.map((scope) =>
          this.#model.validateRange(scope),
        );
      } else {
        this.#searchScope = this.#adjustScopesForChanges(
          this.#searchScope,
          event.changes,
        );
      }
    }

    if (this.#searchString.length === 0) {
      return;
    }

    this.#recomputeMatches(true);
    this.#syncDecorations();
    this.#onDidChangeFindState.fire(this.getState());
  }
}
