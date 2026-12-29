/**
 * Red-Black Piece-Tree text buffer (`PieceTreeBuffer`) and incremental builder
 * (`PieceTreeBuilder`) for the `@fourjs/ui` code editor subsystem.
 *
 * Original clean TypeScript implementation for fourJS. The Red-Black Piece Tree
 * data structure and piece-table algorithm design are inspired by VS Code's
 * MIT-licensed piece-tree text buffer architecture.
 */

import {
  AVERAGE_BUFFER_SIZE,
  CHAR_CR,
  CHAR_LF,
  PieceTreeChunkBuilder,
  PieceTreeRBTree,
  applyEolPreference,
  arePieceTreesEqual,
  computeLineStartsArray,
  createPieceTreeSnapshot,
  createSubPiece,
  findLineIndexInBuffer,
  getAccumulatedValue,
  getLineEolLength,
  getLineRawLength,
  getLineStartOffset,
  getPieceContent,
  getSubstringByOffsets,
  isTextNormalizedForEol,
  normalizeTextEol,
  pieceEndsWithCR,
  pieceEndsWithSplitCR,
  pieceStartOffset,
  pieceStartsWithLF,
  positionInBuffer,
  splitIntoSafeChunks,
  stripTrailingEol,
  type BufferCursor,
  type InternalStringBuffer,
  type MutableStringBuffer,
  type Piece,
  type PieceTreeChunk,
  type TreeNode,
} from "./piece-tree-node.js";
import { Position, type IRange } from "./primitives.js";
import {
  EndOfLinePreference,
  EndOfLineSequence,
  type ITextSnapshot,
} from "./uri-events.js";

export type { PieceTreeChunk } from "./piece-tree-node.js";

/**
 * Incremental builder that ingests text chunks, detects the dominant EOL
 * sequence, splits oversized chunks safely across `\r\n` and UTF-16 surrogate
 * pair boundaries, and constructs a {@link PieceTreeBuffer}.
 */
export class PieceTreeBuilder {
  readonly #chunkBuilder = new PieceTreeChunkBuilder();

  /**
   * Appends a text chunk to the builder. Large chunks are split at 64 KiB
   * boundaries without breaking `\r\n` pairs or UTF-16 surrogate pairs.
   */
  acceptChunk(chunk: string): void {
    this.#chunkBuilder.acceptChunk(chunk);
  }

  /**
   * Finalizes all accepted chunks into a {@link PieceTreeBuffer}.
   *
   * @param normalizeEol When `true` (default), normalizes all line endings to
   *   the detected dominant EOL sequence.
   * @param defaultEol Fallback EOL sequence used when the input contains no
   *   line endings (or only standalone `\r`). Defaults to {@link EndOfLineSequence.LF}.
   */
  finish(
    normalizeEol = true,
    defaultEol: EndOfLineSequence = EndOfLineSequence.LF,
  ): PieceTreeBuffer {
    const built = this.#chunkBuilder.build(normalizeEol, defaultEol);
    return new PieceTreeBuffer(built.chunks, built.eol, built.eolNormalized);
  }
}

/**
 * Red-Black Piece-Tree text buffer supporting O(log N) positional lookups,
 * insertions, deletions, line queries, and point-in-time snapshots.
 */
export class PieceTreeBuffer {
  readonly #tree = new PieceTreeRBTree();
  #buffers: InternalStringBuffer[];
  #addBufferIndex: number;
  #eol: "\n" | "\r\n";
  #eolLength: number;
  #eolNormalized: boolean;
  #lastChangeBufferPos: BufferCursor | null;
  #lastVisitedLine: { lineNumber: number; value: string };

