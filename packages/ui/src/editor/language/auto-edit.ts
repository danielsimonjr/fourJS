/**
 * Auto-closing/auto-surround editing, auto-indentation, electric outdent,
 * range re-indentation, and formatting provider hooks for the `@fourjs/ui`
 * code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Public API shapes and
 * auto-edit semantics are compatible with the MIT-licensed Monaco Editor /
 * VS Code editor architecture.
 */

import type { ComputedEditorOptions } from "../interaction/options-types.js";
import {
  Position,
  Range,
  Selection,
  type IPosition,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type {
  CancellationToken,
  EditorDisposable,
  IIdentifiedSingleEditOperation,
} from "../model/uri-events.js";
import {
  DEFAULT_AUTO_CLOSE_BEFORE,
  IndentAction,
  buildBracketMatchers,
  getValidBracketPairs,
  isScopeExcluded,
  scanLineBrackets,
  type AutoClosingEditPlan,
  type AutoIndentEnterResult,
  type BracketTokenScopeChecker,
  type CharacterPair,
  type DocumentFormattingEditProvider,
  type DocumentRangeFormattingEditProvider,
  type FormattingOptions,
  type IAutoClosingPair,
  type LanguageConfiguration,
  type OnTypeFormattingEditProvider,
  type TextEdit,
} from "./language-config.js";

/** Shared no-op disposable returned by {@link NEVER_CANCELLED_TOKEN}. */
const NOOP_DISPOSABLE: EditorDisposable = {
  dispose(): void {},
};

/** Pure non-cancelled fallback token used when callers omit `token`. */
const NEVER_CANCELLED_TOKEN: CancellationToken = {
  isCancellationRequested: false,
  onCancellationRequested: () => NOOP_DISPOSABLE,
};

function testRegex(pattern: RegExp, text: string): boolean {
  pattern.lastIndex = 0;
  return pattern.test(text);
}

function isQuotePair(pair: IAutoClosingPair): boolean {
  return pair.open === pair.close;
}

function findSurroundingPair(
  typedChar: string,
  config: LanguageConfiguration,
  options: ComputedEditorOptions,
): IAutoClosingPair | null {
  if (options.autoSurround === "never") {
    return null;
  }
  const candidates = config.surroundingPairs ?? config.autoClosingPairs ?? [];
  for (const pair of candidates) {
    if (pair.open !== typedChar) {
      continue;
    }
    if (options.autoSurround === "quotes" && !isQuotePair(pair)) {
      continue;
    }
    if (options.autoSurround === "brackets" && isQuotePair(pair)) {
      continue;
    }
    return pair;
  }
  return null;
}

function canAutoCloseBefore(
  nextChar: string,
  policy: ComputedEditorOptions["autoClosingBrackets"],
  config: LanguageConfiguration,
): boolean {
  if (policy === "never") {
    return false;
  }
  if (policy === "always") {
    return true;
  }
  if (nextChar.length === 0) {
    return true;
  }
  if (policy === "beforeWhitespace") {
    return /\s/.test(nextChar);
  }
  const allowedBefore = config.autoCloseBefore ?? DEFAULT_AUTO_CLOSE_BEFORE;
  return allowedBefore.includes(nextChar);
}

/**
 * Stateless controller handling auto-surround, closing-delimiter overtype skip,
 * auto-closing pair insertion, and paired backspace deletion.
 */
export class AutoClosingController {
  /**
   * Computes an {@link AutoClosingEditPlan} when typing `typedChar` across one
   * or more editor `selections`.
   *
   * Supports auto-surround on non-empty selections, overtype skip-over when the
   * character right of a collapsed cursor matches a closing pair delimiter, and
   * auto-closing pair insertion honoring bracket/quote policies and `notIn`
   * token scopes.
   */
  handleType(
    model: ITextModel,
    selections: readonly Selection[],
    typedChar: string,
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
    scopeChecker?: BracketTokenScopeChecker,
  ): AutoClosingEditPlan {
    if (selections.length === 0 || typedChar.length === 0) {
      return { handled: false, edits: [], nextSelections: [...selections] };
    }

    const indexed = selections.map((selection, index) => ({
      index,
      selection,
    }));
    indexed.sort((a, b) =>
      Range.compareRangesUsingStarts(a.selection, b.selection),
    );

    const autoClosingPairs = config.autoClosingPairs ?? [];
    const closingPairExists = autoClosingPairs.some(
      (pair) => pair.close === typedChar,
    );
    const openingAutoClosePair =
      autoClosingPairs.find((pair) => pair.open === typedChar) ?? null;
    const surroundPair = findSurroundingPair(typedChar, config, options);

    const edits: IIdentifiedSingleEditOperation[] = [];
    const nextByIndex = new Array<Selection>(selections.length);
    const lineDeltas = new Map<number, number>();
    let anyHandled = false;

    for (const { index, selection } of indexed) {
      const startDelta = lineDeltas.get(selection.startLineNumber) ?? 0;

      if (!selection.isEmpty()) {
        if (surroundPair) {
          anyHandled = true;
          const selectedText = model.getValueInRange(selection);
          edits.push({
            range: selection,
            text: surroundPair.open + selectedText + surroundPair.close,
          });
          const newStartCol =
            selection.startColumn + startDelta + surroundPair.open.length;
          if (selection.startLineNumber === selection.endLineNumber) {
            const newEndCol =
              selection.endColumn + startDelta + surroundPair.open.length;
            nextByIndex[index] = Selection.createWithDirection(
              selection.startLineNumber,
              newStartCol,
              selection.endLineNumber,
              newEndCol,
              selection.getDirection(),
            );
            lineDeltas.set(
              selection.startLineNumber,
              startDelta + surroundPair.open.length + surroundPair.close.length,
            );
          } else {
            nextByIndex[index] = Selection.createWithDirection(
              selection.startLineNumber,
              newStartCol,
              selection.endLineNumber,
              selection.endColumn,
              selection.getDirection(),
            );
            lineDeltas.set(
              selection.startLineNumber,
              startDelta + surroundPair.open.length,
            );
            const endDelta = lineDeltas.get(selection.endLineNumber) ?? 0;
            lineDeltas.set(
              selection.endLineNumber,
              endDelta + surroundPair.close.length,
            );
          }
        } else {
          edits.push({ range: selection, text: typedChar });
          const nextCol = selection.startColumn + startDelta + typedChar.length;
          nextByIndex[index] = new Selection(
            selection.startLineNumber,
            nextCol,
            selection.startLineNumber,
            nextCol,
          );
          if (selection.startLineNumber === selection.endLineNumber) {
            const removed = selection.endColumn - selection.startColumn;
            lineDeltas.set(
              selection.startLineNumber,
              startDelta + typedChar.length - removed,
            );
          }
        }
        continue;
      }

      const lineContent = model.getLineContent(selection.startLineNumber);
      const offsetInLine = selection.startColumn - 1;
      const rightText = lineContent.slice(
        offsetInLine,
        offsetInLine + typedChar.length,
      );

      // 1. Overtype skip-over when next text matches a closing pair delimiter
      if (
        options.autoClosingOvertype !== "never" &&
        closingPairExists &&
        rightText === typedChar
      ) {
        anyHandled = true;
        const nextCol = selection.startColumn + startDelta + typedChar.length;
        nextByIndex[index] = new Selection(
          selection.startLineNumber,
          nextCol,
          selection.startLineNumber,
          nextCol,
        );
        continue;
      }

      // 2. Auto-close opening bracket or quote pair
      if (openingAutoClosePair) {
        const policy = isQuotePair(openingAutoClosePair)
          ? options.autoClosingQuotes
          : options.autoClosingBrackets;
        const nextChar = lineContent.slice(offsetInLine, offsetInLine + 1);
        const scope =
          scopeChecker !== undefined
            ? scopeChecker(selection.startLineNumber, selection.startColumn)
            : null;
        if (
          canAutoCloseBefore(nextChar, policy, config) &&
          !isScopeExcluded(openingAutoClosePair.notIn, scope)
        ) {
          anyHandled = true;
          edits.push({
            range: new Range(
              selection.startLineNumber,
              selection.startColumn,
              selection.startLineNumber,
              selection.startColumn,
            ),
            text: openingAutoClosePair.open + openingAutoClosePair.close,
          });
          const cursorCol =
            selection.startColumn +
            startDelta +
            openingAutoClosePair.open.length;
          nextByIndex[index] = new Selection(
            selection.startLineNumber,
            cursorCol,
            selection.startLineNumber,
            cursorCol,
          );
          lineDeltas.set(
            selection.startLineNumber,
            startDelta +
              openingAutoClosePair.open.length +
              openingAutoClosePair.close.length,
          );
          continue;
        }
      }

      // Fallback plain character insertion (only emitted if another cursor was handled)
      edits.push({
        range: new Range(
          selection.startLineNumber,
          selection.startColumn,
          selection.startLineNumber,
          selection.startColumn,
        ),
        text: typedChar,
      });
      const nextCol = selection.startColumn + startDelta + typedChar.length;
      nextByIndex[index] = new Selection(
        selection.startLineNumber,
        nextCol,
        selection.startLineNumber,
        nextCol,
      );
      lineDeltas.set(selection.startLineNumber, startDelta + typedChar.length);
    }

    if (!anyHandled) {
      return { handled: false, edits: [], nextSelections: [...selections] };
    }
    return { handled: true, edits, nextSelections: nextByIndex };
  }

  /**
   * Computes an {@link AutoClosingEditPlan} for Backspace, atomically deleting
   * both opening and closing characters when a collapsed cursor sits directly
   * between a matching auto-closing pair.
   */
  handleBackspace(
    model: ITextModel,
    selections: readonly Selection[],
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
  ): AutoClosingEditPlan {
    if (
      selections.length === 0 ||
      options.autoClosingDelete === "never" ||
      !config.autoClosingPairs ||
      config.autoClosingPairs.length === 0
    ) {
      return { handled: false, edits: [], nextSelections: [...selections] };
    }

    const indexed = selections.map((selection, index) => ({
      index,
      selection,
    }));
    indexed.sort((a, b) =>
      Range.compareRangesUsingStarts(a.selection, b.selection),
    );

    const edits: IIdentifiedSingleEditOperation[] = [];
    const nextByIndex = new Array<Selection>(selections.length);
    const lineDeltas = new Map<number, number>();
    let anyHandled = false;

    for (const { index, selection } of indexed) {
      const startDelta = lineDeltas.get(selection.startLineNumber) ?? 0;

      if (selection.isEmpty()) {
        const lineContent = model.getLineContent(selection.startLineNumber);
        const offset = selection.startColumn - 1;
        let matchedPair: IAutoClosingPair | null = null;

        for (const pair of config.autoClosingPairs) {
          if (
            offset >= pair.open.length &&
            lineContent.slice(offset - pair.open.length, offset) ===
              pair.open &&
            lineContent.slice(offset, offset + pair.close.length) === pair.close
          ) {
            matchedPair = pair;
            break;
          }
        }

        if (matchedPair) {
          anyHandled = true;
          const deleteStartCol =
            selection.startColumn - matchedPair.open.length;
          const deleteEndCol = selection.startColumn + matchedPair.close.length;
          edits.push({
            range: new Range(
              selection.startLineNumber,
              deleteStartCol,
              selection.startLineNumber,
              deleteEndCol,
            ),
            text: "",
          });
          const nextCol = deleteStartCol + startDelta;
          nextByIndex[index] = new Selection(
            selection.startLineNumber,
            nextCol,
            selection.startLineNumber,
            nextCol,
          );
          lineDeltas.set(
            selection.startLineNumber,
            startDelta - (matchedPair.open.length + matchedPair.close.length),
          );
          continue;
        }

        if (selection.startColumn > 1) {
          const deleteStartCol = selection.startColumn - 1;
          edits.push({
            range: new Range(
              selection.startLineNumber,
              deleteStartCol,
              selection.startLineNumber,
              selection.startColumn,
            ),
            text: "",
          });
          const nextCol = deleteStartCol + startDelta;
          nextByIndex[index] = new Selection(
            selection.startLineNumber,
            nextCol,
            selection.startLineNumber,
            nextCol,
          );
          lineDeltas.set(selection.startLineNumber, startDelta - 1);
        } else {
          nextByIndex[index] = selection;
        }
      } else {
        edits.push({ range: selection, text: "" });
        const nextCol = selection.startColumn + startDelta;
        nextByIndex[index] = new Selection(
          selection.startLineNumber,
          nextCol,
          selection.startLineNumber,
          nextCol,
        );
        if (selection.startLineNumber === selection.endLineNumber) {
          const removed = selection.endColumn - selection.startColumn;
          lineDeltas.set(selection.startLineNumber, startDelta - removed);
        }
      }
    }

    if (!anyHandled) {
      return { handled: false, edits: [], nextSelections: [...selections] };
    }
    return { handled: true, edits, nextSelections: nextByIndex };
  }
}

function getLeadingWhitespace(line: string): string {
  let i = 0;
  while (i < line.length && (line[i] === " " || line[i] === "\t")) {
    i++;
  }
  return line.slice(0, i);
}

function getIndentUnit(options: {
  readonly tabSize: number;
  readonly insertSpaces: boolean;
}): string {
  return options.insertSpaces ? " ".repeat(Math.max(1, options.tabSize)) : "\t";
}

function indentString(
  indent: string,
  options: { readonly tabSize: number; readonly insertSpaces: boolean },
): string {
  return indent + getIndentUnit(options);
}

function outdentString(
  indent: string,
  options: { readonly tabSize: number; readonly insertSpaces: boolean },
): string {
  if (indent.length === 0) {
    return "";
  }
  if (indent.endsWith("\t")) {
    return indent.slice(0, -1);
  }
  const tabSize = Math.max(1, options.tabSize);
  let trailingSpaces = 0;
  for (let i = indent.length - 1; i >= 0 && indent[i] === " "; i--) {
    trailingSpaces++;
  }
  const removeCount = Math.min(trailingSpaces, tabSize);
  return indent.slice(0, indent.length - removeCount);
}

function findSplitBracketPair(
  beforeText: string,
  afterText: string,
  config: LanguageConfiguration,
): {
  readonly pair: CharacterPair;
  readonly leadingAfterWhitespace: number;
} | null {
  const pairs = getValidBracketPairs(config.brackets);
  const trimmedBefore = beforeText.trimEnd();
  const leadingAfterWhitespace =
    afterText.length - afterText.trimStart().length;
  const trimmedAfter = afterText.slice(leadingAfterWhitespace);

  for (const pair of pairs) {
    if (trimmedBefore.endsWith(pair[0]) && trimmedAfter.startsWith(pair[1])) {
      return { pair, leadingAfterWhitespace };
    }
  }
  return null;
}

function endsWithOpeningBracket(
  text: string,
  config: LanguageConfiguration,
): boolean {
  const trimmed = text.trimEnd();
  const pairs = getValidBracketPairs(config.brackets);
  for (const pair of pairs) {
    if (trimmed.endsWith(pair[0])) {
      return true;
    }
  }
  return false;
}

function startsWithClosingBracket(
  text: string,
  config: LanguageConfiguration,
): boolean {
  const trimmed = text.trimStart();
  const pairs = getValidBracketPairs(config.brackets);
  for (const pair of pairs) {
    if (trimmed.startsWith(pair[1])) {
      return true;
    }
  }
  return false;
}

function findMatchingOpeningBracketIndent(
  model: ITextModel,
  lineNumber: number,
  closingBracket: string,
  config: LanguageConfiguration,
): string | null {
  const pairs = getValidBracketPairs(config.brackets);
  const pairIndex = pairs.findIndex((pair) => pair[1] === closingBracket);
  if (pairIndex === -1) {
    return null;
  }
  const matchers = buildBracketMatchers(pairs);
  let depth = 1;
  for (let line = lineNumber - 1; line >= 1; line--) {
    const lineContent = model.getLineContent(line);
    const tokens = scanLineBrackets(line, lineContent, matchers);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const token = tokens[i];
      if (token.pairIndex !== pairIndex) {
        continue;
      }
      if (!token.isOpen) {
        depth++;
      } else {
        depth--;
        if (depth === 0) {
          return getLeadingWhitespace(lineContent);
        }
      }
    }
  }
  return null;
}

