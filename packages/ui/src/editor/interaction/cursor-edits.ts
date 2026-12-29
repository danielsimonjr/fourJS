/**
 * Pure edit-operation builders for typing, deletion, line manipulation,
 * indentation, commenting, joining, sorting, whitespace trimming,
 * transposition, and case transformation in the `@fourjs/ui` code editor.
 */

import {
  Position,
  Range,
  Selection,
  SelectionDirection,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type {
  IIdentifiedSingleEditOperation,
  IValidEditOperation,
} from "../model/uri-events.js";

import {
  CHAR_SPACE,
  CHAR_TAB,
  clampColumnAfterEdit,
  collectUniqueCoveredLines,
  findWordLeft,
  findWordRight,
  getLeadingWhitespace,
  getWordRangeAtPosition,
  mergeDeleteRanges,
  mergeLineBlocks,
  nextGraphemeColumn,
  prevGraphemeColumn,
  selectionCoveredLines,
  snapToGraphemeBoundary,
  spacesToNextTabStop,
  toTitleCase,
  validateCursorSelection,
  type CursorEntry,
  type LineBlock,
  type MergedDeletePlan,
} from "./cursor-helpers.js";

/**
 * Planned model edit batch paired with its post-edit selection computer.
 */
export interface CursorEditPlan {
  readonly operations: readonly IIdentifiedSingleEditOperation[];
  readonly computeSelections: (
    inverseEdits: readonly IValidEditOperation[],
  ) => readonly Selection[];
}

function collapseToInverseEnds(
  inverseEdits: readonly IValidEditOperation[],
): readonly Selection[] {
  return inverseEdits.map((inv) => {
    const end = inv.range.getEndPosition();
    return Selection.fromPositions(end, end);
  });
}

function filterNonOverlappingPlans<T extends { readonly cursorIndex: number }>(
  plans: readonly T[],
  getRange: (plan: T) => Range,
): T[] {
  const sortedByRange = [...plans].sort((a, b) =>
    Range.compareRangesUsingStarts(getRange(a), getRange(b)),
  );
  const nonOverlapping: T[] = [];
  for (const plan of sortedByRange) {
    const prev = nonOverlapping[nonOverlapping.length - 1];
    if (
      prev !== undefined &&
      Position.compare(
        getRange(plan).getStartPosition(),
        getRange(prev).getEndPosition(),
      ) < 0
    ) {
      continue;
    }
    nonOverlapping.push(plan);
  }
  nonOverlapping.sort((a, b) => a.cursorIndex - b.cursorIndex);
  return nonOverlapping;
}

/** Builds edit operations for typing `text` at every cursor. */
export function buildTypeEdit(
  cursors: readonly CursorEntry[],
  text: string,
): CursorEditPlan | null {
  if (text.length === 0 && cursors.every((c) => c.selection.isEmpty())) {
    return null;
  }
  const operations: IIdentifiedSingleEditOperation[] = cursors.map((c) => ({
    range: c.selection,
    text,
  }));
  return { operations, computeSelections: collapseToInverseEnds };
}

/** Builds edit operations for inserting an indented newline at every cursor. */
export function buildEnterEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  indentText?: string,
): CursorEditPlan {
  const eol = model.getEOL();
  const operations: IIdentifiedSingleEditOperation[] = cursors.map(
    ({ selection: sel }) => {
      const indent =
        indentText !== undefined
          ? indentText
          : getLeadingWhitespace(
              model.getLineContent(sel.startLineNumber),
              sel.startColumn - 1,
            );
      return {
        range: sel,
        text: eol + indent,
      };
    },
  );
  return { operations, computeSelections: collapseToInverseEnds };
}

