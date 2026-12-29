/**
 * Incremental line-state tokenization cache bound to an {@link ITextModel}
 * for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Incremental line-state
 * convergence caching is inspired by the MIT-licensed Monaco Editor / VS Code
 * tokenization architecture.
 */

import type { ITextModel } from "../model/text-model-types.js";
import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
  type IModelContentChangedEvent,
} from "../model/uri-events.js";
import type {
  ITokenizationState,
  ITokensProvider,
  LineToken,
} from "./monarch-tokenizer.js";

/** ASCII line feed character code (`'\n'`). */
const CHAR_LF = 10;

/**
 * Inclusive 1-based line range reported by {@link ITokensChangedEvent}.
 */
export interface ITokensChangedRange {
  /** 1-based inclusive starting line number whose tokens changed. */
  readonly fromLineNumber: number;
  /** 1-based inclusive ending line number whose tokens changed. */
  readonly toLineNumber: number;
}

/**
 * Event payload fired when cached tokenization changes for one or more line ranges.
 */
export interface ITokensChangedEvent {
  /** Line ranges whose tokens were updated or invalidated. */
  readonly ranges: readonly ITokensChangedRange[];
}

/**
 * Diagnostic summary returned by {@link TokenizationController.revalidateFrom}.
 */
export interface RevalidationResult {
  /** 1-based first line actually tokenized during this call. */
  readonly fromLineNumber: number;
  /** 1-based last line tokenized during this call (less than `fromLineNumber` if none). */
  readonly toLineNumber: number;
  /** Total number of lines tokenized during this call. */
  readonly linesTokenized: number;
  /** `true` if tokenization converged with previously cached state or reached EOF. */
  readonly converged: boolean;
}

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === CHAR_LF) {
      count++;
    }
  }
  return count;
}

/**
 * Incremental line-state tokenization cache bound to an {@link ITextModel}.
 *
 * Tracks cached line tokens, line end states, dirty flags, and a
 * `validUpToLine` watermark. Edits shift cached entries across line insertions
 * and deletions, mark affected lines dirty, and stop re-tokenizing immediately
 * once a re-tokenized line's end state equals its previously cached end state.
 */
export class TokenizationController implements EditorDisposable {
  readonly #model: ITextModel;
  #provider: ITokensProvider | null;
  #lineTokens: (readonly LineToken[] | null)[] = [];
  #lineEndStates: (ITokenizationState | null)[] = [];
  #lineDirty: boolean[] = [];
  #validUpToLine = 0;
  #disposed = false;
  readonly #modelSubscription: EditorDisposable;
  readonly #onDidChangeTokens = new EventSignal<ITokensChangedEvent>();

  /** Event fired whenever tokenized line ranges change or are invalidated. */
  readonly onDidChangeTokens: IEvent<ITokensChangedEvent> =
    this.#onDidChangeTokens.event;