function toEditOperations(
  edits: readonly TextEdit[],
): IIdentifiedSingleEditOperation[] {
  return edits.map((edit) => ({
    range: edit.range,
    text: edit.text,
  }));
}

/**
 * Stateless controller providing Enter auto-indentation, electric outdent,
 * range re-indentation, and asynchronous/synchronous formatting provider hooks.
 */
export class AutoIndentController {
  /**
   * Computes the atomic newline + indentation edit and resulting selection for
   * pressing Enter at `selection`.
   */
  computeEnterEdit(
    model: ITextModel,
    selection: Selection,
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
  ): AutoIndentEnterResult {
    const range = model.validateRange(selection);
    const eol = model.getEOL();
    const startLine = range.startLineNumber;
    const startCol = range.startColumn;
    const endLine = range.endLineNumber;
    const endCol = range.endColumn;

    const startLineContent = model.getLineContent(startLine);
    const endLineContent = model.getLineContent(endLine);
    const beforeText = startLineContent.slice(0, startCol - 1);
    const afterText = endLineContent.slice(endCol - 1);
    const previousLineText =
      startLine > 1 ? model.getLineContent(startLine - 1) : "";
    const baseIndent = getLeadingWhitespace(beforeText);

    if (options.autoIndent === "none") {
      return {
        edits: [{ range, text: eol }],
        nextSelection: new Selection(startLine + 1, 1, startLine + 1, 1),
      };
    }

    if (options.autoIndent === "keep") {
      return {
        edits: [{ range, text: eol + baseIndent }],
        nextSelection: new Selection(
          startLine + 1,
          baseIndent.length + 1,
          startLine + 1,
          baseIndent.length + 1,
        ),
      };
    }

    // Evaluate onEnterRules in "advanced" and "full" modes
    if (
      (options.autoIndent === "advanced" || options.autoIndent === "full") &&
      config.onEnterRules
    ) {
      for (const rule of config.onEnterRules) {
        if (!testRegex(rule.beforeText, beforeText)) {
          continue;
        }
        if (rule.afterText && !testRegex(rule.afterText, afterText)) {
          continue;
        }
        if (
          rule.previousLineText &&
          !testRegex(rule.previousLineText, previousLineText)
        ) {
          continue;
        }

        const removeCount = rule.action.removeText ?? 0;
        const adjustedIndent =
          removeCount > 0
            ? baseIndent.slice(0, Math.max(0, baseIndent.length - removeCount))
            : baseIndent;
        const appendText = rule.action.appendText ?? "";

        if (rule.action.indentAction === IndentAction.IndentOutdent) {
          const middleIndent =
            indentString(adjustedIndent, options) + appendText;
          return {
            edits: [{ range, text: eol + middleIndent + eol + adjustedIndent }],
            nextSelection: new Selection(
              startLine + 1,
              middleIndent.length + 1,
              startLine + 1,
              middleIndent.length + 1,
            ),
          };
        }

        let targetIndent: string;
        if (rule.action.indentAction === IndentAction.Indent) {
          targetIndent = indentString(adjustedIndent, options) + appendText;
        } else if (rule.action.indentAction === IndentAction.Outdent) {
          targetIndent = outdentString(adjustedIndent, options) + appendText;
        } else {
          targetIndent = adjustedIndent + appendText;
        }

        return {
          edits: [{ range, text: eol + targetIndent }],
          nextSelection: new Selection(
            startLine + 1,
            targetIndent.length + 1,
            startLine + 1,
            targetIndent.length + 1,
          ),
        };
      }
    }

    // Bracket-pair split ({|}, [|], (|))
    const splitBracket = findSplitBracketPair(beforeText, afterText, config);
    if (splitBracket) {
      const middleIndent = indentString(baseIndent, options);
      const editRange =
        splitBracket.leadingAfterWhitespace > 0
          ? new Range(
              startLine,
              startCol,
              endLine,
              endCol + splitBracket.leadingAfterWhitespace,
            )
          : range;
      return {
        edits: [
          { range: editRange, text: eol + middleIndent + eol + baseIndent },
        ],
        nextSelection: new Selection(
          startLine + 1,
          middleIndent.length + 1,
          startLine + 1,
          middleIndent.length + 1,
        ),
      };
    }

    if (options.autoIndent === "brackets") {
      const targetIndent = endsWithOpeningBracket(beforeText, config)
        ? indentString(baseIndent, options)
        : baseIndent;
      return {
        edits: [{ range, text: eol + targetIndent }],
        nextSelection: new Selection(
          startLine + 1,
          targetIndent.length + 1,
          startLine + 1,
          targetIndent.length + 1,
        ),
      };
    }

    // "advanced" / "full" indentationRules evaluation
    const rules = config.indentationRules;
    const shouldIncrease = rules
      ? testRegex(rules.increaseIndentPattern, beforeText) ||
        (rules.indentNextLinePattern !== undefined &&
          testRegex(rules.indentNextLinePattern, beforeText))
      : endsWithOpeningBracket(beforeText, config);

    let targetIndent: string;
    if (shouldIncrease) {
      targetIndent = indentString(baseIndent, options);
    } else if (
      rules?.indentNextLinePattern &&
      startLine > 1 &&
      testRegex(rules.indentNextLinePattern, previousLineText) &&
      !testRegex(rules.increaseIndentPattern, previousLineText)
    ) {
      targetIndent = getLeadingWhitespace(previousLineText);
    } else {
      targetIndent = baseIndent;
    }

    return {
      edits: [{ range, text: eol + targetIndent }],
      nextSelection: new Selection(
        startLine + 1,
        targetIndent.length + 1,
        startLine + 1,
        targetIndent.length + 1,
      ),
    };
  }