  /**
   * Creates a {@link PieceTreeBuffer} from precomputed text chunks.
   * Prefer {@link PieceTreeBuffer.fromString} or {@link PieceTreeBuilder} for
   * general construction.
   */
  constructor(
    chunks: readonly PieceTreeChunk[] = [],
    eol: "\n" | "\r\n" = "\n",
    eolNormalized = true,
  ) {
    this.#buffers = [{ buffer: "", lineStarts: [0] }];
    this.#addBufferIndex = 0;
    this.#eol = eol;
    this.#eolLength = eol.length;
    this.#eolNormalized = eolNormalized;
    this.#lastChangeBufferPos = null;
    this.#lastVisitedLine = { lineNumber: 0, value: "" };

    let lastNode: TreeNode = this.#tree.sentinel;
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      if (chunk.buffer.length === 0) continue;

      const bufferIndex = this.#buffers.length;
      const lineStartsCopy =
        chunk.lineStarts instanceof Uint32Array
          ? chunk.lineStarts
          : Uint32Array.from(chunk.lineStarts);
      this.#buffers.push({
        buffer: chunk.buffer,
        lineStarts: lineStartsCopy,
      });

      const lastLine = lineStartsCopy.length - 1;
      const piece: Piece = {
        bufferIndex,
        start: { line: 0, column: 0 },
        end: {
          line: lastLine,
          column: chunk.buffer.length - lineStartsCopy[lastLine],
        },
        length: chunk.buffer.length,
        lineFeedCnt: lastLine,
      };

      const inserted = this.#tree.insertRight(lastNode, piece);
      if (lastNode !== this.#tree.sentinel) {
        const fixed = this.#fixCRLF(lastNode, inserted);
        lastNode = fixed ?? inserted;
      } else {
        lastNode = inserted;
      }
    }
  }

  /**
   * Builds a normalized {@link PieceTreeBuffer} directly from a string.
   */
  static fromString(
    text: string,
    defaultEol: EndOfLineSequence = EndOfLineSequence.LF,
  ): PieceTreeBuffer {
    const builder = new PieceTreeBuilder();
    builder.acceptChunk(text);
    return builder.finish(true, defaultEol);
  }

  /**
   * Returns the buffer's active end-of-line sequence (`"\n"` or `"\r\n"`).
   */
  getEOL(): string {
    return this.#eol;
  }

  /**
   * Sets the active end-of-line sequence and normalizes all line breaks in the
   * buffer to `newEol`.
   */
  setEOL(newEol: "\n" | "\r\n"): void {
    const sameEol = this.#eol === newEol;
    this.#eol = newEol;
    this.#eolLength = newEol.length;

    if (sameEol && this.#eolNormalized) {
      return;
    }

    const builder = new PieceTreeBuilder();
    let curr = this.#tree.leftest(this.#tree.root);
    while (curr !== this.#tree.sentinel) {
      const text = getPieceContent(this.#buffers, curr.piece);
      builder.acceptChunk(normalizeTextEol(text, newEol));
      curr = this.#tree.nextNode(curr);
    }

    const rebuilt = builder.finish(
      true,
      newEol === "\r\n" ? EndOfLineSequence.CRLF : EndOfLineSequence.LF,
    );
    this.#copyFrom(rebuilt);
  }

  /**
   * Returns the total number of lines in the buffer (always at least `1`).
   */
  getLineCount(): number {
    return this.#tree.lineCnt;
  }

  /**
   * Returns the total UTF-16 code-unit length of the buffer, including EOLs.
   */
  getLength(): number {
    return this.#tree.length;
  }

  /**
   * Returns the content of the 1-based line `lineNumber`, excluding any
   * trailing `\r` or `\n` characters.
   */
  getLineContent(lineNumber: number): string {
    if (lineNumber < 1 || lineNumber > this.#tree.lineCnt) {
      return "";
    }
    if (this.#lastVisitedLine.lineNumber === lineNumber) {
      return this.#lastVisitedLine.value;
    }

    let value: string;
    if (this.#eolNormalized) {
      const trim = lineNumber === this.#tree.lineCnt ? 0 : this.#eolLength;
      value = this.getLineRawContent(lineNumber, trim);
    } else {
      value = stripTrailingEol(this.getLineRawContent(lineNumber, 0));
    }

    this.#lastVisitedLine = { lineNumber, value };
    return value;
  }

  /**
   * Returns the UTF-16 length of the 1-based line `lineNumber`, excluding any
   * trailing EOL characters.
   */
  getLineLength(lineNumber: number): number {
    if (
      lineNumber < 1 ||
      lineNumber > this.#tree.lineCnt ||
      this.#tree.root === this.#tree.sentinel
    ) {
      return 0;
    }

    const rawLength = getLineRawLength(this.#tree, this.#buffers, lineNumber);
    if (lineNumber === this.#tree.lineCnt) {
      return rawLength;
    }
    if (this.#eolNormalized) {
      return Math.max(0, rawLength - this.#eolLength);
    }

    const eolLen = getLineEolLength(this.#tree, this.#buffers, lineNumber);
    return Math.max(0, rawLength - eolLen);
  }

  /**
   * Returns the raw text of the 1-based line `lineNumber` (including its
   * trailing EOL), optionally trimming `endOffset` UTF-16 code units from the end.
   */
  getLineRawContent(lineNumber: number, endOffset = 0): string {
    if (
      lineNumber < 1 ||
      lineNumber > this.#tree.lineCnt ||
      this.#tree.root === this.#tree.sentinel
    ) {
      return "";
    }

    const trim = endOffset > 0 ? endOffset : 0;

    if (lineNumber === 1) {
      let curr = this.#tree.leftest(this.#tree.root);
      const firstPiece = curr.piece;
      if (firstPiece.lineFeedCnt >= 1) {
        const endInPiece = getAccumulatedValue(this.#buffers, firstPiece, 1);
        const startOff = pieceStartOffset(this.#buffers, firstPiece);
        const sliceLen = Math.max(0, endInPiece - trim);
        return this.#buffers[firstPiece.bufferIndex].buffer.slice(
          startOff,
          startOff + sliceLen,
        );
      }

      let result = getPieceContent(this.#buffers, firstPiece);
      curr = this.#tree.nextNode(curr);
      while (curr !== this.#tree.sentinel) {
        const piece = curr.piece;
        if (piece.lineFeedCnt >= 1) {
          const endInPiece = getAccumulatedValue(this.#buffers, piece, 1);
          const startOff = pieceStartOffset(this.#buffers, piece);
          result += this.#buffers[piece.bufferIndex].buffer.slice(
            startOff,
            startOff + endInPiece,
          );
          break;
        }
        result += getPieceContent(this.#buffers, piece);
        curr = this.#tree.nextNode(curr);
      }
      return trim > 0
        ? result.slice(0, Math.max(0, result.length - trim))
        : result;
    }

    const found = this.#tree.findLineStartNode(lineNumber - 1);
    let curr = found.node;
    const startPiece = curr.piece;
    const startInPiece = getAccumulatedValue(
      this.#buffers,
      startPiece,
      found.lfIndex,
    );

    if (found.lfIndex < startPiece.lineFeedCnt) {
      const endInPiece = getAccumulatedValue(
        this.#buffers,
        startPiece,
        found.lfIndex + 1,
      );
      const pieceStart = pieceStartOffset(this.#buffers, startPiece);
      const sliceLen = Math.max(0, endInPiece - startInPiece - trim);
      return this.#buffers[startPiece.bufferIndex].buffer.slice(
        pieceStart + startInPiece,
        pieceStart + startInPiece + sliceLen,
      );
    }

    let result = "";
    if (startInPiece < startPiece.length) {
      const pieceStart = pieceStartOffset(this.#buffers, startPiece);
      result = this.#buffers[startPiece.bufferIndex].buffer.slice(
        pieceStart + startInPiece,
        pieceStart + startPiece.length,
      );
    }

    curr = this.#tree.nextNode(curr);
    while (curr !== this.#tree.sentinel) {
      const piece = curr.piece;
      if (piece.lineFeedCnt >= 1) {
        const endInPiece = getAccumulatedValue(this.#buffers, piece, 1);
        const pieceStart = pieceStartOffset(this.#buffers, piece);
        result += this.#buffers[piece.bufferIndex].buffer.slice(
          pieceStart,
          pieceStart + endInPiece,
        );
        break;
      }
      result += getPieceContent(this.#buffers, piece);
      curr = this.#tree.nextNode(curr);
    }

    return trim > 0
      ? result.slice(0, Math.max(0, result.length - trim))
      : result;
  }

  /**
   * Returns the UTF-16 code unit at 0-based `index` on the 1-based line
   * `lineNumber`, or `0` if out of bounds.
   */
  getLineCharCode(lineNumber: number, index: number): number {
    if (
      lineNumber < 1 ||
      lineNumber > this.#tree.lineCnt ||
      index < 0 ||
      this.#tree.root === this.#tree.sentinel
    ) {
      return 0;
    }

    const lineLen = this.getLineLength(lineNumber);
    if (index >= lineLen) {
      return 0;
    }

    let curr: TreeNode;
    let offsetInPiece: number;
    if (lineNumber === 1) {
      curr = this.#tree.leftest(this.#tree.root);
      offsetInPiece = 0;
    } else {
      const found = this.#tree.findLineStartNode(lineNumber - 1);
      curr = found.node;
      offsetInPiece = getAccumulatedValue(
        this.#buffers,
        curr.piece,
        found.lfIndex,
      );
    }

    let remaining = index;
    while (curr !== this.#tree.sentinel) {
      const avail = curr.piece.length - offsetInPiece;
      if (remaining < avail) {
        const bufOffset =
          pieceStartOffset(this.#buffers, curr.piece) +
          offsetInPiece +
          remaining;
        return this.#buffers[curr.piece.bufferIndex].buffer.charCodeAt(
          bufOffset,
        );
      }
      remaining -= avail;
      offsetInPiece = 0;
      curr = this.#tree.nextNode(curr);
    }

    return 0;
  }

  /**
   * Returns all lines in the buffer as an array of strings without EOLs.
   */
  getLinesContent(): string[] {
    if (this.#tree.root === this.#tree.sentinel) {
      return [""];
    }

    const lines: string[] = [];
    let currentLine = "";
    let curr = this.#tree.leftest(this.#tree.root);

    while (curr !== this.#tree.sentinel) {
      const piece = curr.piece;
      const buf = this.#buffers[piece.bufferIndex];
      const text = buf.buffer;
      const lineStarts = buf.lineStarts;
      const pieceStart = pieceStartOffset(this.#buffers, piece);
      const pieceEnd = pieceStart + piece.length;

      if (piece.lineFeedCnt === 0) {
        currentLine += text.slice(pieceStart, pieceEnd);
      } else {
        const firstLineEnd = Math.min(
          lineStarts[piece.start.line + 1],
          pieceEnd,
        );
        lines.push(
          currentLine + stripTrailingEol(text.slice(pieceStart, firstLineEnd)),
        );

        for (let k = 1; k < piece.lineFeedCnt; k++) {
          const segStart = lineStarts[piece.start.line + k];
          const segEnd = Math.min(
            lineStarts[piece.start.line + k + 1],
            pieceEnd,
          );
          lines.push(stripTrailingEol(text.slice(segStart, segEnd)));
        }

        const tailOffset = getAccumulatedValue(
          this.#buffers,
          piece,
          piece.lineFeedCnt,
        );
        currentLine =
          tailOffset < piece.length
            ? text.slice(pieceStart + tailOffset, pieceEnd)
            : "";
      }

      curr = this.#tree.nextNode(curr);
    }

    lines.push(currentLine);
    return lines;
  }

  /**
   * Returns the text inside `range`, converting EOL sequences according to `eol`.
   */
  getValueInRange(
    range: IRange,
    eol: EndOfLinePreference = EndOfLinePreference.TextDefined,
  ): string {
    if (this.#tree.length === 0) return "";

    const startOffset = this.getOffsetAt(
      range.startLineNumber,
      range.startColumn,
    );
    const endOffset = this.getOffsetAt(range.endLineNumber, range.endColumn);
    if (endOffset <= startOffset) return "";

    const raw = getSubstringByOffsets(
      this.#tree,
      this.#buffers,
      startOffset,
      endOffset,
    );
    return applyEolPreference(raw, eol, this.#eol, this.#eolNormalized);
  }

  /**
   * Returns the complete text of the buffer, converting EOL sequences according
   * to `eol`.
   */
  getValue(eol: EndOfLinePreference = EndOfLinePreference.TextDefined): string {
    if (this.#tree.length === 0) return "";

    const parts: string[] = [];
    let curr = this.#tree.leftest(this.#tree.root);
    while (curr !== this.#tree.sentinel) {
      parts.push(getPieceContent(this.#buffers, curr.piece));
      curr = this.#tree.nextNode(curr);
    }
    return applyEolPreference(
      parts.join(""),
      eol,
      this.#eol,
      this.#eolNormalized,
    );
  }

  /**
   * Converts a 1-based `(lineNumber, column)` coordinate into a 0-based UTF-16
   * offset within the buffer.
   */
  getOffsetAt(lineNumber: number, column: number): number {
    if (this.#tree.root === this.#tree.sentinel) {
      return 0;
    }

    const clampedLine = Math.max(1, Math.min(this.#tree.lineCnt, lineNumber));
    const lineStartOffset = getLineStartOffset(
      this.#tree,
      this.#buffers,
      clampedLine,
    );
    if (column <= 1) {
      return lineStartOffset;
    }

    const lineLen = this.getLineLength(clampedLine);
    const clampedCol = Math.min(lineLen + 1, column);
    return lineStartOffset + (clampedCol - 1);
  }

  /**
   * Converts a 0-based UTF-16 `offset` into a 1-based {@link Position}.
   */
  getPositionAt(offset: number): Position {
    if (this.#tree.root === this.#tree.sentinel) {
      return new Position(1, 1);
    }

    const clamped = Math.max(
      0,
      Math.min(this.#tree.length, Math.floor(offset)),
    );
    if (clamped === 0) {
      return new Position(1, 1);
    }

    let curr = this.#tree.root;
    let remainder = clamped;
    let lfBeforeNode = 0;

    while (curr !== this.#tree.sentinel) {
      if (curr.size_left > remainder) {
        curr = curr.left;
      } else {
        remainder -= curr.size_left;
        lfBeforeNode += curr.lf_left;
        if (
          remainder < curr.piece.length ||
          (remainder === curr.piece.length &&
            curr.right === this.#tree.sentinel)
        ) {
          break;
        }
        remainder -= curr.piece.length;
        lfBeforeNode += curr.piece.lineFeedCnt;
        curr = curr.right;
      }
    }

    const piece = curr.piece;
    if (
      remainder === piece.length &&
      pieceEndsWithSplitCR(this.#buffers, piece)
    ) {
      return new Position(lfBeforeNode + piece.lineFeedCnt + 1, 1);
    }

    const buf = this.#buffers[piece.bufferIndex];
    const pieceStart = pieceStartOffset(this.#buffers, piece);
    const targetOffset = pieceStart + remainder;
    const foundLine = findLineIndexInBuffer(
      buf.lineStarts,
      piece.start.line,
      piece.end.line,
      targetOffset,
    );
    const localLineIndex = foundLine - piece.start.line;
    const lineNumber = lfBeforeNode + localLineIndex + 1;

    let column: number;
    if (localLineIndex === 0) {
      const lineStartOffset = getLineStartOffset(
        this.#tree,
        this.#buffers,
        lineNumber,
      );
      column = clamped - lineStartOffset + 1;
    } else {
      column = targetOffset - buf.lineStarts[foundLine] + 1;
    }

    // Clamp if offset landed between \r and \n of an intact CRLF pair.
    if (
      remainder > 0 &&
      remainder < piece.length &&
      buf.buffer.charCodeAt(targetOffset - 1) === CHAR_CR &&
      buf.buffer.charCodeAt(targetOffset) === CHAR_LF
    ) {
      column--;
    }

    return new Position(lineNumber, column);
  }

  /**
   * Inserts `value` at 0-based UTF-16 `offset`.
   *
   * When `eolNormalized` is `false` (default), line breaks in `value` are
   * normalized to the buffer's active EOL sequence. Sequential typing at the
   * end of the most recently inserted piece is coalesced in-place without
   * allocating additional tree nodes.
   */
  insert(offset: number, value: string, eolNormalized = false): void {
    if (value.length === 0) return;

    this.#invalidateCache();
    const clampedOffset = Math.max(0, Math.min(this.#tree.length, offset));

    let text = value;
    if (!eolNormalized) {
      text = normalizeTextEol(text, this.#eol);
    } else if (
      this.#eolNormalized &&
      !isTextNormalizedForEol(text, this.#eol)
    ) {
      this.#eolNormalized = false;
    }

    if (this.#tree.root === this.#tree.sentinel) {
      const pieces = this.#appendToAddBuffer(text);
      let last: TreeNode = this.#tree.sentinel;
      for (let i = 0; i < pieces.length; i++) {
        last = this.#tree.insertRight(last, pieces[i]);
      }
      return;
    }

    const pos = this.#tree.nodeAt(clampedOffset);

    // Fast path: coalesce sequential typing at the end of the last inserted piece.
    if (text.length <= AVERAGE_BUFFER_SIZE) {
      let candidate: TreeNode | null = null;
      if (pos.remainder === pos.node.piece.length) {
        candidate = pos.node;
      } else if (pos.remainder === 0) {
        const prev = this.#tree.prevNode(pos.node);
        if (prev !== this.#tree.sentinel) {
          candidate = prev;
        }
      }

      if (candidate !== null && this.#canCoalesceAppend(candidate, text)) {
        this.#coalesceAppend(candidate, text);
        return;
      }
    }

    const pieces = this.#appendToAddBuffer(text);

    if (pos.remainder === 0) {
      const prev = this.#tree.prevNode(pos.node);
      const firstInserted = this.#tree.insertLeft(pos.node, pieces[0]);
      let lastInserted = firstInserted;
      for (let i = 1; i < pieces.length; i++) {
        lastInserted = this.#tree.insertRight(lastInserted, pieces[i]);
      }
      if (prev !== this.#tree.sentinel) {
        const fixed = this.#fixCRLF(prev, firstInserted);
        if (fixed && lastInserted === firstInserted) {
          lastInserted = fixed;
        }
      }
      this.#fixCRLF(lastInserted, pos.node);
      return;
    }

    if (pos.remainder === pos.node.piece.length) {
      const next = this.#tree.nextNode(pos.node);
      const firstInserted = this.#tree.insertRight(pos.node, pieces[0]);
      let lastInserted = firstInserted;
      for (let i = 1; i < pieces.length; i++) {
        lastInserted = this.#tree.insertRight(lastInserted, pieces[i]);
      }
      const fixedFirst = this.#fixCRLF(pos.node, firstInserted);
      if (fixedFirst && lastInserted === firstInserted) {
        lastInserted = fixedFirst;
      }
      if (next !== this.#tree.sentinel) {
        this.#fixCRLF(lastInserted, next);
      }
      return;
    }

    // Split existing piece at pos.remainder.
    const oldPiece = pos.node.piece;
    const splitCursor = positionInBuffer(
      this.#buffers,
      oldPiece,
      pos.remainder,
    );

    const leftPiece = createSubPiece(
      this.#buffers,
      oldPiece.bufferIndex,
      oldPiece.start,
      splitCursor,
      pos.remainder,
    );
    const rightPiece = createSubPiece(
      this.#buffers,
      oldPiece.bufferIndex,
      splitCursor,
      oldPiece.end,
      oldPiece.length - pos.remainder,
    );

    if (
      pieceEndsWithCR(this.#buffers, leftPiece) &&
      pieceStartsWithLF(this.#buffers, rightPiece)
    ) {
      this.#eolNormalized = false;
    }

    this.#tree.replaceNodePiece(pos.node, leftPiece);

    const firstInserted = this.#tree.insertRight(pos.node, pieces[0]);
    let lastInserted = firstInserted;
    for (let i = 1; i < pieces.length; i++) {
      lastInserted = this.#tree.insertRight(lastInserted, pieces[i]);
    }
    const rightNode = this.#tree.insertRight(lastInserted, rightPiece);

    const fixedLeft = this.#fixCRLF(pos.node, firstInserted);
    if (fixedLeft && lastInserted === firstInserted) {
      lastInserted = fixedLeft;
    }
    this.#fixCRLF(lastInserted, rightNode);
  }

  /**
   * Deletes `count` UTF-16 code units starting at 0-based `offset`.
   */
  delete(offset: number, count: number): void {
    this.#invalidateCache();
    this.#lastChangeBufferPos = null;

    if (count <= 0 || this.#tree.root === this.#tree.sentinel) {
      return;
    }

    const clampedOffset = Math.max(0, Math.min(this.#tree.length, offset));
    const clampedCount = Math.min(count, this.#tree.length - clampedOffset);
    if (clampedCount <= 0) {
      return;
    }

    if (clampedOffset === 0 && clampedCount === this.#tree.length) {
      this.#tree.reset();
      return;
    }

    const startPos = this.#tree.nodeAt(clampedOffset);
    const endPos = this.#tree.nodeAt(clampedOffset + clampedCount);

    // Single-node deletion.
    if (startPos.node === endPos.node) {
      const node = startPos.node;
      const oldPiece = node.piece;

      if (startPos.remainder === 0 && endPos.remainder === oldPiece.length) {
        const prev = this.#tree.prevNode(node);
        const next = this.#tree.nextNode(node);
        this.#tree.deleteNode(node);
        if (prev !== this.#tree.sentinel && next !== this.#tree.sentinel) {
          this.#fixCRLF(prev, next);
        }
        return;
      }

      if (startPos.remainder === 0) {
        const prev = this.#tree.prevNode(node);
        const newStart = positionInBuffer(
          this.#buffers,
          oldPiece,
          endPos.remainder,
        );
        this.#tree.replaceNodePiece(
          node,
          createSubPiece(
            this.#buffers,
            oldPiece.bufferIndex,
            newStart,
            oldPiece.end,
            oldPiece.length - endPos.remainder,
          ),
        );
        if (prev !== this.#tree.sentinel) {
          this.#fixCRLF(prev, node);
        }
        this.#updateEolNormalizedAfterBoundaryEdit(prev, node);
        return;
      }

      if (endPos.remainder === oldPiece.length) {
        const next = this.#tree.nextNode(node);
        const newEnd = positionInBuffer(
          this.#buffers,
          oldPiece,
          startPos.remainder,
        );
        this.#tree.replaceNodePiece(
          node,
          createSubPiece(
            this.#buffers,
            oldPiece.bufferIndex,
            oldPiece.start,
            newEnd,
            startPos.remainder,
          ),
        );
        if (next !== this.#tree.sentinel) {
          this.#fixCRLF(node, next);
        }
        this.#updateEolNormalizedAfterBoundaryEdit(node, next);
        return;
      }

      // Middle deletion splits the piece into left + right.
      const leftEnd = positionInBuffer(
        this.#buffers,
        oldPiece,
        startPos.remainder,
      );
      const rightStart = positionInBuffer(
        this.#buffers,
        oldPiece,
        endPos.remainder,
      );

      this.#tree.replaceNodePiece(
        node,
        createSubPiece(
          this.#buffers,
          oldPiece.bufferIndex,
          oldPiece.start,
          leftEnd,
          startPos.remainder,
        ),
      );
      const rightNode = this.#tree.insertRight(
        node,
        createSubPiece(
          this.#buffers,
          oldPiece.bufferIndex,
          rightStart,
          oldPiece.end,
          oldPiece.length - endPos.remainder,
        ),
      );
      const merged = this.#fixCRLF(node, rightNode);
      if (!merged) {
        this.#updateEolNormalizedAfterBoundaryEdit(node, rightNode);
      }
      return;
    }

    // Multi-node deletion.
    const nodesToDelete: TreeNode[] = [];
    let walk = this.#tree.nextNode(startPos.node);
    while (walk !== endPos.node && walk !== this.#tree.sentinel) {
      nodesToDelete.push(walk);
      walk = this.#tree.nextNode(walk);
    }

    let prevBoundary: TreeNode;
    if (startPos.remainder === 0) {
      prevBoundary = this.#tree.prevNode(startPos.node);
      nodesToDelete.push(startPos.node);
    } else {
      const oldPiece = startPos.node.piece;
      const newEnd = positionInBuffer(
        this.#buffers,
        oldPiece,
        startPos.remainder,
      );
      this.#tree.replaceNodePiece(
        startPos.node,
        createSubPiece(
          this.#buffers,
          oldPiece.bufferIndex,
          oldPiece.start,
          newEnd,
          startPos.remainder,
        ),
      );
      prevBoundary = startPos.node;
    }

    let nextBoundary: TreeNode;
    if (endPos.remainder === endPos.node.piece.length) {
      nextBoundary = this.#tree.nextNode(endPos.node);
      nodesToDelete.push(endPos.node);
    } else if (endPos.remainder === 0) {
      nextBoundary = endPos.node;
    } else {
      const oldPiece = endPos.node.piece;
      const newStart = positionInBuffer(
        this.#buffers,
        oldPiece,
        endPos.remainder,
      );
      this.#tree.replaceNodePiece(
        endPos.node,
        createSubPiece(
          this.#buffers,
          oldPiece.bufferIndex,
          newStart,
          oldPiece.end,
          oldPiece.length - endPos.remainder,
        ),
      );
      nextBoundary = endPos.node;
    }

    for (let i = 0; i < nodesToDelete.length; i++) {
      this.#tree.deleteNode(nodesToDelete[i]);
    }

    if (
      prevBoundary !== this.#tree.sentinel &&
      nextBoundary !== this.#tree.sentinel
    ) {
      const merged = this.#fixCRLF(prevBoundary, nextBoundary);
      if (!merged) {
        this.#updateEolNormalizedAfterBoundaryEdit(prevBoundary, nextBoundary);
      }
    } else {
      this.#updateEolNormalizedAfterBoundaryEdit(prevBoundary, nextBoundary);
    }
  }

  /**
   * Creates an immutable point-in-time {@link ITextSnapshot} over the current
   * buffer contents, optionally prefixed with `bom`.
   */
  createSnapshot(bom = ""): ITextSnapshot {
    return createPieceTreeSnapshot(this.#tree, this.#buffers, bom);
  }

  /**
   * Tests whether this buffer has identical UTF-16 text content to `other`.
   */
  equal(other: PieceTreeBuffer): boolean {
    if (this === other) return true;
    return arePieceTreesEqual(
      this.#tree,
      this.#buffers,
      other.#tree,
      other.#buffers,
    );
  }

  // ---------------------------------------------------------------------------
  // Private helpers: cache, copy, add buffer, coalescing, CRLF maintenance
  // ---------------------------------------------------------------------------

  #invalidateCache(): void {
    this.#lastVisitedLine = { lineNumber: 0, value: "" };
  }

  #copyFrom(other: PieceTreeBuffer): void {
    this.#buffers = other.#buffers;
    this.#addBufferIndex = other.#addBufferIndex;
    this.#eol = other.#eol;
    this.#eolLength = other.#eolLength;
    this.#eolNormalized = other.#eolNormalized;
    this.#lastChangeBufferPos = null;
    this.#invalidateCache();
    this.#tree.copyFrom(other.#tree);
  }

  #getActiveAddBuffer(incomingLength: number): MutableStringBuffer {
    const current = this.#buffers[this.#addBufferIndex] as MutableStringBuffer;
    if (
      current.buffer.length > 0 &&
      current.buffer.length + incomingLength > AVERAGE_BUFFER_SIZE
    ) {
      const fresh: MutableStringBuffer = { buffer: "", lineStarts: [0] };
      this.#addBufferIndex = this.#buffers.length;
      this.#buffers.push(fresh);
      return fresh;
    }
    return current;
  }

  #appendSingleChunkToAddBuffer(text: string): Piece {
    const addBuf = this.#getActiveAddBuffer(text.length);
    const bufferIndex = this.#addBufferIndex;
    const baseOffset = addBuf.buffer.length;
    const startLine = addBuf.lineStarts.length - 1;
    const startColumn = baseOffset - addBuf.lineStarts[startLine];
    const start: BufferCursor = { line: startLine, column: startColumn };

    // Avoid creating a cross-append \r\n inside the add buffer if the previous
    // entry ended with \r and the new text starts with \n.
    if (
      baseOffset > 0 &&
      addBuf.buffer.charCodeAt(baseOffset - 1) === CHAR_CR &&
      text.charCodeAt(0) === CHAR_LF
    ) {
      const fresh: MutableStringBuffer = { buffer: "", lineStarts: [0] };
      this.#addBufferIndex = this.#buffers.length;
      this.#buffers.push(fresh);
      return this.#appendSingleChunkToAddBuffer(text);
    }

    addBuf.buffer += text;
    const relStarts = computeLineStartsArray(text);
    for (let i = 1; i < relStarts.length; i++) {
      addBuf.lineStarts.push(baseOffset + relStarts[i]);
    }

    const endLine = addBuf.lineStarts.length - 1;
    const endColumn = addBuf.buffer.length - addBuf.lineStarts[endLine];
    const end: BufferCursor = { line: endLine, column: endColumn };
    this.#lastChangeBufferPos = end;

    return {
      bufferIndex,
      start,
      end,
      length: text.length,
      lineFeedCnt: relStarts.length - 1,
    };
  }

  #appendToAddBuffer(text: string): Piece[] {
    const chunks = splitIntoSafeChunks(text);
    const pieces: Piece[] = [];
    for (let i = 0; i < chunks.length; i++) {
      pieces.push(this.#appendSingleChunkToAddBuffer(chunks[i]));
    }
    return pieces;
  }

  #canCoalesceAppend(node: TreeNode, text: string): boolean {
    if (this.#lastChangeBufferPos === null) return false;
    const piece = node.piece;
    if (piece.bufferIndex !== this.#addBufferIndex) return false;
    if (
      piece.end.line !== this.#lastChangeBufferPos.line ||
      piece.end.column !== this.#lastChangeBufferPos.column
    ) {
      return false;
    }

    const addBuf = this.#buffers[this.#addBufferIndex] as MutableStringBuffer;
    if (addBuf.buffer.length + text.length > AVERAGE_BUFFER_SIZE) {
      return false;
    }

    // Do not coalesce if it would form a \r\n across the append boundary or with the next piece.
    if (
      pieceEndsWithCR(this.#buffers, piece) &&
      text.charCodeAt(0) === CHAR_LF
    ) {
      return false;
    }
    if (text.charCodeAt(text.length - 1) === CHAR_CR) {
      const next = this.#tree.nextNode(node);
      if (
        next !== this.#tree.sentinel &&
        pieceStartsWithLF(this.#buffers, next.piece)
      ) {
        return false;
      }
    }

    return true;
  }

  #coalesceAppend(node: TreeNode, text: string): void {
    const addBuf = this.#buffers[this.#addBufferIndex] as MutableStringBuffer;
    const baseOffset = addBuf.buffer.length;
    addBuf.buffer += text;

    const relStarts = computeLineStartsArray(text);
    for (let i = 1; i < relStarts.length; i++) {
      addBuf.lineStarts.push(baseOffset + relStarts[i]);
    }

    const addedLF = relStarts.length - 1;
    const endLine = addBuf.lineStarts.length - 1;
    const endColumn = addBuf.buffer.length - addBuf.lineStarts[endLine];
    const newEnd: BufferCursor = { line: endLine, column: endColumn };
    this.#lastChangeBufferPos = newEnd;

    const oldPiece = node.piece;
    this.#tree.replaceNodePiece(node, {
      bufferIndex: oldPiece.bufferIndex,
      start: oldPiece.start,
      end: newEnd,
      length: oldPiece.length + text.length,
      lineFeedCnt: oldPiece.lineFeedCnt + addedLF,
    });
  }

  /**
   * Maintains the invariant that no `\r\n` sequence is ever split across two
   * adjacent tree nodes. Returns the newly inserted `\r\n` node if a merge
   * occurred, or `null` otherwise.
   */
  #fixCRLF(prev: TreeNode, next: TreeNode): TreeNode | null {
    if (prev === this.#tree.sentinel || next === this.#tree.sentinel) {
      return null;
    }
    if (
      !pieceEndsWithCR(this.#buffers, prev.piece) ||
      !pieceStartsWithLF(this.#buffers, next.piece)
    ) {
      return null;
    }

    const prevBefore = this.#tree.prevNode(prev);
    const nextAfter = this.#tree.nextNode(next);

    let prevSurvives = false;
    if (prev.piece.length === 1) {
      this.#tree.deleteNode(prev);
    } else {
      const oldPrev = prev.piece;
      const newEnd = positionInBuffer(
        this.#buffers,
        oldPrev,
        oldPrev.length - 1,
      );
      this.#tree.replaceNodePiece(
        prev,
        createSubPiece(
          this.#buffers,
          oldPrev.bufferIndex,
          oldPrev.start,
          newEnd,
          oldPrev.length - 1,
        ),
      );
      prevSurvives = true;
    }

    let nextSurvives = false;
    if (next.piece.length === 1) {
      this.#tree.deleteNode(next);
    } else {
      const oldNext = next.piece;
      const newStart = positionInBuffer(this.#buffers, oldNext, 1);
      this.#tree.replaceNodePiece(
        next,
        createSubPiece(
          this.#buffers,
          oldNext.bufferIndex,
          newStart,
          oldNext.end,
          oldNext.length - 1,
        ),
      );
      nextSurvives = true;
    }

    const crlfPiece = this.#appendSingleChunkToAddBuffer("\r\n");
    this.#lastChangeBufferPos = null;

    if (this.#eol !== "\r\n") {
      this.#eolNormalized = false;
    }

    if (prevSurvives) {
      return this.#tree.insertRight(prev, crlfPiece);
    }
    if (nextSurvives) {
      return this.#tree.insertLeft(next, crlfPiece);
    }
    if (prevBefore !== this.#tree.sentinel) {
      return this.#tree.insertRight(prevBefore, crlfPiece);
    }
    if (nextAfter !== this.#tree.sentinel) {
      return this.#tree.insertLeft(nextAfter, crlfPiece);
    }
    return this.#tree.insertRight(this.#tree.sentinel, crlfPiece);
  }

  #updateEolNormalizedAfterBoundaryEdit(prev: TreeNode, next: TreeNode): void {
    if (!this.#eolNormalized) return;
    if (
      prev !== this.#tree.sentinel &&
      pieceEndsWithCR(this.#buffers, prev.piece)
    ) {
      this.#eolNormalized = false;
      return;
    }
    if (
      this.#eol === "\r\n" &&
      next !== this.#tree.sentinel &&
      pieceStartsWithLF(this.#buffers, next.piece)
    ) {
      this.#eolNormalized = false;
    }
  }
}
