/**
 * LSP/Monaco semantic tokens delta decoder and syntax token overlay controller
 * for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. The 5-integer semantic
 * token delta encoding and overlay merging are inspired by the MIT-licensed
 * Monaco Editor / VS Code tokenization architecture.
 */

import type { LineToken } from "./monarch-tokenizer.js";

/** Number of `uint32` elements encoding a single LSP/Monaco semantic token. */
const SEMANTIC_TOKEN_STRIDE = 5;

/**
 * Legend mapping numeric semantic token type indices and modifier bit positions
 * to human-readable names (LSP / Monaco compatible).
 */
export interface SemanticTokensLegend {
  /** Ordered list of token type names (e.g. `["variable", "function", "class"]`). */
  readonly tokenTypes: readonly string[];
  /** Ordered list of token modifier names indexed by bit position (e.g. `["declaration", "readonly"]`). */
  readonly tokenModifiers: readonly string[];
}

/**
 * Full semantic tokens payload encoded in the standard LSP/Monaco 5-uint32
 * delta format (`[deltaLine, deltaStartChar, length, tokenTypeIndex, tokenModifiersBitset]`).
 */
export interface SemanticTokens {
  /** Optional server-assigned result identifier used for incremental edits. */
  readonly resultId?: string;
  /** Delta-encoded semantic token buffer. */
  readonly data: Uint32Array;
}

/**
 * Single splice operation against the delta-encoded semantic tokens buffer.
 */
export interface SemanticTokensEdit {
  /** Zero-based element index in the encoded `Uint32Array` where the edit starts. */
  readonly start: number;
  /** Number of `uint32` elements deleted starting at `start`. */
  readonly deleteCount: number;
  /** Optional replacement `uint32` elements inserted at `start`. */
  readonly data?: Uint32Array;
}

/**
 * Incremental delta update against a previous {@link SemanticTokens} payload.
 */
export interface SemanticTokensEdits {
  /** Optional replacement result identifier after applying the edits. */
  readonly resultId?: string;
  /** Non-overlapping edits indexed against the prior encoded buffer. */
  readonly edits: readonly SemanticTokensEdit[];
}

/**
 * Decoded semantic token span on a single 1-based line.
 */
export interface SemanticLineToken {
  /** 1-based inclusive UTF-16 start column. */
  readonly startColumn: number;
  /** 1-based exclusive UTF-16 end column. */
  readonly endColumn: number;
  /** Resolved semantic token type name from the legend. */
  readonly tokenType: string;
  /** Resolved semantic token modifier names decoded from the modifier bitset. */
  readonly tokenModifiers: readonly string[];
}

interface SpanSegment {
  readonly start: number;
  readonly end: number;
  readonly type: string;
  readonly language: string;
}

/**
 * Decodes LSP/Monaco delta-encoded semantic tokens, applies incremental delta
 * edits, and overlays resolved semantic spans cleanly on top of Monarch syntax
 * {@link LineToken}s.
 */
export class SemanticTokensController {
  #legend: SemanticTokensLegend | null = null;
  #rawData: Uint32Array = new Uint32Array(0);
  #resultId: string | undefined = undefined;
  #lineTokens = new Map<number, SemanticLineToken[]>();

  /**
   * Currently active {@link SemanticTokensLegend}, or `null` if not yet set.
   */
  get legend(): SemanticTokensLegend | null {
    return this.#legend;
  }

  /**
   * Result identifier from the most recently applied full or delta payload.
   */
  get resultId(): string | undefined {
    return this.#resultId;
  }