  /**
   * Computes an indentation outdent edit when typing a closing bracket or
   * keyword matching `decreaseIndentPattern` on an indentation-only prefix.
   *
   * Supports both pre-insert (cursor at end of whitespace-only prefix) and
   * post-insert (cursor immediately after the just-typed character) invocation.
   */
  computeElectricOutdent(
    model: ITextModel,
    position: IPosition,
    typedChar: string,
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
  ): IIdentifiedSingleEditOperation | null {
    if (
      typedChar.length === 0 ||
      options.autoIndent === "none" ||
      options.autoIndent === "keep"
    ) {
      return null;
    }

    const pos = model.validatePosition(position);
    const lineContent = model.getLineContent(pos.lineNumber);
    const leadingWs = getLeadingWhitespace(lineContent);
    if (leadingWs.length === 0) {
      return null;
    }

    const beforeCursor = lineContent.slice(0, pos.column - 1);
    const afterCursor = lineContent.slice(pos.column - 1);
    if (afterCursor.trim().length > 0) {
      return null;
    }

    let candidateLine: string | null = null;
    let isWhitespacePrefix = false;

    if (beforeCursor === leadingWs) {
      candidateLine = beforeCursor + typedChar;
      isWhitespacePrefix = true;
    } else if (beforeCursor.endsWith(typedChar)) {
      const prefixBeforeTyped = beforeCursor.slice(
        0,
        beforeCursor.length - typedChar.length,
      );
      isWhitespacePrefix = prefixBeforeTyped === leadingWs;
      candidateLine = beforeCursor;
    }

    if (candidateLine === null) {
      return null;
    }

    const closingBrackets = getValidBracketPairs(config.brackets).map(
      (pair) => pair[1],
    );
    const isClosingBracket = closingBrackets.includes(typedChar);
    const matchesDecreaseRule =
      (options.autoIndent === "advanced" || options.autoIndent === "full") &&
      config.indentationRules !== undefined &&
      testRegex(config.indentationRules.decreaseIndentPattern, candidateLine);

    const shouldOutdent =
      matchesDecreaseRule || (isClosingBracket && isWhitespacePrefix);
    if (!shouldOutdent) {
      return null;
    }

    const matchedOpenIndent = isClosingBracket
      ? findMatchingOpeningBracketIndent(
          model,
          pos.lineNumber,
          typedChar,
          config,
        )
      : null;
    const targetIndent =
      matchedOpenIndent !== null
        ? matchedOpenIndent
        : outdentString(leadingWs, options);

    if (targetIndent === leadingWs) {
      return null;
    }

    return {
      range: new Range(pos.lineNumber, 1, pos.lineNumber, leadingWs.length + 1),
      text: targetIndent,
    };
  }