/** Builds edit operations for inserting spaces or tabs at single-line cursors. */
export function buildTabEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  insertSpaces: boolean,
  tabSize: number,
): CursorEditPlan {
  const operations: IIdentifiedSingleEditOperation[] = cursors.map(
    ({ selection: sel }) => {
      const text = insertSpaces
        ? " ".repeat(
            spacesToNextTabStop(
              model.getLineContent(sel.startLineNumber),
              sel.startColumn,
              tabSize,
            ),
          )
        : "\t";
      return { range: sel, text };
    },
  );
  return { operations, computeSelections: collapseToInverseEnds };
}

/** Builds a merged deletion plan for grapheme-safe Backspace at every cursor. */
export function buildDeleteLeftPlan(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): MergedDeletePlan | null {
  const deleteRanges: Range[] = cursors.map(({ selection: sel }) => {
    if (!sel.isEmpty()) {
      return Range.lift(sel);
    }
    const pos = sel.getPosition();
    if (pos.column > 1) {
      const line = model.getLineContent(pos.lineNumber);
      const prevCol = prevGraphemeColumn(line, pos.column);
      return new Range(pos.lineNumber, prevCol, pos.lineNumber, pos.column);
    }
    if (pos.lineNumber > 1) {
      const prevLine = pos.lineNumber - 1;
      return new Range(
        prevLine,
        model.getLineMaxColumn(prevLine),
        pos.lineNumber,
        1,
      );
    }
    return new Range(1, 1, 1, 1);
  });
  return deleteRanges.every((r) => r.isEmpty())
    ? null
    : mergeDeleteRanges(deleteRanges);
}

/** Builds a merged deletion plan for grapheme-safe forward Delete at every cursor. */
export function buildDeleteRightPlan(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): MergedDeletePlan | null {
  const lineCount = model.getLineCount();
  const deleteRanges: Range[] = cursors.map(({ selection: sel }) => {
    if (!sel.isEmpty()) {
      return Range.lift(sel);
    }
    const pos = sel.getPosition();
    const line = model.getLineContent(pos.lineNumber);
    if (pos.column <= line.length) {
      const nextCol = nextGraphemeColumn(line, pos.column);
      return new Range(pos.lineNumber, pos.column, pos.lineNumber, nextCol);
    }
    if (pos.lineNumber < lineCount) {
      return new Range(pos.lineNumber, pos.column, pos.lineNumber + 1, 1);
    }
    return new Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column);
  });
  return deleteRanges.every((r) => r.isEmpty())
    ? null
    : mergeDeleteRanges(deleteRanges);
}

/** Builds a merged deletion plan for deleting left to the previous word boundary. */
export function buildDeleteWordLeftPlan(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  wordSeparatorSet: ReadonlySet<string>,
): MergedDeletePlan | null {
  const deleteRanges: Range[] = cursors.map(({ selection: sel }) => {
    if (!sel.isEmpty()) {
      return Range.lift(sel);
    }
    const pos = sel.getPosition();
    const target = findWordLeft(model, pos, wordSeparatorSet);
    return Range.fromPositions(target, pos);
  });
  return deleteRanges.every((r) => r.isEmpty())
    ? null
    : mergeDeleteRanges(deleteRanges);
}

/** Builds a merged deletion plan for deleting right to the next word boundary. */
export function buildDeleteWordRightPlan(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  wordSeparatorSet: ReadonlySet<string>,
): MergedDeletePlan | null {
  const deleteRanges: Range[] = cursors.map(({ selection: sel }) => {
    if (!sel.isEmpty()) {
      return Range.lift(sel);
    }
    const pos = sel.getPosition();
    const target = findWordRight(model, pos, wordSeparatorSet);
    return Range.fromPositions(pos, target);
  });
  return deleteRanges.every((r) => r.isEmpty())
    ? null
    : mergeDeleteRanges(deleteRanges);
}

