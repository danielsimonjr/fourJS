/**
 * Bracket matching, jump-to-matching-bracket, rainbow bracket pair
 * colorization, and multi-line bracket pair guide computation for the
 * `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Public API shapes and
 * bracket matching/colorization semantics are compatible with the MIT-licensed
 * Monaco Editor / VS Code editor architecture.
 */

import { Position, Range, type IPosition } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  buildBracketMatchers,
  getValidBracketPairs,
  scanLineBrackets,
  type BracketColorizationOptions,
  type BracketGuideRange,
  type BracketMatchResult,
  type BracketMatcher,
  type BracketTokenScopeChecker,
  type CharacterPair,
  type ColorizedBracketToken,
  type LanguageConfiguration,
  type ScannedBracketToken,
} from "./language-config.js";

/** Default cyclic color pool size for bracket pair colorization and guides. */
const DEFAULT_BRACKET_COLOR_POOL_SIZE = 6;

interface MatchedBracketPair {
  readonly openRange: Range;
  readonly closeRange: Range;
  readonly openBracket: string;
  readonly closeBracket: string;
  readonly depth: number;
  readonly colorIndex: number;
}

function tokenToRange(token: ScannedBracketToken): Range {
  return new Range(
    token.lineNumber,
    token.startColumn,
    token.lineNumber,
    token.endColumn,
  );
}

function scanMatchedPairs(
  model: ITextModel,
  pairs: readonly CharacterPair[],
  matchers: readonly BracketMatcher[],
  scopeChecker?: BracketTokenScopeChecker,
): MatchedBracketPair[] {
  const lineCount = model.getLineCount();
  const stack: Array<{
    readonly token: ScannedBracketToken;
    readonly depth: number;
  }> = [];
  const matchedPairs: MatchedBracketPair[] = [];

  for (let line = 1; line <= lineCount; line++) {
    const tokens = scanLineBrackets(
      line,
      model.getLineContent(line),
      matchers,
      scopeChecker,
    );
    for (const token of tokens) {
      if (token.isOpen) {
        stack.push({ token, depth: stack.length });
      } else {
        let matchIndex = -1;
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].token.pairIndex === token.pairIndex) {
            matchIndex = i;
            break;
          }
        }
        if (matchIndex !== -1) {
          const openEntry = stack[matchIndex];
          stack.length = matchIndex;
          const pair = pairs[token.pairIndex];
          matchedPairs.push({
            openRange: tokenToRange(openEntry.token),
            closeRange: tokenToRange(token),
            openBracket: pair[0],
            closeBracket: pair[1],
            depth: openEntry.depth,
            colorIndex: openEntry.depth % DEFAULT_BRACKET_COLOR_POOL_SIZE,
          });
        }
      }
    }
  }
  return matchedPairs;
}

function findPartnerForToken(
  model: ITextModel,
  seed: ScannedBracketToken,
  pairs: readonly CharacterPair[],
  matchers: readonly BracketMatcher[],
  scopeChecker?: BracketTokenScopeChecker,
): BracketMatchResult | null {
  const pair = pairs[seed.pairIndex];
  const lineCount = model.getLineCount();

  if (seed.isOpen) {
    let depth = 1;
    for (let line = seed.lineNumber; line <= lineCount; line++) {
      const tokens = scanLineBrackets(
        line,
        model.getLineContent(line),
        matchers,
        scopeChecker,
      );
      for (const token of tokens) {
        if (line === seed.lineNumber && token.startColumn < seed.endColumn) {
          continue;
        }
        if (token.pairIndex !== seed.pairIndex) {
          continue;
        }
        if (token.isOpen) {
          depth++;
        } else {
          depth--;
          if (depth === 0) {
            return {
              openRange: tokenToRange(seed),
              closeRange: tokenToRange(token),
              openBracket: pair[0],
              closeBracket: pair[1],
            };
          }
        }
      }
    }
    return null;
  }

  let depth = 1;
  for (let line = seed.lineNumber; line >= 1; line--) {
    const tokens = scanLineBrackets(
      line,
      model.getLineContent(line),
      matchers,
      scopeChecker,
    );
    for (let i = tokens.length - 1; i >= 0; i--) {
      const token = tokens[i];
      if (line === seed.lineNumber && token.endColumn > seed.startColumn) {
        continue;
      }
      if (token.pairIndex !== seed.pairIndex) {
        continue;
      }
      if (!token.isOpen) {
        depth++;
      } else {
        depth--;
        if (depth === 0) {
          return {
            openRange: tokenToRange(token),
            closeRange: tokenToRange(seed),
            openBracket: pair[0],
            closeBracket: pair[1],
          };
        }
      }
    }
  }
  return null;
}