  /**
   * Computes minimal leading-whitespace replacement edits to re-indent lines in
   * `[startLine, endLine]` according to `config` and `options`.
   */
  reindentLines(
    model: ITextModel,
    startLine: number,
    endLine: number,
    config: LanguageConfiguration,
    options: ComputedEditorOptions,
  ): readonly IIdentifiedSingleEditOperation[] {
    const lineCount = model.getLineCount();
    const clampedStart = Math.max(1, Math.floor(startLine));
    const clampedEnd = Math.min(lineCount, Math.floor(endLine));
    if (options.autoIndent === "none" || clampedStart > clampedEnd) {
      return [];
    }

    const rules = config.indentationRules;
    const useRules =
      rules !== undefined &&
      (options.autoIndent === "advanced" || options.autoIndent === "full");

    let expectedIndent = "";
    let indentNextLineActive = false;

    for (let prev = clampedStart - 1; prev >= 1; prev--) {
      const prevContent = model.getLineContent(prev);
      if (prevContent.trim().length === 0) {
        continue;
      }
      if (
        useRules &&
        rules.unIndentedLinePattern &&
        testRegex(rules.unIndentedLinePattern, prevContent)
      ) {
        continue;
      }
      const prevIndent = getLeadingWhitespace(prevContent);
      const prevIncreases = useRules
        ? testRegex(rules.increaseIndentPattern, prevContent)
        : options.autoIndent !== "keep" &&
          endsWithOpeningBracket(prevContent, config);
      if (prevIncreases) {
        expectedIndent = indentString(prevIndent, options);
      } else {
        expectedIndent = prevIndent;
        indentNextLineActive = Boolean(
          useRules &&
          rules.indentNextLinePattern &&
          testRegex(rules.indentNextLinePattern, prevContent),
        );
      }
      break;
    }

    const edits: IIdentifiedSingleEditOperation[] = [];
    for (let line = clampedStart; line <= clampedEnd; line++) {
      const content = model.getLineContent(line);
      if (content.trim().length === 0) {
        continue;
      }
      if (
        useRules &&
        rules.unIndentedLinePattern &&
        testRegex(rules.unIndentedLinePattern, content)
      ) {
        continue;
      }

      const decreases = useRules
        ? testRegex(rules.decreaseIndentPattern, content)
        : options.autoIndent !== "keep" &&
          startsWithClosingBracket(content, config);

      let lineIndent: string;
      if (decreases) {
        lineIndent = outdentString(expectedIndent, options);
        expectedIndent = lineIndent;
      } else {
        lineIndent = indentNextLineActive
          ? indentString(expectedIndent, options)
          : expectedIndent;
      }

      const currentLeading = getLeadingWhitespace(content);
      if (lineIndent !== currentLeading) {
        edits.push({
          range: new Range(line, 1, line, currentLeading.length + 1),
          text: lineIndent,
        });
      }

      const increases = useRules
        ? testRegex(rules.increaseIndentPattern, content)
        : options.autoIndent !== "keep" &&
          endsWithOpeningBracket(content, config);

      if (increases) {
        expectedIndent = indentString(lineIndent, options);
        indentNextLineActive = false;
      } else if (
        useRules &&
        rules.indentNextLinePattern &&
        testRegex(rules.indentNextLinePattern, content)
      ) {
        indentNextLineActive = true;
      } else {
        indentNextLineActive = false;
      }
    }

    return edits;
  }