/** Builds edit operations to delete all lines covered by the current cursor(s). */
export function buildDeleteLinesEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): CursorEditPlan {
  const lineCount = model.getLineCount();
  const rawBlocks = cursors.map((c) => selectionCoveredLines(c.selection));
  const blocks = mergeLineBlocks(rawBlocks, true);

  const operations: IIdentifiedSingleEditOperation[] = blocks.map((block) => {
    if (block.startLine === 1 && block.endLine === lineCount) {
      return { range: model.getFullModelRange(), text: "" };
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
        model.getLineMaxColumn(prevLine),
        block.endLine,
        model.getLineMaxColumn(block.endLine),
      ),
      text: "",
    };
  });

  const cursorSnapshots = cursors.map((c) => ({
    line: selectionCoveredLines(c.selection).startLine,
    column: c.selection.positionColumn,
  }));

  return {
    operations,
    computeSelections: () => {
      const newLineCount = model.getLineCount();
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
        const content = model.getLineContent(targetLine);
        const targetCol = snapToGraphemeBoundary(content, snap.column);
        return new Selection(targetLine, targetCol, targetLine, targetCol);
      });
    },
  };
}

/** Builds edit operations to duplicate covered lines `"up"` or `"down"`. */
export function buildDuplicateLinesEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  direction: "up" | "down",
): CursorEditPlan {
  const eol = model.getEOL();
  const rawBlocks = cursors.map((c) => selectionCoveredLines(c.selection));
  const blocks = mergeLineBlocks(rawBlocks, false);

  const operations: IIdentifiedSingleEditOperation[] = blocks.map((block) => {
    const endMaxCol = model.getLineMaxColumn(block.endLine);
    const text = model.getValueInRange(
      new Range(block.startLine, 1, block.endLine, endMaxCol),
    );
    return {
      range: new Range(block.endLine, endMaxCol, block.endLine, endMaxCol),
      text: eol + text,
    };
  });

  const snapshots = cursors.map((c) => ({
    selection: c.selection,
    block: selectionCoveredLines(c.selection),
  }));

  return {
    operations,
    computeSelections: () =>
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
  };
}

/** Builds edit operations to move covered lines one line `"up"` or `"down"`. */
export function buildMoveLinesEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  direction: "up" | "down",
): CursorEditPlan | null {
  const lineCount = model.getLineCount();
  const eol = model.getEOL();
  const rawBlocks = cursors.map((c) => selectionCoveredLines(c.selection));
  const blocks = mergeLineBlocks(rawBlocks, true);

  const movableBlocks = blocks.filter((b) =>
    direction === "up" ? b.startLine > 1 : b.endLine < lineCount,
  );
  if (movableBlocks.length === 0) {
    return null;
  }

  const operations: IIdentifiedSingleEditOperation[] = movableBlocks.map(
    (block) => {
      const blockEndMaxCol = model.getLineMaxColumn(block.endLine);
      const blockText = model.getValueInRange(
        new Range(block.startLine, 1, block.endLine, blockEndMaxCol),
      );
      if (direction === "up") {
        const aboveLine = block.startLine - 1;
        const aboveText = model.getLineContent(aboveLine);
        return {
          range: new Range(aboveLine, 1, block.endLine, blockEndMaxCol),
          text: blockText + eol + aboveText,
        };
      }
      const belowLine = block.endLine + 1;
      const belowText = model.getLineContent(belowLine);
      return {
        range: new Range(
          block.startLine,
          1,
          belowLine,
          model.getLineMaxColumn(belowLine),
        ),
        text: belowText + eol + blockText,
      };
    },
  );

  const delta = direction === "up" ? -1 : 1;
  const snapshots = cursors.map((c) => ({
    selection: c.selection,
    block: selectionCoveredLines(c.selection),
  }));

  return {
    operations,
    computeSelections: () =>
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
  };
}