/**
 * Stateless controller providing bracket matching, jump-to-matching-bracket,
 * rainbow bracket pair colorization, and multi-line bracket pair guide
 * computation.
 */
export class BracketController {
  /**
   * Finds the matching bracket pair for `position` under `config`.
   *
   * Inspects any bracket starting at the cursor and immediately preceding the
   * cursor. When `mode === "always"` and no bracket is adjacent to `position`,
   * locates the innermost enclosing bracket pair. Returns `null` when
   * `mode === "never"` or no match exists.
   */
  findMatchingBracket(
    model: ITextModel,
    position: IPosition,
    config: LanguageConfiguration,
    scopeChecker?: BracketTokenScopeChecker,
    mode: "never" | "near" | "always" = "always",
  ): BracketMatchResult | null {
    if (mode === "never") {
      return null;
    }
    const pairs = getValidBracketPairs(config.brackets);
    if (pairs.length === 0) {
      return null;
    }

    const pos = model.validatePosition(position);
    const matchers = buildBracketMatchers(pairs);
    const lineTokens = scanLineBrackets(
      pos.lineNumber,
      model.getLineContent(pos.lineNumber),
      matchers,
      scopeChecker,
    );

    const atCursor = lineTokens.find(
      (token) =>
        pos.column >= token.startColumn && pos.column < token.endColumn,
    );
    if (atCursor) {
      const matched = findPartnerForToken(
        model,
        atCursor,
        pairs,
        matchers,
        scopeChecker,
      );
      if (matched) {
        return matched;
      }
    }

    const beforeCursor = lineTokens.find(
      (token) => token.endColumn === pos.column,
    );
    if (beforeCursor) {
      const matched = findPartnerForToken(
        model,
        beforeCursor,
        pairs,
        matchers,
        scopeChecker,
      );
      if (matched) {
        return matched;
      }
    }

    if (mode === "near") {
      return null;
    }

    const matchedPairs = scanMatchedPairs(model, pairs, matchers, scopeChecker);
    let innermost: MatchedBracketPair | null = null;
    for (const pair of matchedPairs) {
      const encloses =
        Position.isBeforeOrEqual(pair.openRange.getEndPosition(), pos) &&
        Position.isBeforeOrEqual(pos, pair.closeRange.getStartPosition());
      if (!encloses) {
        continue;
      }
      if (
        innermost === null ||
        Position.compare(
          pair.openRange.getStartPosition(),
          innermost.openRange.getStartPosition(),
        ) > 0
      ) {
        innermost = pair;
      }
    }

    if (!innermost) {
      return null;
    }
    return {
      openRange: innermost.openRange,
      closeRange: innermost.closeRange,
      openBracket: innermost.openBracket,
      closeBracket: innermost.closeBracket,
    };
  }

  /**
   * Computes the target cursor {@link Position} when jumping to the matching
   * bracket from `position`, or `null` if no matching bracket exists.
   */
  jumpToMatchingBracket(
    model: ITextModel,
    position: IPosition,
    config: LanguageConfiguration,
    scopeChecker?: BracketTokenScopeChecker,
  ): Position | null {
    const pos = model.validatePosition(position);
    const match = this.findMatchingBracket(
      model,
      pos,
      config,
      scopeChecker,
      "always",
    );
    if (!match) {
      return null;
    }
    if (match.closeRange.containsPosition(pos)) {
      return match.openRange.getStartPosition();
    }
    return match.closeRange.getStartPosition();
  }

