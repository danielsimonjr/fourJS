/**
 * Red-Black Piece-Tree text buffer for the `@fourjs/ui` code editor subsystem.
 *
 * Original clean TypeScript implementation for fourJS. The Red-Black Piece Tree
 * data structure and piece-table algorithm design are inspired by VS Code's
 * MIT-licensed piece-tree text buffer architecture.
 */

import {
  EndOfLinePreference,
  EndOfLineSequence,
  type IRange,
  type ITextSnapshot,
  Position,
} from "./types.js";

/** Maximum target UTF-16 code-unit length for immutable and append buffers. */
const AVERAGE_BUFFER_SIZE = 65535;

/** UTF-16 code unit for carriage return (`\r`). */
const CHAR_CR = 13;

/** UTF-16 code unit for line feed (`\n`). */
const CHAR_LF = 10;

/** Lower bound of UTF-16 high-surrogate code units. */
const HIGH_SURROGATE_START = 0xd800;

/** Upper bound of UTF-16 high-surrogate code units. */
const HIGH_SURROGATE_END = 0xdbff;

/** Black Red-Black tree node color. */
const NODE_BLACK = 0;

/** Red Red-Black tree node color. */
const NODE_RED = 1;

type NodeColor = typeof NODE_BLACK | typeof NODE_RED;

/**
 * Immutable text chunk paired with its precomputed 0-based line-start offset table.
 */
export interface PieceTreeChunk {
  /** Chunk UTF-16 text content. */
  readonly buffer: string;
  /** Zero-based UTF-16 offsets of each line start within {@link buffer}. */
  readonly lineStarts: Uint32Array | readonly number[];
}

interface MutableStringBuffer {
  buffer: string;
  lineStarts: number[];
}

interface InternalStringBuffer {
  buffer: string;
  lineStarts: Uint32Array | number[];
}

interface BufferCursor {
  /** 0-based line index into the owning buffer's lineStarts table. */
  readonly line: number;
  /** 0-based UTF-16 column offset from the start of that line. */
  readonly column: number;
}

interface Piece {
  readonly bufferIndex: number;
  readonly start: BufferCursor;
  readonly end: BufferCursor;
  readonly length: number;
  readonly lineFeedCnt: number;
}

interface LineStartsResult {
  readonly lineStarts: Uint32Array;
  readonly cr: number;
  readonly lf: number;
  readonly crlf: number;
}

interface NodePosition {
  readonly node: TreeNode;
  readonly remainder: number;
  readonly nodeStartOffset: number;
}

interface SnapshotEntry {
  readonly buffer: InternalStringBuffer;
  readonly startOffset: number;
  readonly endOffset: number;
}

class TreeNode {
  parent: TreeNode;
  left: TreeNode;
  right: TreeNode;
  color: NodeColor;
  piece: Piece;
  size_left: number;
  lf_left: number;

  constructor(piece: Piece, color: NodeColor, sentinel?: TreeNode) {
    this.piece = piece;
    this.color = color;
    this.size_left = 0;
    this.lf_left = 0;
    if (sentinel) {
      this.parent = sentinel;
      this.left = sentinel;
      this.right = sentinel;
    } else {
      this.parent = this;
      this.left = this;
      this.right = this;
    }
  }
}

function createSentinel(): TreeNode {
  const emptyPiece: Piece = {
    bufferIndex: 0,
    start: { line: 0, column: 0 },
    end: { line: 0, column: 0 },
    length: 0,
    lineFeedCnt: 0,
  };
  return new TreeNode(emptyPiece, NODE_BLACK);
}

function isHighSurrogate(code: number): boolean {
  return code >= HIGH_SURROGATE_START && code <= HIGH_SURROGATE_END;
}

function computeLineStarts(str: string): LineStartsResult {
  const starts: number[] = [0];
  let cr = 0;
  let lf = 0;
  let crlf = 0;
  const len = str.length;

  for (let i = 0; i < len; i++) {
    const chr = str.charCodeAt(i);
    if (chr === CHAR_CR) {
      if (i + 1 < len && str.charCodeAt(i + 1) === CHAR_LF) {
        crlf++;
        starts.push(i + 2);
        i++;
      } else {
        cr++;
        starts.push(i + 1);
      }
    } else if (chr === CHAR_LF) {
      lf++;
      starts.push(i + 1);
    }
  }

  return {
    lineStarts: Uint32Array.from(starts),
    cr,
    lf,
    crlf,
  };
}

function computeLineStartsArray(str: string): number[] {
  const starts: number[] = [0];
  const len = str.length;

  for (let i = 0; i < len; i++) {
    const chr = str.charCodeAt(i);
    if (chr === CHAR_CR) {
      if (i + 1 < len && str.charCodeAt(i + 1) === CHAR_LF) {
        starts.push(i + 2);
        i++;
      } else {
        starts.push(i + 1);
      }
    } else if (chr === CHAR_LF) {
      starts.push(i + 1);
    }
  }

  return starts;
}

function stripTrailingEol(line: string): string {
  const len = line.length;
  if (len === 0) return line;
  const last = line.charCodeAt(len - 1);
  if (last === CHAR_LF) {
    if (len >= 2 && line.charCodeAt(len - 2) === CHAR_CR) {
      return line.slice(0, len - 2);
    }
    return line.slice(0, len - 1);
  }
  if (last === CHAR_CR) {
    return line.slice(0, len - 1);
  }
  return line;
}

function normalizeTextEol(text: string, targetEol: "\n" | "\r\n"): string {
  if (targetEol === "\r\n") {
    return text.replace(/\r\n|\r|\n/g, "\r\n");
  }
  return text.replace(/\r\n|\r/g, "\n");
}

function isTextNormalizedForEol(text: string, eol: "\n" | "\r\n"): boolean {
  const len = text.length;
  if (eol === "\n") {
    return !text.includes("\r");
  }
  for (let i = 0; i < len; i++) {
    const c = text.charCodeAt(i);
    if (c === CHAR_CR) {
      if (i + 1 < len && text.charCodeAt(i + 1) === CHAR_LF) {
        i++;
      } else {
        return false;
      }
    } else if (c === CHAR_LF) {
      return false;
    }
  }
  return true;
}

function splitIntoSafeChunks(text: string): string[] {
  if (text.length <= AVERAGE_BUFFER_SIZE) {
    return text.length === 0 ? [] : [text];
  }
  const chunks: string[] = [];
  let offset = 0;
  const total = text.length;
  while (offset < total) {
    let end = Math.min(offset + AVERAGE_BUFFER_SIZE, total);
    if (end < total) {
      const lastChar = text.charCodeAt(end - 1);
      if (lastChar === CHAR_CR || isHighSurrogate(lastChar)) {
        end--;
      }
    }
    chunks.push(text.slice(offset, end));
    offset = end;
  }
  return chunks;
}

/**
 * Incremental builder that ingests text chunks, detects the dominant EOL
 * sequence, splits oversized chunks safely across `\r\n` and UTF-16 surrogate
 * pair boundaries, and constructs a {@link PieceTreeBuffer}.
 */