/** Builds edit operations to insert a new indented line above each cursor line. */
export function buildInsertLineAboveEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): CursorEditPlan {
  const eol = model.getEOL();
  const uniqueLines: number[] = [];
  const seen = new Set<number>();
  for (const entry of cursors) {
    const line = entry.selection.startLineNumber;
    if (!seen.has(line)) {
      seen.add(line);
      uniqueLines.push(line);
    }
  }

  const indents = uniqueLines.map((line) =>
    getLeadingWhitespace(model.getLineContent(line)),
  );
  const operations: IIdentifiedSingleEditOperation[] = uniqueLines.map(
    (line, idx) => ({
      range: new Range(line, 1, line, 1),
      text: indents[idx] + eol,
    }),
  );

  return {
    operations,
    computeSelections: (inverseEdits) =>
      inverseEdits.map((inv, idx) => {
        const targetLine = inv.range.startLineNumber;
        const targetCol = indents[idx].length + 1;
        return new Selection(targetLine, targetCol, targetLine, targetCol);
      }),
  };
}

/** Builds edit operations to insert a new indented line below each cursor line. */
export function buildInsertLineBelowEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): CursorEditPlan {
  const eol = model.getEOL();
  const uniqueLines: number[] = [];
  const seen = new Set<number>();
  for (const entry of cursors) {
    const line = entry.selection.endLineNumber;
    if (!seen.has(line)) {
      seen.add(line);
      uniqueLines.push(line);
    }
  }

  const operations: IIdentifiedSingleEditOperation[] = uniqueLines.map(
    (line) => {
      const content = model.getLineContent(line);
      const indent = getLeadingWhitespace(content);
      const maxCol = content.length + 1;
      return {
        range: new Range(line, maxCol, line, maxCol),
        text: eol + indent,
      };
    },
  );

  return { operations, computeSelections: collapseToInverseEnds };
}

/** Builds edit operations to indent every spanned line by one indentation stop. */
export function buildIndentLinesEdit(
  cursors: readonly CursorEntry[],
  insertSpaces: boolean,
  tabSize: number,
): CursorEditPlan {
  const targetLines = collectUniqueCoveredLines(cursors);
  const indentStr = insertSpaces ? " ".repeat(tabSize) : "\t";
  const addLen = indentStr.length;

  const indentedSet = new Set<number>(targetLines);
  const operations: IIdentifiedSingleEditOperation[] = targetLines.map(
    (line) => ({
      range: new Range(line, 1, line, 1),
      text: indentStr,
    }),
  );

  const beforeSelections = cursors.map((c) => c.selection);
  return {
    operations,
    computeSelections: () =>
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
  };
}

/** Builds edit operations to outdent every spanned line by up to one tab stop. */
export function buildOutdentLinesEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  tabSize: number,
): CursorEditPlan | null {
  const targetLines = collectUniqueCoveredLines(cursors);
  const operations: IIdentifiedSingleEditOperation[] = [];
  const removedByLine = new Map<number, number>();

  for (const line of targetLines) {
    const content = model.getLineContent(line);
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
    return null;
  }

  const beforeSelections = cursors.map((c) => c.selection);
  return {
    operations,
    computeSelections: () =>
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
  };
}