  /**
   * Sets the {@link SemanticTokensLegend} used to decode token type indices and
   * modifier bitsets, re-decoding any existing buffered data immediately.
   */
  setLegend(legend: SemanticTokensLegend): void {
    this.#legend = {
      tokenTypes: [...legend.tokenTypes],
      tokenModifiers: [...legend.tokenModifiers],
    };
    this.#decodeBuffer();
  }

  /**
   * Replaces the semantic token buffer with a full {@link SemanticTokens}
   * payload and decodes all lines.
   */
  applyFullTokens(tokens: SemanticTokens): void {
    this.#rawData = new Uint32Array(tokens.data);
    this.#resultId = tokens.resultId;
    this.#decodeBuffer();
  }

  /**
   * Applies a batch of {@link SemanticTokensEdits} against the previously stored
   * delta-encoded buffer and re-decodes affected lines.
   */
  applyDeltaEdits(edits: SemanticTokensEdits): void {
    this.#resultId = edits.resultId;
    if (edits.edits.length === 0) {
      return;
    }

    const oldData = this.#rawData;
    const oldLen = oldData.length;
    const sorted = [...edits.edits].sort((a, b) => a.start - b.start);

    let newLen = oldLen;
    for (let i = 0; i < sorted.length; i++) {
      const edit = sorted[i];
      const clampedStart = Math.max(0, Math.min(oldLen, edit.start));
      const clampedDelete = Math.max(
        0,
        Math.min(oldLen - clampedStart, edit.deleteCount),
      );
      const insertLen = edit.data ? edit.data.length : 0;
      newLen = newLen - clampedDelete + insertLen;
    }

    const nextData = new Uint32Array(Math.max(0, newLen));
    let readCursor = 0;
    let writeCursor = 0;

    for (let i = 0; i < sorted.length; i++) {
      const edit = sorted[i];
      const clampedStart = Math.max(readCursor, Math.min(oldLen, edit.start));
      const clampedDelete = Math.max(
        0,
        Math.min(oldLen - clampedStart, edit.deleteCount),
      );

      if (clampedStart > readCursor) {
        const unchanged = oldData.subarray(readCursor, clampedStart);
        nextData.set(unchanged, writeCursor);
        writeCursor += unchanged.length;
      }

      if (edit.data && edit.data.length > 0) {
        nextData.set(edit.data, writeCursor);
        writeCursor += edit.data.length;
      }

      readCursor = clampedStart + clampedDelete;
    }

    if (readCursor < oldLen) {
      const tail = oldData.subarray(readCursor, oldLen);
      nextData.set(tail, writeCursor);
    }

    this.#rawData = nextData;
    this.#decodeBuffer();
  }

  /**
   * Returns all decoded semantic tokens for 1-based `lineNumber`.
   */
  getLineSemanticTokens(lineNumber: number): readonly SemanticLineToken[] {
    return this.#lineTokens.get(lineNumber) ?? [];
  }

  /**
   * Overlays decoded semantic tokens for 1-based `lineNumber` on top of Monarch
   * `syntaxTokens`, splitting underlying syntax spans where necessary and
   * coalescing adjacent identical token types.
   */
  mergeWithSyntaxTokens(
    lineNumber: number,
    lineLength: number,
    syntaxTokens: readonly LineToken[],
  ): LineToken[] {
    if (lineLength <= 0) {
      return [];
    }

    const semantic = this.#lineTokens.get(lineNumber);
    if (!semantic || semantic.length === 0) {
      return [...syntaxTokens];
    }

    const fallbackLanguage = syntaxTokens[0]?.language ?? "";
    const baseSpans: SpanSegment[] = [];

    if (syntaxTokens.length === 0) {
      baseSpans.push({
        start: 0,
        end: lineLength,
        type: "",
        language: fallbackLanguage,
      });
    } else {
      const firstOffset = Math.min(syntaxTokens[0].offset, lineLength);
      if (firstOffset > 0) {
        baseSpans.push({
          start: 0,
          end: firstOffset,
          type: "",
          language: fallbackLanguage,
        });
      }
      for (let i = 0; i < syntaxTokens.length; i++) {
        const start = Math.max(0, Math.min(lineLength, syntaxTokens[i].offset));
        const end =
          i + 1 < syntaxTokens.length
            ? Math.max(start, Math.min(lineLength, syntaxTokens[i + 1].offset))
            : lineLength;
        if (start < end) {
          baseSpans.push({
            start,
            end,
            type: syntaxTokens[i].type,
            language: syntaxTokens[i].language,
          });
        }
      }
    }

    const semSpans: {
      readonly start: number;
      readonly end: number;
      readonly type: string;
    }[] = [];

    for (let i = 0; i < semantic.length; i++) {
      const tok = semantic[i];
      const start = Math.max(0, Math.min(lineLength, tok.startColumn - 1));
      const end = Math.max(start, Math.min(lineLength, tok.endColumn - 1));
      if (start < end) {
        const type =
          tok.tokenModifiers.length > 0
            ? `${tok.tokenType}.${tok.tokenModifiers.join(".")}`
            : tok.tokenType;
        semSpans.push({ start, end, type });
      }
    }

    if (semSpans.length === 0) {
      return [...syntaxTokens];
    }

    semSpans.sort((a, b) => a.start - b.start);

    const merged: LineToken[] = [];
    const append = (offset: number, type: string, language: string): void => {
      const prev = merged[merged.length - 1];
      if (prev && prev.type === type && prev.language === language) {
        return;
      }
      merged.push({ offset, type, language });
    };

    for (let i = 0; i < baseSpans.length; i++) {
      const span = baseSpans[i];
      let cursor = span.start;

      for (let j = 0; j < semSpans.length; j++) {
        const sem = semSpans[j];
        if (sem.end <= cursor) {
          continue;
        }
        if (sem.start >= span.end) {
          break;
        }
        const overlapStart = Math.max(cursor, sem.start);
        const overlapEnd = Math.min(span.end, sem.end);
        if (overlapStart > cursor) {
          append(cursor, span.type, span.language);
        }
        append(overlapStart, sem.type, span.language);
        cursor = overlapEnd;
      }

      if (cursor < span.end) {
        append(cursor, span.type, span.language);
      }
    }

    return merged;
  }

  /**
   * Clears all buffered and decoded semantic tokens while retaining the
   * configured legend.
   */
  clear(): void {
    this.#rawData = new Uint32Array(0);
    this.#resultId = undefined;
    this.#lineTokens.clear();
  }

  #decodeBuffer(): void {
    this.#lineTokens.clear();
    if (!this.#legend || this.#rawData.length < SEMANTIC_TOKEN_STRIDE) {
      return;
    }

    const { tokenTypes, tokenModifiers } = this.#legend;
    const data = this.#rawData;
    const maxBit = Math.min(32, tokenModifiers.length);

    let line = 0;
    let startChar = 0;

    for (
      let i = 0;
      i + SEMANTIC_TOKEN_STRIDE - 1 < data.length;
      i += SEMANTIC_TOKEN_STRIDE
    ) {
      const deltaLine = data[i];
      const deltaStartChar = data[i + 1];
      const length = data[i + 2];
      const typeIndex = data[i + 3];
      const modifiersBitset = data[i + 4];

      if (deltaLine > 0) {
        line += deltaLine;
        startChar = deltaStartChar;
      } else {
        startChar += deltaStartChar;
      }

      if (length === 0) {
        continue;
      }

      const tokenType = tokenTypes[typeIndex];
      if (tokenType === undefined) {
        continue;
      }

      const modifiers: string[] = [];
      if (modifiersBitset !== 0) {
        for (let bit = 0; bit < maxBit; bit++) {
          if (((modifiersBitset >>> bit) & 1) !== 0) {
            modifiers.push(tokenModifiers[bit]);
          }
        }
      }

      const lineNumber = line + 1;
      const entry: SemanticLineToken = {
        startColumn: startChar + 1,
        endColumn: startChar + 1 + length,
        tokenType,
        tokenModifiers: modifiers,
      };

      const bucket = this.#lineTokens.get(lineNumber);
      if (bucket) {
        bucket.push(entry);
      } else {
        this.#lineTokens.set(lineNumber, [entry]);
      }
    }
  }
}
