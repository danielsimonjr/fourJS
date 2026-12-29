/**
 * Find and Replace state types, constants, decoration styles, regex
 * replacement expansion, preserve-case replacement, and pure scope/match
 * helpers for the `@fourjs/ui` code editor subsystem.
 */

import type { IModelDecorationOptions } from "../model/decorations.js";
import {
  Position,
  Range,
  type IPosition,
  type IRange,
} from "../model/primitives.js";
import {
  OverviewRulerLane,
  TrackedRangeStickiness,
  type FindMatch,
} from "../model/uri-events.js";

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
 * Partial update payload accepted by `FindController.updateState`.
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
 * Configuration options for constructing a `FindController`.
 */
export interface FindControllerOptions {
  /**
   * Characters treated as word separators when whole-word matching is enabled.
   * Defaults to `DEFAULT_WORD_SEPARATORS`.
   */
  readonly wordSeparators?: string;
  /**
   * Maximum number of matches collected per search.
   * Defaults to {@link DEFAULT_FIND_MATCH_LIMIT}.
   */
  readonly matchLimit?: number;
  /**
   * Whether `FindController.findNext` and
   * `FindController.findPrevious` wrap around. Defaults to `true`.
   */
  readonly loop?: boolean;
  /**
   * When `true`, `FindController.replace` and
   * `FindController.replaceAll` perform no edits. Defaults to `false`.
   */
  readonly readOnly?: boolean;
  /**
   * Decoration owner identifier passed to
   * `ITextModel.createDecorationsCollection`. Defaults to `0`.
   */
  readonly ownerId?: number;
}

/** Decoration options applied to ordinary highlighted find matches. */
export const FIND_MATCH_DECORATION_OPTIONS: IModelDecorationOptions = {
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

/** Decoration options applied to the currently active find match. */
export const FIND_CURRENT_MATCH_DECORATION_OPTIONS: IModelDecorationOptions = {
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

/** Normalizes a find match limit to a non-negative integer. */
export function normalizeMatchLimit(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.floor(value));
}

/** Validates a regex search pattern, returning the error message or `null`. */
export function validateRegexError(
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

/** Compares two nullable range arrays for structural equality. */
export function rangesEqual(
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

/** Sorts and removes overlapping or duplicate matches across multi-scope searches. */
export function deduplicateMatches(matches: readonly FindMatch[]): FindMatch[] {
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

/** Computes the post-edit end position after inserting `text` at `(startLineNumber, startColumn)`. */
export function computeNewEndPosition(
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

/** Shifts a position located at or after `editEnd` to account for `newEnd`. */
export function shiftPositionAfterEdit(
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

/** Updates a search scope range to track a single document edit. */
export function adjustScopeRangeForEdit(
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