  /**
   * Computes rainbow bracket colorization tokens for lines in `[startLine, endLine]`.
   *
   * Scans from line 1 so nesting depths entering `startLine` are exact, flags
   * unmatched closing brackets with `isUnexpected: true`, and supports either
   * a shared color pool or independent pools per bracket pair type.
   */
  computeLineBracketColorizations(
    model: ITextModel,
    startLine: number,
    endLine: number,
    config: LanguageConfiguration,
    options?: BracketColorizationOptions,
  ): Map<number, ColorizedBracketToken[]> {
    const result = new Map<number, ColorizedBracketToken[]>();
    const pairs = getValidBracketPairs(
      config.colorizedBracketPairs ?? config.brackets,
    );
    const lineCount = model.getLineCount();
    const clampedStart = Math.max(1, Math.floor(startLine));
    const clampedEnd = Math.min(lineCount, Math.floor(endLine));
    if (pairs.length === 0 || clampedStart > clampedEnd) {
      return result;
    }

    const independent = options?.independentColorPoolPerBracketType ?? false;
    const poolSize = Math.max(
      1,
      Math.floor(options?.poolSize ?? DEFAULT_BRACKET_COLOR_POOL_SIZE),
    );
    const scopeChecker = options?.scopeChecker;
    const matchers = buildBracketMatchers(pairs);

    const sharedStack: Array<{
      readonly pairIndex: number;
      readonly depth: number;
      readonly colorIndex: number;
    }> = [];
    const independentStacks: number[][] = Array.from(
      { length: pairs.length },
      () => [],
    );

    for (let line = 1; line <= clampedEnd; line++) {
      const tokens = scanLineBrackets(
        line,
        model.getLineContent(line),
        matchers,
        scopeChecker,
      );
      const lineOut: ColorizedBracketToken[] = [];

      for (const token of tokens) {
        let depth: number;
        let colorIndex: number;
        let isUnexpected = false;

        if (independent) {
          const pairStack = independentStacks[token.pairIndex];
          if (token.isOpen) {
            depth = pairStack.length;
            colorIndex = depth % poolSize;
            pairStack.push(depth);
          } else if (pairStack.length > 0) {
            depth = pairStack.pop()!;
            colorIndex = depth % poolSize;
          } else {
            depth = -1;
            colorIndex = -1;
            isUnexpected = true;
          }
        } else if (token.isOpen) {
          depth = sharedStack.length;
          colorIndex = depth % poolSize;
          sharedStack.push({ pairIndex: token.pairIndex, depth, colorIndex });
        } else {
          let matchIndex = -1;
          for (let i = sharedStack.length - 1; i >= 0; i--) {
            if (sharedStack[i].pairIndex === token.pairIndex) {
              matchIndex = i;
              break;
            }
          }
          if (matchIndex !== -1) {
            const matched = sharedStack[matchIndex];
            sharedStack.length = matchIndex;
            depth = matched.depth;
            colorIndex = matched.colorIndex;
          } else {
            depth = -1;
            colorIndex = -1;
            isUnexpected = true;
          }
        }

        if (line >= clampedStart) {
          lineOut.push({
            lineNumber: line,
            startColumn: token.startColumn,
            endColumn: token.endColumn,
            bracket: token.bracket,
            depth,
            colorIndex,
            isUnexpected,
          });
        }
      }

      if (line >= clampedStart && lineOut.length > 0) {
        result.set(line, lineOut);
      }
    }

    return result;
  }

  /**
   * Computes multi-line bracket pair guide scopes intersecting `[startLine, endLine]`,
   * marking the innermost enclosing multi-line pair around `cursorPosition` as active.
   */
  computeBracketGuides(
    model: ITextModel,
    startLine: number,
    endLine: number,
    cursorPosition: IPosition,
    config: LanguageConfiguration,
    scopeChecker?: BracketTokenScopeChecker,
  ): BracketGuideRange[] {
    const pairs = getValidBracketPairs(
      config.colorizedBracketPairs ?? config.brackets,
    );
    const lineCount = model.getLineCount();
    const clampedStart = Math.max(1, Math.floor(startLine));
    const clampedEnd = Math.min(lineCount, Math.floor(endLine));
    if (pairs.length === 0 || clampedStart > clampedEnd) {
      return [];
    }

    const cursor = model.validatePosition(cursorPosition);
    const matchers = buildBracketMatchers(pairs);
    const allMatched = scanMatchedPairs(model, pairs, matchers, scopeChecker);
    const multiLine = allMatched.filter(
      (pair) => pair.closeRange.endLineNumber > pair.openRange.startLineNumber,
    );

    let activePair: MatchedBracketPair | null = null;
    for (const pair of multiLine) {
      const encloses =
        Position.isBeforeOrEqual(pair.openRange.getStartPosition(), cursor) &&
        Position.isBeforeOrEqual(cursor, pair.closeRange.getEndPosition());
      if (!encloses) {
        continue;
      }
      if (
        activePair === null ||
        Position.compare(
          pair.openRange.getStartPosition(),
          activePair.openRange.getStartPosition(),
        ) > 0
      ) {
        activePair = pair;
      }
    }

    const inWindow = multiLine.filter(
      (pair) =>
        pair.closeRange.endLineNumber >= clampedStart &&
        pair.openRange.startLineNumber <= clampedEnd,
    );

    inWindow.sort((a, b) => {
      const startDiff = Position.compare(
        a.openRange.getStartPosition(),
        b.openRange.getStartPosition(),
      );
      if (startDiff !== 0) {
        return startDiff;
      }
      return Position.compare(
        a.closeRange.getEndPosition(),
        b.closeRange.getEndPosition(),
      );
    });

    return inWindow.map((pair) => ({
      startLineNumber: pair.openRange.startLineNumber,
      startColumn: pair.openRange.startColumn,
      endLineNumber: pair.closeRange.endLineNumber,
      endColumn: pair.closeRange.endColumn,
      depth: pair.depth,
      colorIndex: pair.colorIndex,
      isActive: pair === activePair,
    }));
  }
}