export class PieceTreeBuilder {
  readonly #chunks: PieceTreeChunk[] = [];
  #pendingPrefix = "";
  #crCount = 0;
  #lfCount = 0;
  #crlfCount = 0;

  /**
   * Appends a text chunk to the builder. Large chunks are split at 64 KiB
   * boundaries without breaking `\r\n` pairs or UTF-16 surrogate pairs.
   */
  acceptChunk(chunk: string): void {
    if (chunk.length === 0) return;

    const text = this.#pendingPrefix + chunk;
    this.#pendingPrefix = "";

    let offset = 0;
    const total = text.length;
    while (total - offset > AVERAGE_BUFFER_SIZE) {
      let end = offset + AVERAGE_BUFFER_SIZE;
      const lastChar = text.charCodeAt(end - 1);
      if (lastChar === CHAR_CR || isHighSurrogate(lastChar)) {
        end--;
      }
      this.#pushChunk(text.slice(offset, end));
      offset = end;
    }

    const tail = offset === 0 ? text : text.slice(offset);
    const tailLast = tail.charCodeAt(tail.length - 1);
    if (tailLast === CHAR_CR || isHighSurrogate(tailLast)) {
      this.#pendingPrefix = tail.charAt(tail.length - 1);
      if (tail.length > 1) {
        this.#pushChunk(tail.slice(0, tail.length - 1));
      }
    } else {
      this.#pushChunk(tail);
    }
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
    if (this.#pendingPrefix.length > 0) {
      const pending = this.#pendingPrefix;
      this.#pendingPrefix = "";
      this.#pushChunk(pending);
    }

    const eol = this.#detectEol(defaultEol);
    const alreadyNormalized =
      (eol === "\r\n" && this.#lfCount === 0 && this.#crCount === 0) ||
      (eol === "\n" && this.#crlfCount === 0 && this.#crCount === 0);

    if (!normalizeEol || alreadyNormalized) {
      return new PieceTreeBuffer(this.#chunks.slice(), eol, alreadyNormalized);
    }

    const normalizedChunks: PieceTreeChunk[] = [];
    for (let i = 0; i < this.#chunks.length; i++) {
      const normalized = normalizeTextEol(this.#chunks[i].buffer, eol);
      const parts = splitIntoSafeChunks(normalized);
      for (let j = 0; j < parts.length; j++) {
        const { lineStarts } = computeLineStarts(parts[j]);
        normalizedChunks.push({ buffer: parts[j], lineStarts });
      }
    }

    return new PieceTreeBuffer(normalizedChunks, eol, true);
  }

  #pushChunk(text: string): void {
    const { lineStarts, cr, lf, crlf } = computeLineStarts(text);
    this.#crCount += cr;
    this.#lfCount += lf;
    this.#crlfCount += crlf;
    this.#chunks.push({ buffer: text, lineStarts });
  }

  #detectEol(defaultEol: EndOfLineSequence): "\n" | "\r\n" {
    const total = this.#crCount + this.#lfCount + this.#crlfCount;
    const fallback = defaultEol === EndOfLineSequence.CRLF ? "\r\n" : "\n";
    if (total === 0) return fallback;
    if (this.#crCount > total / 2) return fallback;
    if (this.#crlfCount > total / 2) return "\r\n";
    return "\n";
  }
}

/**
 * Red-Black Piece-Tree text buffer supporting O(log N) positional lookups,
 * insertions, deletions, line queries, and point-in-time snapshots.
 */
export class PieceTreeBuffer {
  readonly #sentinel: TreeNode;
  #root: TreeNode;
  #buffers: InternalStringBuffer[];
  #addBufferIndex: number;
  #eol: "\n" | "\r\n";
  #eolLength: number;
  #eolNormalized: boolean;
  #length: number;
  #lineCnt: number;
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
    this.#sentinel = createSentinel();
    this.#root = this.#sentinel;
    this.#buffers = [{ buffer: "", lineStarts: [0] }];
    this.#addBufferIndex = 0;
    this.#eol = eol;
    this.#eolLength = eol.length;
    this.#eolNormalized = eolNormalized;
    this.#length = 0;
    this.#lineCnt = 1;
    this.#lastChangeBufferPos = null;
    this.#lastVisitedLine = { lineNumber: 0, value: "" };

    let lastNode: TreeNode = this.#sentinel;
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

      const inserted = this.#insertRight(lastNode, piece);
      if (lastNode !== this.#sentinel) {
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
    let curr = this.#leftest(this.#root);
    while (curr !== this.#sentinel) {
      const text = this.#getPieceContent(curr.piece);
      builder.acceptChunk(normalizeTextEol(text, newEol));
      curr = this.#nextNode(curr);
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
    return this.#lineCnt;
  }

  /**
   * Returns the total UTF-16 code-unit length of the buffer, including EOLs.
   */
  getLength(): number {
    return this.#length;
  }

  /**
   * Returns the content of the 1-based line `lineNumber`, excluding any
   * trailing `\r` or `\n` characters.
   */
  getLineContent(lineNumber: number): string {
    if (lineNumber < 1 || lineNumber > this.#lineCnt) {
      return "";
    }
    if (this.#lastVisitedLine.lineNumber === lineNumber) {
      return this.#lastVisitedLine.value;
    }

    let value: string;
    if (this.#eolNormalized) {
      const trim = lineNumber === this.#lineCnt ? 0 : this.#eolLength;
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
      lineNumber > this.#lineCnt ||
      this.#root === this.#sentinel
    ) {
      return 0;
    }

    const rawLength = this.#getLineRawLength(lineNumber);
    if (lineNumber === this.#lineCnt) {
      return rawLength;
    }
    if (this.#eolNormalized) {
      return Math.max(0, rawLength - this.#eolLength);
    }

    const eolLen = this.#getLineEolLength(lineNumber);
    return Math.max(0, rawLength - eolLen);
  }

  /**
   * Returns the raw text of the 1-based line `lineNumber` (including its
   * trailing EOL), optionally trimming `endOffset` UTF-16 code units from the end.
   */
  getLineRawContent(lineNumber: number, endOffset = 0): string {
    if (
      lineNumber < 1 ||
      lineNumber > this.#lineCnt ||
      this.#root === this.#sentinel
    ) {
      return "";
    }

    const trim = endOffset > 0 ? endOffset : 0;

    if (lineNumber === 1) {
      let curr = this.#leftest(this.#root);
      const firstPiece = curr.piece;
      if (firstPiece.lineFeedCnt >= 1) {
        const endInPiece = this.#getAccumulatedValue(firstPiece, 1);
        const startOff = this.#pieceStartOffset(firstPiece);
        const sliceLen = Math.max(0, endInPiece - trim);
        return this.#buffers[firstPiece.bufferIndex].buffer.slice(
          startOff,
          startOff + sliceLen,
        );
      }

      let result = this.#getPieceContent(firstPiece);
      curr = this.#nextNode(curr);
      while (curr !== this.#sentinel) {
        const piece = curr.piece;
        if (piece.lineFeedCnt >= 1) {
          const endInPiece = this.#getAccumulatedValue(piece, 1);
          const startOff = this.#pieceStartOffset(piece);
          result += this.#buffers[piece.bufferIndex].buffer.slice(
            startOff,
            startOff + endInPiece,
          );
          break;
        }
        result += this.#getPieceContent(piece);
        curr = this.#nextNode(curr);
      }
      return trim > 0
        ? result.slice(0, Math.max(0, result.length - trim))
        : result;
    }

    const found = this.#findLineStartNode(lineNumber - 1);
    let curr = found.node;
    const startPiece = curr.piece;
    const startInPiece = this.#getAccumulatedValue(startPiece, found.lfIndex);

    if (found.lfIndex < startPiece.lineFeedCnt) {
      const endInPiece = this.#getAccumulatedValue(
        startPiece,
        found.lfIndex + 1,
      );
      const pieceStart = this.#pieceStartOffset(startPiece);
      const sliceLen = Math.max(0, endInPiece - startInPiece - trim);
      return this.#buffers[startPiece.bufferIndex].buffer.slice(
        pieceStart + startInPiece,
        pieceStart + startInPiece + sliceLen,
      );
    }

    let result = "";
    if (startInPiece < startPiece.length) {
      const pieceStart = this.#pieceStartOffset(startPiece);
      result = this.#buffers[startPiece.bufferIndex].buffer.slice(
        pieceStart + startInPiece,
        pieceStart + startPiece.length,
      );
    }

    curr = this.#nextNode(curr);
    while (curr !== this.#sentinel) {
      const piece = curr.piece;
      if (piece.lineFeedCnt >= 1) {
        const endInPiece = this.#getAccumulatedValue(piece, 1);
        const pieceStart = this.#pieceStartOffset(piece);
        result += this.#buffers[piece.bufferIndex].buffer.slice(
          pieceStart,
          pieceStart + endInPiece,
        );
        break;
      }
      result += this.#getPieceContent(piece);
      curr = this.#nextNode(curr);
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
      lineNumber > this.#lineCnt ||
      index < 0 ||
      this.#root === this.#sentinel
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
      curr = this.#leftest(this.#root);
      offsetInPiece = 0;
    } else {
      const found = this.#findLineStartNode(lineNumber - 1);
      curr = found.node;
      offsetInPiece = this.#getAccumulatedValue(curr.piece, found.lfIndex);
    }

    let remaining = index;
    while (curr !== this.#sentinel) {
      const avail = curr.piece.length - offsetInPiece;
      if (remaining < avail) {
        const bufOffset =
          this.#pieceStartOffset(curr.piece) + offsetInPiece + remaining;
        return this.#buffers[curr.piece.bufferIndex].buffer.charCodeAt(
          bufOffset,
        );
      }
      remaining -= avail;
      offsetInPiece = 0;
      curr = this.#nextNode(curr);
    }