/** Builds edit operations to toggle single-line comments across spanned lines. */
export function buildToggleLineCommentEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  lineCommentToken: string,
): CursorEditPlan | null {
  const token = lineCommentToken.trim();
  if (token.length === 0) return null;

  const targetLines = collectUniqueCoveredLines(cursors);
  const nonEmptyLines = targetLines.filter(
    (line) => model.getLineFirstNonWhitespaceColumn(line) > 0,
  );
  const linesToInspect = nonEmptyLines.length > 0 ? nonEmptyLines : targetLines;

  const allCommented =
    nonEmptyLines.length > 0 &&
    linesToInspect.every((line) => {
      const content = model.getLineContent(line);
      const firstNonWs = model.getLineFirstNonWhitespaceColumn(line);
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
      const firstNonWs = model.getLineFirstNonWhitespaceColumn(line);
      if (firstNonWs === 0) {
        continue;
      }
      const content = model.getLineContent(line);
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
      const firstNonWs = model.getLineFirstNonWhitespaceColumn(line);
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
      const maxCol = model.getLineMaxColumn(line);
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

  const beforeSelections = cursors.map((c) => c.selection);
  return {
    operations,
    computeSelections: () =>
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
  };
}

/** Builds edit operations to toggle block comments around each cursor selection. */
export function buildToggleBlockCommentEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  openToken: string,
  closeToken: string,
): CursorEditPlan | null {
  if (openToken.length === 0 || closeToken.length === 0) return null;

  const openWithSpace = /\s$/.test(openToken) ? openToken : `${openToken} `;
  const closeWithSpace = /^\s/.test(closeToken) ? closeToken : ` ${closeToken}`;

  interface BlockPlan {
    readonly op: IIdentifiedSingleEditOperation;
    readonly cursorIndex: number;
    readonly isCollapsedInsert: boolean;
    readonly collapsedOffset: number;
    readonly direction: SelectionDirection;
  }

  const plans: BlockPlan[] = [];
  for (let i = 0; i < cursors.length; i++) {
    const sel = cursors[i].selection;
    const selectedText = model.getValueInRange(sel);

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
    const startLineContent = model.getLineContent(sel.startLineNumber);
    const endLineContent = model.getLineContent(sel.endLineNumber);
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

  const nonOverlapping = filterNonOverlappingPlans(plans, (p) =>
    Range.lift(p.op.range),
  );
  const operations = nonOverlapping.map((p) => p.op);

  return {
    operations,
    computeSelections: (inverseEdits) =>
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
  };
}

/** Builds edit operations to join selected lines (or current and next line). */
export function buildJoinLinesEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): CursorEditPlan | null {
  const lineCount = model.getLineCount();

  const rawBlocks: LineBlock[] = [];
  for (const { selection: sel } of cursors) {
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
    return null;
  }

  const blocks = mergeLineBlocks(rawBlocks, false);
  const primaryStartLine = cursors[0].selection.startLineNumber;
  const primaryBlockIdx = blocks.findIndex(
    (b) => primaryStartLine >= b.startLine && primaryStartLine <= b.endLine,
  );

  const operations: IIdentifiedSingleEditOperation[] = [];
  const joinColumns: number[] = [];

  for (const block of blocks) {
    const firstLine = model.getLineContent(block.startLine);
    let joined = firstLine.replace(/[ \t]+$/, "");
    let lastJoinCol = joined.length + 1;

    for (let line = block.startLine + 1; line <= block.endLine; line++) {
      const nextLine = model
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
        model.getLineMaxColumn(block.endLine),
      ),
      text: joined,
    });
    joinColumns.push(lastJoinCol);
  }

  return {
    operations,
    computeSelections: (inverseEdits) => {
      const selections = inverseEdits.map((inv, idx) => {
        const targetLine = inv.range.startLineNumber;
        const targetCol = Math.min(
          joinColumns[idx],
          model.getLineMaxColumn(targetLine),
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
  };
}

/** Builds edit operations to lexicographically sort selected lines or the document. */
export function buildSortLinesEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  descending: boolean,
): CursorEditPlan | null {
  const lineCount = model.getLineCount();
  const eol = model.getEOL();

  const multiLineBlocks: LineBlock[] = [];
  for (const { selection: sel } of cursors) {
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
    return null;
  }

  const operations: IIdentifiedSingleEditOperation[] = [];
  for (const block of blocks) {
    const lines: string[] = [];
    for (let line = block.startLine; line <= block.endLine; line++) {
      lines.push(model.getLineContent(line));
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
        model.getLineMaxColumn(block.endLine),
      ),
      text: sorted.join(eol),
    });
  }

  if (operations.length === 0) {
    return null;
  }

  const beforeSelections = cursors.map((c) => c.selection);
  return {
    operations,
    computeSelections: () =>
      beforeSelections.map((sel) => validateCursorSelection(model, sel)),
  };
}