  /**
   * Invokes a {@link DocumentFormattingEditProvider} and applies returned edits
   * to `model` as an undoable edit group. Returns `true` if edits were applied.
   */
  async applyDocumentFormatting(
    model: ITextModel,
    provider: DocumentFormattingEditProvider,
    options: FormattingOptions,
    token?: CancellationToken,
  ): Promise<boolean> {
    const effectiveToken = token ?? NEVER_CANCELLED_TOKEN;
    if (effectiveToken.isCancellationRequested || model.isDisposed()) {
      return false;
    }
    const edits = await provider.provideDocumentFormattingEdits(
      model,
      options,
      effectiveToken,
    );
    if (
      effectiveToken.isCancellationRequested ||
      model.isDisposed() ||
      !edits ||
      edits.length === 0
    ) {
      return false;
    }
    model.pushEditOperations(null, toEditOperations(edits), null);
    model.pushStackElement();
    return true;
  }

  /**
   * Invokes a {@link DocumentRangeFormattingEditProvider} for `range` and
   * applies returned edits to `model` as an undoable edit group. Returns `true`
   * if edits were applied.
   */
  async applyRangeFormatting(
    model: ITextModel,
    range: Range,
    provider: DocumentRangeFormattingEditProvider,
    options: FormattingOptions,
    token?: CancellationToken,
  ): Promise<boolean> {
    const effectiveToken = token ?? NEVER_CANCELLED_TOKEN;
    if (effectiveToken.isCancellationRequested || model.isDisposed()) {
      return false;
    }
    const validRange = model.validateRange(range);
    const edits = await provider.provideDocumentRangeFormattingEdits(
      model,
      validRange,
      options,
      effectiveToken,
    );
    if (
      effectiveToken.isCancellationRequested ||
      model.isDisposed() ||
      !edits ||
      edits.length === 0
    ) {
      return false;
    }
    model.pushEditOperations(null, toEditOperations(edits), null);
    model.pushStackElement();
    return true;
  }

  /**
   * Invokes an {@link OnTypeFormattingEditProvider} when `ch` is listed in
   * `provider.autoFormatTriggerCharacters` and applies returned edits to `model`.
   * Returns `true` if edits were applied.
   */
  async applyOnTypeFormatting(
    model: ITextModel,
    position: Position,
    ch: string,
    provider: OnTypeFormattingEditProvider,
    options: FormattingOptions,
    token?: CancellationToken,
  ): Promise<boolean> {
    const effectiveToken = token ?? NEVER_CANCELLED_TOKEN;
    if (
      !provider.autoFormatTriggerCharacters.includes(ch) ||
      effectiveToken.isCancellationRequested ||
      model.isDisposed()
    ) {
      return false;
    }
    const validPosition = model.validatePosition(position);
    const edits = await provider.provideOnTypeFormattingEdits(
      model,
      validPosition,
      ch,
      options,
      effectiveToken,
    );
    if (
      effectiveToken.isCancellationRequested ||
      model.isDisposed() ||
      !edits ||
      edits.length === 0
    ) {
      return false;
    }
    model.pushEditOperations(null, toEditOperations(edits), null);
    return true;
  }
}