    return 0;
  }

  /**
   * Returns all lines in the buffer as an array of strings without EOLs.
   */
  getLinesContent(): string[] {
    if (this.#root === this.#sentinel) {
      return [""];
    }

    const lines: string[] = [];
    let currentLine = "";
    let curr = this.#leftest(this.#root);

    while (curr !== this.#sentinel) {
      const piece = curr.piece;
      const buf = this.#buffers[piece.bufferIndex];
      const text = buf.buffer;
      const lineStarts = buf.lineStarts;
      const pieceStart = this.#pieceStartOffset(piece);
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

        const tailOffset = this.#getAccumulatedValue(piece, piece.lineFeedCnt);
        currentLine =
          tailOffset < piece.length
            ? text.slice(pieceStart + tailOffset, pieceEnd)
            : "";
      }

      curr = this.#nextNode(curr);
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
    if (this.#length === 0) return "";

    const startOffset = this.getOffsetAt(
      range.startLineNumber,
      range.startColumn,
    );
    const endOffset = this.getOffsetAt(range.endLineNumber, range.endColumn);
    if (endOffset <= startOffset) return "";

    const raw = this.#getSubstringByOffsets(startOffset, endOffset);
    return this.#applyEolPreference(raw, eol);
  }

  /**
   * Returns the complete text of the buffer, converting EOL sequences according
   * to `eol`.
   */
  getValue(eol: EndOfLinePreference = EndOfLinePreference.TextDefined): string {
    if (this.#length === 0) return "";

    const parts: string[] = [];
    let curr = this.#leftest(this.#root);
    while (curr !== this.#sentinel) {
      parts.push(this.#getPieceContent(curr.piece));
      curr = this.#nextNode(curr);
    }
    return this.#applyEolPreference(parts.join(""), eol);
  }

  /**
   * Converts a 1-based `(lineNumber, column)` coordinate into a 0-based UTF-16
   * offset within the buffer.
   */
  getOffsetAt(lineNumber: number, column: number): number {
    if (this.#root === this.#sentinel) {
      return 0;
    }

    const clampedLine = Math.max(1, Math.min(this.#lineCnt, lineNumber));
    const lineStartOffset = this.#getLineStartOffset(clampedLine);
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
    if (this.#root === this.#sentinel) {
      return new Position(1, 1);
    }

    const clamped = Math.max(0, Math.min(this.#length, Math.floor(offset)));
    if (clamped === 0) {
      return new Position(1, 1);
    }

    let curr = this.#root;
    let remainder = clamped;
    let lfBeforeNode = 0;

    while (curr !== this.#sentinel) {
      if (curr.size_left > remainder) {
        curr = curr.left;
      } else {
        remainder -= curr.size_left;
        lfBeforeNode += curr.lf_left;
        if (
          remainder < curr.piece.length ||
          (remainder === curr.piece.length && curr.right === this.#sentinel)
        ) {
          break;
        }
        remainder -= curr.piece.length;
        lfBeforeNode += curr.piece.lineFeedCnt;
        curr = curr.right;
      }
    }

    const piece = curr.piece;
    if (remainder === piece.length && this.#pieceEndsWithSplitCR(piece)) {
      return new Position(lfBeforeNode + piece.lineFeedCnt + 1, 1);
    }

    const buf = this.#buffers[piece.bufferIndex];
    const pieceStart = this.#pieceStartOffset(piece);
    const targetOffset = pieceStart + remainder;
    const foundLine = this.#findLineIndexInBuffer(
      buf.lineStarts,
      piece.start.line,
      piece.end.line,
      targetOffset,
    );
    const localLineIndex = foundLine - piece.start.line;
    const lineNumber = lfBeforeNode + localLineIndex + 1;

    let column: number;
    if (localLineIndex === 0) {
      const lineStartOffset = this.#getLineStartOffset(lineNumber);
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
    const clampedOffset = Math.max(0, Math.min(this.#length, offset));

    let text = value;
    if (!eolNormalized) {
      text = normalizeTextEol(text, this.#eol);
    } else if (
      this.#eolNormalized &&
      !isTextNormalizedForEol(text, this.#eol)
    ) {
      this.#eolNormalized = false;
    }

    if (this.#root === this.#sentinel) {
      const pieces = this.#appendToAddBuffer(text);
      let last: TreeNode = this.#sentinel;
      for (let i = 0; i < pieces.length; i++) {
        last = this.#insertRight(last, pieces[i]);
      }
      return;
    }

    const pos = this.#nodeAt(clampedOffset);

    // Fast path: coalesce sequential typing at the end of the last inserted piece.
    if (text.length <= AVERAGE_BUFFER_SIZE) {
      let candidate: TreeNode | null = null;
      if (pos.remainder === pos.node.piece.length) {
        candidate = pos.node;
      } else if (pos.remainder === 0) {
        const prev = this.#prevNode(pos.node);
        if (prev !== this.#sentinel) {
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
      const prev = this.#prevNode(pos.node);
      const firstInserted = this.#insertLeft(pos.node, pieces[0]);
      let lastInserted = firstInserted;
      for (let i = 1; i < pieces.length; i++) {
        lastInserted = this.#insertRight(lastInserted, pieces[i]);
      }
      if (prev !== this.#sentinel) {
        const fixed = this.#fixCRLF(prev, firstInserted);
        if (fixed && lastInserted === firstInserted) {
          lastInserted = fixed;
        }
      }
      this.#fixCRLF(lastInserted, pos.node);
      return;
    }

    if (pos.remainder === pos.node.piece.length) {
      const next = this.#nextNode(pos.node);
      const firstInserted = this.#insertRight(pos.node, pieces[0]);
      let lastInserted = firstInserted;
      for (let i = 1; i < pieces.length; i++) {
        lastInserted = this.#insertRight(lastInserted, pieces[i]);
      }
      const fixedFirst = this.#fixCRLF(pos.node, firstInserted);
      if (fixedFirst && lastInserted === firstInserted) {
        lastInserted = fixedFirst;
      }
      if (next !== this.#sentinel) {
        this.#fixCRLF(lastInserted, next);
      }
      return;
    }

    // Split existing piece at pos.remainder.
    const oldPiece = pos.node.piece;
    const splitCursor = this.#positionInBuffer(oldPiece, pos.remainder);

    const leftPiece: Piece = {
      bufferIndex: oldPiece.bufferIndex,
      start: oldPiece.start,
      end: splitCursor,
      length: pos.remainder,
      lineFeedCnt: this.#getLineFeedCnt(
        oldPiece.bufferIndex,
        oldPiece.start,
        splitCursor,
      ),
    };
    const rightPiece: Piece = {
      bufferIndex: oldPiece.bufferIndex,
      start: splitCursor,
      end: oldPiece.end,
      length: oldPiece.length - pos.remainder,
      lineFeedCnt: this.#getLineFeedCnt(
        oldPiece.bufferIndex,
        splitCursor,
        oldPiece.end,
      ),
    };

    if (
      this.#pieceEndsWithCR(leftPiece) &&
      this.#pieceStartsWithLF(rightPiece)
    ) {
      this.#eolNormalized = false;
    }

    this.#replaceNodePiece(pos.node, leftPiece);

    const firstInserted = this.#insertRight(pos.node, pieces[0]);
    let lastInserted = firstInserted;
    for (let i = 1; i < pieces.length; i++) {
      lastInserted = this.#insertRight(lastInserted, pieces[i]);
    }
    const rightNode = this.#insertRight(lastInserted, rightPiece);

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

    if (count <= 0 || this.#root === this.#sentinel) {
      return;
    }

    const clampedOffset = Math.max(0, Math.min(this.#length, offset));
    const clampedCount = Math.min(count, this.#length - clampedOffset);
    if (clampedCount <= 0) {
      return;
    }

    if (clampedOffset === 0 && clampedCount === this.#length) {
      this.#root = this.#sentinel;
      this.#length = 0;
      this.#lineCnt = 1;
      return;
    }

    const startPos = this.#nodeAt(clampedOffset);
    const endPos = this.#nodeAt(clampedOffset + clampedCount);

    // Single-node deletion.
    if (startPos.node === endPos.node) {
      const node = startPos.node;
      const oldPiece = node.piece;

      if (startPos.remainder === 0 && endPos.remainder === oldPiece.length) {
        const prev = this.#prevNode(node);
        const next = this.#nextNode(node);
        this.#deleteNode(node);
        if (prev !== this.#sentinel && next !== this.#sentinel) {
          this.#fixCRLF(prev, next);
        }
        return;
      }

      if (startPos.remainder === 0) {
        const prev = this.#prevNode(node);
        const newStart = this.#positionInBuffer(oldPiece, endPos.remainder);
        const trimmed: Piece = {
          bufferIndex: oldPiece.bufferIndex,
          start: newStart,
          end: oldPiece.end,
          length: oldPiece.length - endPos.remainder,
          lineFeedCnt: this.#getLineFeedCnt(
            oldPiece.bufferIndex,
            newStart,
            oldPiece.end,
          ),
        };
        this.#replaceNodePiece(node, trimmed);
        if (prev !== this.#sentinel) {
          this.#fixCRLF(prev, node);
        }
        this.#updateEolNormalizedAfterBoundaryEdit(prev, node);
        return;
      }

      if (endPos.remainder === oldPiece.length) {
        const next = this.#nextNode(node);
        const newEnd = this.#positionInBuffer(oldPiece, startPos.remainder);
        const trimmed: Piece = {
          bufferIndex: oldPiece.bufferIndex,
          start: oldPiece.start,
          end: newEnd,
          length: startPos.remainder,
          lineFeedCnt: this.#getLineFeedCnt(
            oldPiece.bufferIndex,
            oldPiece.start,
            newEnd,
          ),
        };
        this.#replaceNodePiece(node, trimmed);
        if (next !== this.#sentinel) {
          this.#fixCRLF(node, next);
        }
        this.#updateEolNormalizedAfterBoundaryEdit(node, next);
        return;
      }

      // Middle deletion splits the piece into left + right.
      const leftEnd = this.#positionInBuffer(oldPiece, startPos.remainder);
      const rightStart = this.#positionInBuffer(oldPiece, endPos.remainder);

      const leftPiece: Piece = {
        bufferIndex: oldPiece.bufferIndex,
        start: oldPiece.start,
        end: leftEnd,
        length: startPos.remainder,
        lineFeedCnt: this.#getLineFeedCnt(
          oldPiece.bufferIndex,
          oldPiece.start,
          leftEnd,
        ),
      };
      const rightPiece: Piece = {
        bufferIndex: oldPiece.bufferIndex,
        start: rightStart,
        end: oldPiece.end,
        length: oldPiece.length - endPos.remainder,
        lineFeedCnt: this.#getLineFeedCnt(
          oldPiece.bufferIndex,
          rightStart,
          oldPiece.end,
        ),
      };

      this.#replaceNodePiece(node, leftPiece);
      const rightNode = this.#insertRight(node, rightPiece);
      const merged = this.#fixCRLF(node, rightNode);
      if (!merged) {
        this.#updateEolNormalizedAfterBoundaryEdit(node, rightNode);
      }
      return;
    }

    // Multi-node deletion.
    const nodesToDelete: TreeNode[] = [];
    let walk = this.#nextNode(startPos.node);
    while (walk !== endPos.node && walk !== this.#sentinel) {
      nodesToDelete.push(walk);
      walk = this.#nextNode(walk);
    }

    let prevBoundary: TreeNode;
    if (startPos.remainder === 0) {
      prevBoundary = this.#prevNode(startPos.node);
      nodesToDelete.push(startPos.node);
    } else {
      const oldPiece = startPos.node.piece;
      const newEnd = this.#positionInBuffer(oldPiece, startPos.remainder);
      this.#replaceNodePiece(startPos.node, {
        bufferIndex: oldPiece.bufferIndex,
        start: oldPiece.start,
        end: newEnd,
        length: startPos.remainder,
        lineFeedCnt: this.#getLineFeedCnt(
          oldPiece.bufferIndex,
          oldPiece.start,
          newEnd,
        ),
      });
      prevBoundary = startPos.node;
    }

    let nextBoundary: TreeNode;
    if (endPos.remainder === endPos.node.piece.length) {
      nextBoundary = this.#nextNode(endPos.node);
      nodesToDelete.push(endPos.node);
    } else if (endPos.remainder === 0) {
      nextBoundary = endPos.node;
    } else {
      const oldPiece = endPos.node.piece;
      const newStart = this.#positionInBuffer(oldPiece, endPos.remainder);
      this.#replaceNodePiece(endPos.node, {
        bufferIndex: oldPiece.bufferIndex,
        start: newStart,
        end: oldPiece.end,
        length: oldPiece.length - endPos.remainder,
        lineFeedCnt: this.#getLineFeedCnt(
          oldPiece.bufferIndex,
          newStart,
          oldPiece.end,
        ),
      });
      nextBoundary = endPos.node;
    }

    for (let i = 0; i < nodesToDelete.length; i++) {
      this.#deleteNode(nodesToDelete[i]);
    }

    if (prevBoundary !== this.#sentinel && nextBoundary !== this.#sentinel) {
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
    const entries: SnapshotEntry[] = [];
    let curr = this.#leftest(this.#root);
    while (curr !== this.#sentinel) {
      const piece = curr.piece;
      const startOffset = this.#pieceStartOffset(piece);
      entries.push({
        buffer: this.#buffers[piece.bufferIndex],
        startOffset,
        endOffset: startOffset + piece.length,
      });
      curr = this.#nextNode(curr);
    }

    let index = 0;
    let bomPending = bom.length > 0;

    return {
      read(): string | null {
        if (entries.length === 0) {
          if (bomPending) {
            bomPending = false;
            return bom;
          }
          return null;
        }
        if (index >= entries.length) {
          return null;
        }
        const entry = entries[index++];
        const chunk = entry.buffer.buffer.slice(
          entry.startOffset,
          entry.endOffset,
        );
        if (bomPending) {
          bomPending = false;
          return bom + chunk;
        }
        return chunk;
      },
    };
  }

  /**
   * Tests whether this buffer has identical UTF-16 text content to `other`.
   */
  equal(other: PieceTreeBuffer): boolean {
    if (this === other) return true;
    if (this.#length !== other.#length) return false;
    if (this.#lineCnt !== other.#lineCnt) return false;
    if (this.#length === 0) return true;

    let nodeA = this.#leftest(this.#root);
    let nodeB = other.#leftest(other.#root);
    let offA = 0;
    let offB = 0;

    while (nodeA !== this.#sentinel && nodeB !== other.#sentinel) {
      const remA = nodeA.piece.length - offA;
      const remB = nodeB.piece.length - offB;
      const cmpLen = Math.min(remA, remB);

      const startA = this.#pieceStartOffset(nodeA.piece) + offA;
      const startB = other.#pieceStartOffset(nodeB.piece) + offB;
      const sliceA = this.#buffers[nodeA.piece.bufferIndex].buffer.slice(
        startA,
        startA + cmpLen,
      );
      const sliceB = other.#buffers[nodeB.piece.bufferIndex].buffer.slice(
        startB,
        startB + cmpLen,
      );

      if (sliceA !== sliceB) {
        return false;
      }

      offA += cmpLen;
      offB += cmpLen;

      if (offA === nodeA.piece.length) {
        nodeA = this.#nextNode(nodeA);
        offA = 0;
      }
      if (offB === nodeB.piece.length) {
        nodeB = other.#nextNode(nodeB);
        offB = 0;
      }
    }

    return nodeA === this.#sentinel && nodeB === other.#sentinel;
  }

  // ---------------------------------------------------------------------------
  // Private helpers: buffers, offsets, line queries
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
    this.#length = other.#length;
    this.#lineCnt = other.#lineCnt;
    this.#lastChangeBufferPos = null;
    this.#invalidateCache();

    // Clone nodes into this instance's sentinel-owned tree.
    this.#root = this.#cloneSubtree(
      other.#root,
      other.#sentinel,
      this.#sentinel,
    );
  }

  #cloneSubtree(
    src: TreeNode,
    srcSentinel: TreeNode,
    parent: TreeNode,
  ): TreeNode {
    if (src === srcSentinel) {
      return this.#sentinel;
    }
    const copy = new TreeNode(src.piece, src.color, this.#sentinel);
    copy.parent = parent;
    copy.size_left = src.size_left;
    copy.lf_left = src.lf_left;
    copy.left = this.#cloneSubtree(src.left, srcSentinel, copy);
    copy.right = this.#cloneSubtree(src.right, srcSentinel, copy);
    return copy;
  }

  #pieceStartOffset(piece: Piece): number {
    return (
      this.#buffers[piece.bufferIndex].lineStarts[piece.start.line] +
      piece.start.column
    );
  }

  #getPieceContent(piece: Piece): string {
    const start = this.#pieceStartOffset(piece);
    return this.#buffers[piece.bufferIndex].buffer.slice(
      start,
      start + piece.length,
    );
  }

  #pieceEndsWithSplitCR(piece: Piece): boolean {
    if (piece.end.column === 0) return false;
    const buf = this.#buffers[piece.bufferIndex];
    if (piece.end.line === buf.lineStarts.length - 1) return false;
    const endOffset = buf.lineStarts[piece.end.line] + piece.end.column;
    const nextLineStart = buf.lineStarts[piece.end.line + 1];
    return (
      nextLineStart === endOffset + 1 &&
      buf.buffer.charCodeAt(endOffset - 1) === CHAR_CR
    );
  }

  #pieceEndsWithCR(piece: Piece): boolean {
    const endOffset = this.#pieceStartOffset(piece) + piece.length;
    return (
      this.#buffers[piece.bufferIndex].buffer.charCodeAt(endOffset - 1) ===
      CHAR_CR
    );
  }

  #pieceStartsWithLF(piece: Piece): boolean {
    const startOffset = this.#pieceStartOffset(piece);
    return (
      this.#buffers[piece.bufferIndex].buffer.charCodeAt(startOffset) ===
      CHAR_LF
    );
  }

  #getLineFeedCnt(
    bufferIndex: number,
    start: BufferCursor,
    end: BufferCursor,
  ): number {
    if (end.column === 0) {
      return end.line - start.line;
    }
    const buf = this.#buffers[bufferIndex];
    const lineStarts = buf.lineStarts;
    if (end.line === lineStarts.length - 1) {
      return end.line - start.line;
    }
    const nextLineStartOffset = lineStarts[end.line + 1];
    const endOffset = lineStarts[end.line] + end.column;
    if (nextLineStartOffset > endOffset + 1) {
      return end.line - start.line;
    }
    if (buf.buffer.charCodeAt(endOffset - 1) === CHAR_CR) {
      return end.line - start.line + 1;
    }
    return end.line - start.line;
  }

  #getAccumulatedValue(piece: Piece, lineFeedIndex: number): number {
    const buf = this.#buffers[piece.bufferIndex];
    const pieceStart = buf.lineStarts[piece.start.line] + piece.start.column;
    const pieceEnd = pieceStart + piece.length;
    const targetStart = buf.lineStarts[piece.start.line + lineFeedIndex];
    if (targetStart > pieceEnd) {
      return piece.length;
    }
    return targetStart - pieceStart;
  }

  #findLineIndexInBuffer(
    lineStarts: Uint32Array | number[],
    lowLine: number,
    highLine: number,
    targetOffset: number,
  ): number {
    let low = lowLine;
    let high = highLine;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const midStart = lineStarts[mid];
      if (targetOffset < midStart) {
        high = mid - 1;
      } else if (mid + 1 <= highLine && targetOffset >= lineStarts[mid + 1]) {
        low = mid + 1;
      } else {
        return mid;
      }
    }
    return lowLine;
  }

  #positionInBuffer(piece: Piece, remainder: number): BufferCursor {
    const buf = this.#buffers[piece.bufferIndex];
    const targetOffset = this.#pieceStartOffset(piece) + remainder;
    const line = this.#findLineIndexInBuffer(
      buf.lineStarts,
      piece.start.line,
      piece.end.line,
      targetOffset,
    );
    return {
      line,
      column: targetOffset - buf.lineStarts[line],
    };
  }

  #nodeAt(offset: number): NodePosition {
    let curr = this.#root;
    let remaining = offset;
    let nodeStartOffset = 0;

    while (curr !== this.#sentinel) {
      if (curr.size_left > remaining) {
        curr = curr.left;
      } else {
        remaining -= curr.size_left;
        nodeStartOffset += curr.size_left;
        if (
          remaining < curr.piece.length ||
          (remaining === curr.piece.length && curr.right === this.#sentinel)
        ) {
          return { node: curr, remainder: remaining, nodeStartOffset };
        }
        remaining -= curr.piece.length;
        nodeStartOffset += curr.piece.length;
        curr = curr.right;
      }
    }

    return { node: this.#sentinel, remainder: 0, nodeStartOffset: 0 };
  }

  #findLineStartNode(lfTarget: number): {
    readonly node: TreeNode;
    readonly lfIndex: number;
    readonly nodeStartOffset: number;
  } {
    let curr = this.#root;
    let remainingLF = lfTarget;
    let nodeStartOffset = 0;

    while (curr !== this.#sentinel) {
      if (curr.lf_left >= remainingLF) {
        curr = curr.left;
      } else if (curr.lf_left + curr.piece.lineFeedCnt >= remainingLF) {
        nodeStartOffset += curr.size_left;
        return {
          node: curr,
          lfIndex: remainingLF - curr.lf_left,
          nodeStartOffset,
        };
      } else {
        remainingLF -= curr.lf_left + curr.piece.lineFeedCnt;
        nodeStartOffset += curr.size_left + curr.piece.length;
        curr = curr.right;
      }
    }

    return { node: this.#sentinel, lfIndex: 0, nodeStartOffset: 0 };
  }

  #getLineStartOffset(lineNumber: number): number {
    if (lineNumber <= 1) return 0;
    const found = this.#findLineStartNode(lineNumber - 1);
    return (
      found.nodeStartOffset +
      this.#getAccumulatedValue(found.node.piece, found.lfIndex)
    );
  }

  #getLineRawLength(lineNumber: number): number {
    const startOffset = this.#getLineStartOffset(lineNumber);
    const endOffset =
      lineNumber < this.#lineCnt
        ? this.#getLineStartOffset(lineNumber + 1)
        : this.#length;
    return endOffset - startOffset;
  }

  #getLineEolLength(lineNumber: number): number {
    // Only called when !this.#eolNormalized and lineNumber < this.#lineCnt.
    const nextLineStart = this.#getLineStartOffset(lineNumber + 1);
    const prevOffset = nextLineStart - 1;
    const lastChar = this.#charCodeAtOffset(prevOffset);
    if (lastChar === CHAR_LF && prevOffset > 0) {
      if (this.#charCodeAtOffset(prevOffset - 1) === CHAR_CR) {
        return 2;
      }
    }
    return 1;
  }

  #charCodeAtOffset(offset: number): number {
    const pos = this.#nodeAt(offset);
    const bufOffset = this.#pieceStartOffset(pos.node.piece) + pos.remainder;
    return this.#buffers[pos.node.piece.bufferIndex].buffer.charCodeAt(
      bufOffset,
    );
  }

  #getSubstringByOffsets(startOffset: number, endOffset: number): string {
    const startPos = this.#nodeAt(startOffset);
    let curr = startPos.node;
    let pieceOffset = startPos.remainder;
    let remaining = endOffset - startOffset;
    const parts: string[] = [];

    while (curr !== this.#sentinel && remaining > 0) {
      const avail = curr.piece.length - pieceOffset;
      const take = Math.min(avail, remaining);
      const bufStart = this.#pieceStartOffset(curr.piece) + pieceOffset;
      parts.push(
        this.#buffers[curr.piece.bufferIndex].buffer.slice(
          bufStart,
          bufStart + take,
        ),
      );
      remaining -= take;
      pieceOffset = 0;
      curr = this.#nextNode(curr);
    }

    return parts.join("");
  }

  #applyEolPreference(text: string, eol: EndOfLinePreference): string {
    if (eol === EndOfLinePreference.TextDefined) {
      return text;
    }
    if (eol === EndOfLinePreference.LF) {
      if (this.#eolNormalized && this.#eol === "\n") {
        return text;
      }
      return text.replace(/\r\n|\r/g, "\n");
    }
    if (this.#eolNormalized && this.#eol === "\r\n") {
      return text;
    }
    return text.replace(/\r\n|\r|\n/g, "\r\n");
  }

  // ---------------------------------------------------------------------------
  // Private helpers: add buffer & coalescing & CRLF boundary maintenance
  // ---------------------------------------------------------------------------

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
    if (this.#pieceEndsWithCR(piece) && text.charCodeAt(0) === CHAR_LF) {
      return false;
    }
    if (text.charCodeAt(text.length - 1) === CHAR_CR) {
      const next = this.#nextNode(node);
      if (next !== this.#sentinel && this.#pieceStartsWithLF(next.piece)) {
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
    node.piece = {
      bufferIndex: oldPiece.bufferIndex,
      start: oldPiece.start,
      end: newEnd,
      length: oldPiece.length + text.length,
      lineFeedCnt: oldPiece.lineFeedCnt + addedLF,
    };

    this.#updateTreeMetadata(node, text.length, addedLF);
    this.#length += text.length;
    this.#lineCnt += addedLF;
  }

  /**
   * Maintains the invariant that no `\r\n` sequence is ever split across two
   * adjacent tree nodes. Returns the newly inserted `\r\n` node if a merge
   * occurred, or `null` otherwise.
   */
  #fixCRLF(prev: TreeNode, next: TreeNode): TreeNode | null {
    if (prev === this.#sentinel || next === this.#sentinel) {
      return null;
    }
    if (
      !this.#pieceEndsWithCR(prev.piece) ||
      !this.#pieceStartsWithLF(next.piece)
    ) {
      return null;
    }

    const prevBefore = this.#prevNode(prev);
    const nextAfter = this.#nextNode(next);

    let prevSurvives = false;
    if (prev.piece.length === 1) {
      this.#deleteNode(prev);
    } else {
      const oldPrev = prev.piece;
      const newEnd = this.#positionInBuffer(oldPrev, oldPrev.length - 1);
      this.#replaceNodePiece(prev, {
        bufferIndex: oldPrev.bufferIndex,
        start: oldPrev.start,
        end: newEnd,
        length: oldPrev.length - 1,
        lineFeedCnt: this.#getLineFeedCnt(
          oldPrev.bufferIndex,
          oldPrev.start,
          newEnd,
        ),
      });
      prevSurvives = true;
    }

    let nextSurvives = false;
    if (next.piece.length === 1) {
      this.#deleteNode(next);
    } else {
      const oldNext = next.piece;
      const newStart = this.#positionInBuffer(oldNext, 1);
      this.#replaceNodePiece(next, {
        bufferIndex: oldNext.bufferIndex,
        start: newStart,
        end: oldNext.end,
        length: oldNext.length - 1,
        lineFeedCnt: this.#getLineFeedCnt(
          oldNext.bufferIndex,
          newStart,
          oldNext.end,
        ),
      });
      nextSurvives = true;
    }

    const crlfPiece = this.#appendSingleChunkToAddBuffer("\r\n");
    this.#lastChangeBufferPos = null;

    if (this.#eol !== "\r\n") {
      this.#eolNormalized = false;
    }

    if (prevSurvives) {
      return this.#insertRight(prev, crlfPiece);
    }
    if (nextSurvives) {
      return this.#insertLeft(next, crlfPiece);
    }
    if (prevBefore !== this.#sentinel) {
      return this.#insertRight(prevBefore, crlfPiece);
    }
    if (nextAfter !== this.#sentinel) {
      return this.#insertLeft(nextAfter, crlfPiece);
    }
    return this.#insertRight(this.#sentinel, crlfPiece);
  }

  #updateEolNormalizedAfterBoundaryEdit(prev: TreeNode, next: TreeNode): void {
    if (!this.#eolNormalized) return;
    if (prev !== this.#sentinel && this.#pieceEndsWithCR(prev.piece)) {
      this.#eolNormalized = false;
      return;
    }
    if (
      this.#eol === "\r\n" &&
      next !== this.#sentinel &&
      this.#pieceStartsWithLF(next.piece)
    ) {
      this.#eolNormalized = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers: Red-Black Tree operations
  // ---------------------------------------------------------------------------

  #leftest(node: TreeNode): TreeNode {
    let curr = node;
    while (curr !== this.#sentinel && curr.left !== this.#sentinel) {
      curr = curr.left;
    }
    return curr;
  }

  #rightest(node: TreeNode): TreeNode {
    let curr = node;
    while (curr !== this.#sentinel && curr.right !== this.#sentinel) {
      curr = curr.right;
    }
    return curr;
  }

  #nextNode(node: TreeNode): TreeNode {
    if (node.right !== this.#sentinel) {
      return this.#leftest(node.right);
    }
    let curr = node;
    while (curr.parent !== this.#sentinel) {
      if (curr.parent.left === curr) {
        return curr.parent;
      }
      curr = curr.parent;
    }
    return this.#sentinel;
  }

  #prevNode(node: TreeNode): TreeNode {
    if (node.left !== this.#sentinel) {
      return this.#rightest(node.left);
    }
    let curr = node;
    while (curr.parent !== this.#sentinel) {
      if (curr.parent.right === curr) {
        return curr.parent;
      }
      curr = curr.parent;
    }
    return this.#sentinel;
  }

  #updateTreeMetadata(
    node: TreeNode,
    delta: number,
    lineFeedCntDelta: number,
  ): void {
    let curr = node;
    while (curr !== this.#root) {
      if (curr.parent.left === curr) {
        curr.parent.size_left += delta;
        curr.parent.lf_left += lineFeedCntDelta;
      }
      curr = curr.parent;
    }
  }

  #replaceNodePiece(node: TreeNode, newPiece: Piece): void {
    const deltaLen = newPiece.length - node.piece.length;
    const deltaLF = newPiece.lineFeedCnt - node.piece.lineFeedCnt;
    node.piece = newPiece;
    this.#updateTreeMetadata(node, deltaLen, deltaLF);
    this.#length += deltaLen;
    this.#lineCnt += deltaLF;
  }

  #insertRight(node: TreeNode, piece: Piece): TreeNode {
    const z = new TreeNode(piece, NODE_RED, this.#sentinel);
    if (this.#root === this.#sentinel) {
      this.#root = z;
      z.color = NODE_BLACK;
    } else if (node.right === this.#sentinel) {
      node.right = z;
      z.parent = node;
    } else {
      const next = this.#leftest(node.right);
      next.left = z;
      z.parent = next;
    }

    this.#updateTreeMetadata(z, piece.length, piece.lineFeedCnt);
    this.#length += piece.length;
    this.#lineCnt += piece.lineFeedCnt;
    this.#fixInsert(z);
    return z;
  }

  #insertLeft(node: TreeNode, piece: Piece): TreeNode {
    const z = new TreeNode(piece, NODE_RED, this.#sentinel);
    if (node.left === this.#sentinel) {
      node.left = z;
      z.parent = node;
    } else {
      const prev = this.#rightest(node.left);
      prev.right = z;
      z.parent = prev;
    }

    this.#updateTreeMetadata(z, piece.length, piece.lineFeedCnt);
    this.#length += piece.length;
    this.#lineCnt += piece.lineFeedCnt;
    this.#fixInsert(z);
    return z;
  }

  #deleteNode(z: TreeNode): void {
    this.#length -= z.piece.length;
    this.#lineCnt -= z.piece.lineFeedCnt;
    this.#rbDelete(z);
  }

  #leftRotate(x: TreeNode): void {
    const y = x.right;
    y.size_left += x.size_left + x.piece.length;
    y.lf_left += x.lf_left + x.piece.lineFeedCnt;

    x.right = y.left;
    if (y.left !== this.#sentinel) {
      y.left.parent = x;
    }
    y.parent = x.parent;
    if (x.parent === this.#sentinel) {
      this.#root = y;
    } else if (x === x.parent.left) {
      x.parent.left = y;
    } else {
      x.parent.right = y;
    }
    y.left = x;
    x.parent = y;
  }

  #rightRotate(y: TreeNode): void {
    const x = y.left;
    y.size_left -= x.size_left + x.piece.length;
    y.lf_left -= x.lf_left + x.piece.lineFeedCnt;

    y.left = x.right;
    if (x.right !== this.#sentinel) {
      x.right.parent = y;
    }
    x.parent = y.parent;
    if (y.parent === this.#sentinel) {
      this.#root = x;
    } else if (y === y.parent.right) {
      y.parent.right = x;
    } else {
      y.parent.left = x;
    }
    x.right = y;
    y.parent = x;
  }

  #fixInsert(node: TreeNode): void {
    let z = node;
    while (z !== this.#root && z.parent.color === NODE_RED) {
      if (z.parent === z.parent.parent.left) {
        const uncle = z.parent.parent.right;
        if (uncle.color === NODE_RED) {
          z.parent.color = NODE_BLACK;
          uncle.color = NODE_BLACK;
          z.parent.parent.color = NODE_RED;
          z = z.parent.parent;
        } else {
          if (z === z.parent.right) {
            z = z.parent;
            this.#leftRotate(z);
          }
          z.parent.color = NODE_BLACK;
          z.parent.parent.color = NODE_RED;
          this.#rightRotate(z.parent.parent);
        }
      } else {
        const uncle = z.parent.parent.left;
        if (uncle.color === NODE_RED) {
          z.parent.color = NODE_BLACK;
          uncle.color = NODE_BLACK;
          z.parent.parent.color = NODE_RED;
          z = z.parent.parent;
        } else {
          if (z === z.parent.left) {
            z = z.parent;
            this.#rightRotate(z);
          }
          z.parent.color = NODE_BLACK;
          z.parent.parent.color = NODE_RED;
          this.#leftRotate(z.parent.parent);
        }
      }
    }
    this.#root.color = NODE_BLACK;
  }

  #transplant(u: TreeNode, v: TreeNode): void {
    if (u.parent === this.#sentinel) {
      this.#root = v;
    } else if (u === u.parent.left) {
      u.parent.left = v;
    } else {
      u.parent.right = v;
    }
    v.parent = u.parent;
  }

  #rbDelete(z: TreeNode): void {
    const sentinel = this.#sentinel;
    let y = z;
    let yOriginalColor = y.color;
    let x: TreeNode;

    if (z.left === sentinel) {
      x = z.right;
      this.#updateTreeMetadata(z, -z.piece.length, -z.piece.lineFeedCnt);
      this.#transplant(z, x);
    } else if (z.right === sentinel) {
      x = z.left;
      this.#updateTreeMetadata(z, -z.piece.length, -z.piece.lineFeedCnt);
      this.#transplant(z, x);
    } else {
      y = this.#leftest(z.right);
      yOriginalColor = y.color;
      x = y.right;

      if (y.parent === z) {
        this.#updateTreeMetadata(z, -z.piece.length, -z.piece.lineFeedCnt);
        x.parent = y;
      } else {
        let curr = y;
        while (curr !== z) {
          if (curr.parent.left === curr) {
            curr.parent.size_left -= y.piece.length;
            curr.parent.lf_left -= y.piece.lineFeedCnt;
          }
          curr = curr.parent;
        }
        this.#updateTreeMetadata(z, -z.piece.length, -z.piece.lineFeedCnt);

        this.#transplant(y, x);
        y.right = z.right;
        y.right.parent = y;
      }

      this.#transplant(z, y);
      y.left = z.left;
      y.left.parent = y;
      y.size_left = z.size_left;
      y.lf_left = z.lf_left;
      y.color = z.color;
    }

    z.parent = sentinel;
    z.left = sentinel;
    z.right = sentinel;

    if (yOriginalColor === NODE_BLACK) {
      this.#fixDelete(x);
    }

    // Restore sentinel invariants.
    sentinel.parent = sentinel;
    sentinel.left = sentinel;
    sentinel.right = sentinel;
    sentinel.color = NODE_BLACK;
    sentinel.size_left = 0;
    sentinel.lf_left = 0;

    if (this.#root !== sentinel) {
      this.#root.color = NODE_BLACK;
    }
  }

  #fixDelete(node: TreeNode): void {
    let x = node;
    while (x !== this.#root && x.color === NODE_BLACK) {
      if (x === x.parent.left) {
        let w = x.parent.right;
        if (w.color === NODE_RED) {
          w.color = NODE_BLACK;
          x.parent.color = NODE_RED;
          this.#leftRotate(x.parent);
          w = x.parent.right;
        }
        if (w.left.color === NODE_BLACK && w.right.color === NODE_BLACK) {
          w.color = NODE_RED;
          x = x.parent;
        } else {
          if (w.right.color === NODE_BLACK) {
            w.left.color = NODE_BLACK;
            w.color = NODE_RED;
            this.#rightRotate(w);
            w = x.parent.right;
          }
          w.color = x.parent.color;
          x.parent.color = NODE_BLACK;
          w.right.color = NODE_BLACK;
          this.#leftRotate(x.parent);
          x = this.#root;
        }
      } else {
        let w = x.parent.left;
        if (w.color === NODE_RED) {
          w.color = NODE_BLACK;
          x.parent.color = NODE_RED;
          this.#rightRotate(x.parent);
          w = x.parent.left;
        }
        if (w.right.color === NODE_BLACK && w.left.color === NODE_BLACK) {
          w.color = NODE_RED;
          x = x.parent;
        } else {
          if (w.left.color === NODE_BLACK) {
            w.right.color = NODE_BLACK;
            w.color = NODE_RED;
            this.#leftRotate(w);
            w = x.parent.left;
          }
          w.color = x.parent.color;
          x.parent.color = NODE_BLACK;
          w.left.color = NODE_BLACK;
          this.#rightRotate(x.parent);
          x = this.#root;
        }
      }
    }
    x.color = NODE_BLACK;
  }
}