/** Builds edit operations to trim trailing whitespace from every line in `model`. */
export function buildTrimTrailingWhitespaceEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): CursorEditPlan | null {
  const lineCount = model.getLineCount();
  const operations: IIdentifiedSingleEditOperation[] = [];

  for (let line = 1; line <= lineCount; line++) {
    const len = model.getLineLength(line);
    if (len === 0) {
      continue;
    }
    const lastNonWs = model.getLineLastNonWhitespaceColumn(line);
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
    return null;
  }

  const beforeSelections = cursors.map((c) => c.selection);
  return {
    operations,
    computeSelections: () =>
      beforeSelections.map((sel) => validateCursorSelection(model, sel)),
  };
}

/** Builds edit operations to transpose surrounding grapheme clusters at collapsed cursors. */
export function buildTransposeEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
): CursorEditPlan | null {
  interface TransposePlan {
    readonly op: IIdentifiedSingleEditOperation;
    readonly cursorIndex: number;
  }

  const plans: TransposePlan[] = [];
  for (let i = 0; i < cursors.length; i++) {
    const sel = cursors[i].selection;
    if (!sel.isEmpty()) {
      continue;
    }
    const pos = sel.getPosition();
    const line = model.getLineContent(pos.lineNumber);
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
    return null;
  }

  const nonOverlapping = filterNonOverlappingPlans(plans, (p) =>
    Range.lift(p.op.range),
  );
  const operations = nonOverlapping.map((p) => p.op);
  const beforeSelections = cursors.map((c) => c.selection);
  const planByCursor = new Map<number, number>();
  nonOverlapping.forEach((p, idx) => {
    planByCursor.set(p.cursorIndex, idx);
  });

  return {
    operations,
    computeSelections: (inverseEdits) =>
      beforeSelections.map((sel, cursorIdx) => {
        const opIdx = planByCursor.get(cursorIdx);
        if (opIdx === undefined) {
          return validateCursorSelection(model, sel);
        }
        const end = inverseEdits[opIdx].range.getEndPosition();
        return Selection.fromPositions(end, end);
      }),
  };
}

/** Builds edit operations to transform case (`upper`, `lower`, `title`) on selections or words. */
export function buildTransformCaseEdit(
  model: ITextModel,
  cursors: readonly CursorEntry[],
  mode: "upper" | "lower" | "title",
  wordSeparatorSet: ReadonlySet<string>,
): CursorEditPlan | null {
  interface CasePlan {
    readonly range: Range;
    readonly transformed: string;
    readonly cursorIndex: number;
    readonly wasEmpty: boolean;
    readonly originalSelection: Selection;
  }

  const rawPlans: CasePlan[] = [];
  for (let i = 0; i < cursors.length; i++) {
    const sel = cursors[i].selection;
    const wasEmpty = sel.isEmpty();
    const targetRange = wasEmpty
      ? getWordRangeAtPosition(model, sel.getPosition(), wordSeparatorSet)
      : Range.lift(sel);
    if (targetRange === null) {
      continue;
    }
    const text = model.getValueInRange(targetRange);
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
    return null;
  }

  const deduped = filterNonOverlappingPlans(rawPlans, (p) => p.range);
  const operations: IIdentifiedSingleEditOperation[] = deduped.map((p) => ({
    range: p.range,
    text: p.transformed,
  }));

  const beforeSelections = cursors.map((c) => c.selection);
  const planByCursor = new Map<
    number,
    { readonly opIdx: number; readonly plan: CasePlan }
  >();
  deduped.forEach((plan, opIdx) => {
    planByCursor.set(plan.cursorIndex, { opIdx, plan });
  });

  return {
    operations,
    computeSelections: (inverseEdits) =>
      beforeSelections.map((sel, cursorIdx) => {
        const entry = planByCursor.get(cursorIdx);
        if (entry === undefined || entry.plan.wasEmpty) {
          return validateCursorSelection(model, sel);
        }
        return Selection.fromRange(
          inverseEdits[entry.opIdx].range,
          entry.plan.originalSelection.getDirection(),
        );
      }),
  };
}