  /**
   * Creates an incremental tokenization controller observing `model`.
   */
  constructor(model: ITextModel, provider: ITokensProvider | null = null) {
    this.#model = model;
    this.#provider = provider;
    this.#resetCache(model.getLineCount());
    this.#modelSubscription = model.onDidChangeContent((event) => {
      this.#handleModelChange(event);
    });
  }

  /**
   * 1-based line number watermark up to which all lines (`1..validUpToLine`)
   * have up-to-date cached tokens and end states.
   */
  get validUpToLine(): number {
    return this.#validUpToLine;
  }

  /**
   * Replaces the active {@link ITokensProvider}, clears all cached lines, and
   * emits {@link onDidChangeTokens} for the full document.
   */
  setTokensProvider(provider: ITokensProvider | null): void {
    if (this.#disposed) {
      return;
    }
    this.#provider = provider;
    const lineCount = this.#model.getLineCount();
    this.#resetCache(lineCount);
    this.#onDidChangeTokens.fire({
      ranges: [{ fromLineNumber: 1, toLineNumber: lineCount }],
    });
  }

  /**
   * Returns cached tokens for 1-based `lineNumber`, lazily tokenizing only the
   * dirty/uncached lines needed up to `lineNumber`.
   */
  getLineTokens(lineNumber: number): readonly LineToken[] {
    if (this.#disposed || !this.#provider) {
      return [];
    }
    const lineCount = this.#model.getLineCount();
    if (lineNumber < 1 || lineNumber > lineCount) {
      return [];
    }
    this.#ensureTokenizedUpTo(lineNumber);
    return this.#lineTokens[lineNumber - 1]!;
  }

  /**
   * Returns the cached end-of-line {@link ITokenizationState} for 1-based
   * `lineNumber`, or `null` if `lineNumber` has not yet been validly tokenized.
   */
  getLineEndState(lineNumber: number): ITokenizationState | null {
    if (this.#disposed || !this.#provider) {
      return null;
    }
    const lineCount = this.#model.getLineCount();
    if (lineNumber < 1 || lineNumber > lineCount) {
      return null;
    }
    if (lineNumber > this.#validUpToLine || this.#lineDirty[lineNumber - 1]) {
      return null;
    }
    return this.#lineEndStates[lineNumber - 1];
  }

  /**
   * Synchronously ensures tokenization through 1-based `lineNumber` and returns
   * its tokens.
   */
  forceTokenize(lineNumber: number): readonly LineToken[] {
    return this.getLineTokens(lineNumber);
  }

  /**
   * Re-tokenizes starting at `startLine` (or earlier if `validUpToLine < startLine - 1`),
   * optionally bounded by `maxLines`, stopping immediately once the new end
   * state matches the previously cached end state of a line followed by a clean
   * cached line.
   */
  revalidateFrom(startLine: number, maxLines?: number): RevalidationResult {
    const lineCount = this.#model.getLineCount();
    if (this.#disposed || !this.#provider || lineCount === 0) {
      return {
        fromLineNumber: startLine,
        toLineNumber: startLine - 1,
        linesTokenized: 0,
        converged: true,
      };
    }

    const clampedStart = Math.max(
      1,
      Math.min(lineCount, Math.floor(startLine)),
    );
    const fromLine = Math.min(clampedStart, this.#validUpToLine + 1);
    const budget =
      maxLines !== undefined
        ? Math.max(0, Math.floor(maxLines))
        : lineCount - fromLine + 1;

    let currentLine = fromLine;
    let linesTokenized = 0;
    let lastTokenizedLine = fromLine - 1;
    let converged = false;

    while (currentLine <= lineCount && linesTokenized < budget) {
      const idx = currentLine - 1;
      const inState =
        currentLine === 1
          ? this.#provider.getInitialState()
          : this.#lineEndStates[idx - 1]!;

      const prevEndState = this.#lineEndStates[idx];
      const lineText = this.#model.getLineContent(currentLine);
      const result = this.#provider.tokenize(lineText, inState);

      this.#lineTokens[idx] = result.tokens;
      this.#lineEndStates[idx] = result.endState;
      this.#lineDirty[idx] = false;

      linesTokenized++;
      lastTokenizedLine = currentLine;

      if (currentLine > this.#validUpToLine) {
        this.#validUpToLine = currentLine;
      }

      if (currentLine >= clampedStart) {
        if (currentLine === lineCount) {
          converged = true;
          break;
        }
        if (
          prevEndState !== null &&
          result.endState.equals(prevEndState) &&
          !this.#lineDirty[currentLine] &&
          this.#lineTokens[currentLine] !== null &&
          this.#lineEndStates[currentLine] !== null
        ) {
          this.#advanceValidWatermark(lineCount);
          converged = true;
          break;
        }
      }

      currentLine++;
    }

    if (linesTokenized > 0) {
      this.#onDidChangeTokens.fire({
        ranges: [
          {
            fromLineNumber: fromLine,
            toLineNumber: lastTokenizedLine,
          },
        ],
      });
    }

    return {
      fromLineNumber: fromLine,
      toLineNumber: lastTokenizedLine,
      linesTokenized,
      converged,
    };
  }

  /**
   * Releases model listeners and clears all cached tokenization state.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#modelSubscription.dispose();
    this.#onDidChangeTokens.dispose();
    this.#lineTokens = [];
    this.#lineEndStates = [];
    this.#lineDirty = [];
    this.#validUpToLine = 0;
  }

  #ensureTokenizedUpTo(targetLine: number): void {
    while (this.#validUpToLine < targetLine) {
      const nextStart = this.#validUpToLine + 1;
      const needed = targetLine - nextStart + 1;
      this.revalidateFrom(nextStart, needed);
    }
  }

  #advanceValidWatermark(lineCount: number): void {
    while (
      this.#validUpToLine < lineCount &&
      !this.#lineDirty[this.#validUpToLine] &&
      this.#lineTokens[this.#validUpToLine] !== null &&
      this.#lineEndStates[this.#validUpToLine] !== null
    ) {
      this.#validUpToLine++;
    }
  }

  #resetCache(lineCount: number): void {
    this.#lineTokens = new Array<readonly LineToken[] | null>(lineCount).fill(
      null,
    );
    this.#lineEndStates = new Array<ITokenizationState | null>(lineCount).fill(
      null,
    );
    this.#lineDirty = new Array<boolean>(lineCount).fill(true);
    this.#validUpToLine = 0;
  }

  #handleModelChange(event: IModelContentChangedEvent): void {
    if (event.isEolChange && event.changes.length === 0) {
      return;
    }

    const lineCount = this.#model.getLineCount();

    if (event.isFlush) {
      this.#resetCache(lineCount);
      this.#onDidChangeTokens.fire({
        ranges: [{ fromLineNumber: 1, toLineNumber: lineCount }],
      });
      return;
    }

    let minChangedLine = lineCount + 1;

    for (let i = 0; i < event.changes.length; i++) {
      const change = event.changes[i];
      const startLine = change.range.startLineNumber;
      const endLine = change.range.endLineNumber;
      const oldSpan = endLine - startLine + 1;
      const newSpan = countNewlines(change.text) + 1;
      const startIdx = startLine - 1;
      const tailPrevEndState = this.#lineEndStates[endLine - 1];

      if (oldSpan === newSpan) {
        for (let offset = 0; offset < newSpan; offset++) {
          const idx = startIdx + offset;
          this.#lineTokens[idx] = null;
          this.#lineDirty[idx] = true;
          if (offset < newSpan - 1) {
            this.#lineEndStates[idx] = null;
          }
        }
      } else {
        const insertedTokens = new Array<readonly LineToken[] | null>(
          newSpan,
        ).fill(null);
        const insertedStates = new Array<ITokenizationState | null>(
          newSpan,
        ).fill(null);
        insertedStates[newSpan - 1] = tailPrevEndState;
        const insertedDirty = new Array<boolean>(newSpan).fill(true);

        this.#lineTokens.splice(startIdx, oldSpan, ...insertedTokens);
        this.#lineEndStates.splice(startIdx, oldSpan, ...insertedStates);
        this.#lineDirty.splice(startIdx, oldSpan, ...insertedDirty);
      }

      if (startLine < minChangedLine) {
        minChangedLine = startLine;
      }
    }

    this.#validUpToLine = Math.min(this.#validUpToLine, minChangedLine - 1);
  }
}
