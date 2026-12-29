/**
 * Red-Black tree node, line-start helpers, buffer lookup primitives, chunk
 * builder, and Red-Black tree balancing operations for the `@fourjs/ui`
 * piece-tree text buffer.
 *
 * Original clean TypeScript implementation for fourJS. The Red-Black Piece Tree
 * data structure and piece-table algorithm design are inspired by VS Code's
 * MIT-licensed piece-tree text buffer architecture.
 */

import {
  EndOfLinePreference,
  EndOfLineSequence,
  type ITextSnapshot,
} from "./uri-events.js";

/** Maximum target UTF-16 code-unit length for immutable and append buffers. */
export const AVERAGE_BUFFER_SIZE = 65535;

/** UTF-16 code unit for carriage return (`\r`). */
export const CHAR_CR = 13;

/** UTF-16 code unit for line feed (`\n`). */
export const CHAR_LF = 10;

/** Lower bound of UTF-16 high-surrogate code units. */
const HIGH_SURROGATE_START = 0xd800;

/** Upper bound of UTF-16 high-surrogate code units. */
const HIGH_SURROGATE_END = 0xdbff;

/** Black Red-Black tree node color. */
export const NODE_BLACK = 0;

/** Red Red-Black tree node color. */
export const NODE_RED = 1;

/** Red-Black tree node color discriminant. */
export type NodeColor = typeof NODE_BLACK | typeof NODE_RED;

/**
 * Immutable text chunk paired with its precomputed 0-based line-start offset table.
 */
export interface PieceTreeChunk {
  /** Chunk UTF-16 text content. */
  readonly buffer: string;
  /** Zero-based UTF-16 offsets of each line start within {@link buffer}. */
  readonly lineStarts: Uint32Array | readonly number[];
}

/** Mutable append buffer storing dynamically inserted text and line starts. */
export interface MutableStringBuffer {
  buffer: string;
  lineStarts: number[];
}

/** Internal string buffer entry (immutable initial chunk or mutable add buffer). */
export interface InternalStringBuffer {
  buffer: string;
  lineStarts: Uint32Array | number[];
}

/** 0-based line/column cursor within an owning piece-tree string buffer. */
export interface BufferCursor {
  /** 0-based line index into the owning buffer's lineStarts table. */
  readonly line: number;
  /** 0-based UTF-16 column offset from the start of that line. */
  readonly column: number;
}

/** Contiguous text span referencing a slice of an internal string buffer. */
export interface Piece {
  readonly bufferIndex: number;
  readonly start: BufferCursor;
  readonly end: BufferCursor;
  readonly length: number;
  readonly lineFeedCnt: number;
}

/** Result of scanning line-start offsets and EOL frequencies in a string. */
export interface LineStartsResult {
  readonly lineStarts: Uint32Array;
  readonly cr: number;
  readonly lf: number;
  readonly crlf: number;
}

/** Located tree node together with in-piece remainder and document start offset. */
export interface NodePosition {
  readonly node: TreeNode;
  readonly remainder: number;
  readonly nodeStartOffset: number;
}

/** Located tree node containing a target line-feed boundary. */
export interface LineStartNodeResult {
  readonly node: TreeNode;
  readonly lfIndex: number;
  readonly nodeStartOffset: number;
}

/** Point-in-time slice descriptor captured for chunked snapshot reading. */
export interface SnapshotEntry {
  readonly buffer: InternalStringBuffer;
  readonly startOffset: number;
  readonly endOffset: number;
}

/** Finalized chunk array and EOL metadata produced by {@link PieceTreeChunkBuilder}. */
export interface BuiltPieceTreeChunks {
  readonly chunks: readonly PieceTreeChunk[];
  readonly eol: "\n" | "\r\n";
  readonly eolNormalized: boolean;
}

/**
 * Node in the Red-Black Piece Tree storing a {@link Piece} along with
 * augmented left-subtree UTF-16 length (`size_left`) and line-feed count
 * (`lf_left`).
 */
export class TreeNode {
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

/** Creates a self-referential black sentinel {@link TreeNode}. */
export function createSentinel(): TreeNode {
  const emptyPiece: Piece = {
    bufferIndex: 0,
    start: { line: 0, column: 0 },
    end: { line: 0, column: 0 },
    length: 0,
    lineFeedCnt: 0,
  };
  return new TreeNode(emptyPiece, NODE_BLACK);
}

/** Returns `true` if `code` is a UTF-16 high-surrogate code unit. */
export function isHighSurrogate(code: number): boolean {
  return code >= HIGH_SURROGATE_START && code <= HIGH_SURROGATE_END;
}

/**
 * Computes 0-based line-start offsets and counts of `\r`, `\n`, and `\r\n`
 * line breaks in `str`.
 */
export function computeLineStarts(str: string): LineStartsResult {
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

/** Computes 0-based line-start offsets as a mutable number array. */
export function computeLineStartsArray(str: string): number[] {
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

/** Strips a single trailing `\r\n`, `\n`, or `\r` from `line`. */
export function stripTrailingEol(line: string): string {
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

/** Normalizes all line breaks in `text` to `targetEol`. */
export function normalizeTextEol(
  text: string,
  targetEol: "\n" | "\r\n",
): string {
  if (targetEol === "\r\n") {
    return text.replace(/\r\n|\r|\n/g, "\r\n");
  }
  return text.replace(/\r\n|\r/g, "\n");
}

/** Returns `true` if every line break in `text` already matches `eol`. */
export function isTextNormalizedForEol(
  text: string,
  eol: "\n" | "\r\n",
): boolean {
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

/**
 * Splits `text` into chunks of at most {@link AVERAGE_BUFFER_SIZE} UTF-16 code
 * units without splitting `\r\n` pairs or UTF-16 surrogate pairs.
 */
export function splitIntoSafeChunks(text: string): string[] {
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
 * Incremental chunk ingester that detects dominant EOL sequences, splits
 * oversized chunks safely across `\r\n` and UTF-16 surrogate boundaries, and
 * emits normalized {@link BuiltPieceTreeChunks} data for `PieceTreeBuffer`.
 */
export class PieceTreeChunkBuilder {
  readonly #chunks: PieceTreeChunk[] = [];
  #pendingPrefix = "";
  #crCount = 0;
  #lfCount = 0;
  #crlfCount = 0;

  /**
   * Appends a text chunk, splitting at 64 KiB boundaries without breaking
   * `\r\n` or UTF-16 surrogate pairs.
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
   * Finalizes all accepted chunks into {@link BuiltPieceTreeChunks}.
   */
  build(
    normalizeEol = true,
    defaultEol: EndOfLineSequence = EndOfLineSequence.LF,
  ): BuiltPieceTreeChunks {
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
      return {
        chunks: this.#chunks.slice(),
        eol,
        eolNormalized: alreadyNormalized,
      };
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

    return {
      chunks: normalizedChunks,
      eol,
      eolNormalized: true,
    };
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

// -----------------------------------------------------------------------------
// Piece & buffer lookup helpers
// -----------------------------------------------------------------------------

/** Returns the 0-based UTF-16 offset where `piece` begins in its owning buffer. */
export function pieceStartOffset(
  buffers: readonly InternalStringBuffer[],
  piece: Piece,
): number {
  return (
    buffers[piece.bufferIndex].lineStarts[piece.start.line] + piece.start.column
  );
}

/** Extracts the complete UTF-16 substring covered by `piece`. */
export function getPieceContent(
  buffers: readonly InternalStringBuffer[],
  piece: Piece,
): string {
  const start = pieceStartOffset(buffers, piece);
  return buffers[piece.bufferIndex].buffer.slice(start, start + piece.length);
}

/** Returns `true` if `piece` ends on the `\r` of a `\r\n` pair in its buffer. */
export function pieceEndsWithSplitCR(
  buffers: readonly InternalStringBuffer[],
  piece: Piece,
): boolean {
  if (piece.end.column === 0) return false;
  const buf = buffers[piece.bufferIndex];
  if (piece.end.line === buf.lineStarts.length - 1) return false;
  const endOffset = buf.lineStarts[piece.end.line] + piece.end.column;
  const nextLineStart = buf.lineStarts[piece.end.line + 1];
  return (
    nextLineStart === endOffset + 1 &&
    buf.buffer.charCodeAt(endOffset - 1) === CHAR_CR
  );
}

/** Returns `true` if the final code unit of `piece` is `\r`. */
export function pieceEndsWithCR(
  buffers: readonly InternalStringBuffer[],
  piece: Piece,
): boolean {
  const endOffset = pieceStartOffset(buffers, piece) + piece.length;
  return (
    buffers[piece.bufferIndex].buffer.charCodeAt(endOffset - 1) === CHAR_CR
  );
}

/** Returns `true` if the initial code unit of `piece` is `\n`. */
export function pieceStartsWithLF(
  buffers: readonly InternalStringBuffer[],
  piece: Piece,
): boolean {
  const startOffset = pieceStartOffset(buffers, piece);
  return buffers[piece.bufferIndex].buffer.charCodeAt(startOffset) === CHAR_LF;
}

/** Computes the number of line breaks between `start` and `end` in `bufferIndex`. */
export function getLineFeedCnt(
  buffers: readonly InternalStringBuffer[],
  bufferIndex: number,
  start: BufferCursor,
  end: BufferCursor,
): number {
  if (end.column === 0) {
    return end.line - start.line;
  }
  const buf = buffers[bufferIndex];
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

/** Returns the UTF-16 offset within `piece` of its `lineFeedIndex`-th line start. */
export function getAccumulatedValue(
  buffers: readonly InternalStringBuffer[],
  piece: Piece,
  lineFeedIndex: number,
): number {
  const buf = buffers[piece.bufferIndex];
  const pieceStart = buf.lineStarts[piece.start.line] + piece.start.column;
  const pieceEnd = pieceStart + piece.length;
  const targetStart = buf.lineStarts[piece.start.line + lineFeedIndex];
  if (targetStart > pieceEnd) {
    return piece.length;
  }
  return targetStart - pieceStart;
}

/** Binary-searches `lineStarts` in `[lowLine, highLine]` for `targetOffset`. */
export function findLineIndexInBuffer(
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

/** Converts an offset `remainder` within `piece` into a {@link BufferCursor}. */
export function positionInBuffer(
  buffers: readonly InternalStringBuffer[],
  piece: Piece,
  remainder: number,
): BufferCursor {
  const buf = buffers[piece.bufferIndex];
  const targetOffset = pieceStartOffset(buffers, piece) + remainder;
  const line = findLineIndexInBuffer(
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

/** Constructs a {@link Piece} and computes its `lineFeedCnt` from `buffers`. */
export function createSubPiece(
  buffers: readonly InternalStringBuffer[],
  bufferIndex: number,
  start: BufferCursor,
  end: BufferCursor,
  length: number,
): Piece {
  return {
    bufferIndex,
    start,
    end,
    length,
    lineFeedCnt: getLineFeedCnt(buffers, bufferIndex, start, end),
  };
}

/** Converts `text` to honor `eol` given the buffer's active EOL state. */
export function applyEolPreference(
  text: string,
  eol: EndOfLinePreference,
  activeEol: "\n" | "\r\n",
  eolNormalized: boolean,
): string {
  if (eol === EndOfLinePreference.TextDefined) {
    return text;
  }
  if (eol === EndOfLinePreference.LF) {
    if (eolNormalized && activeEol === "\n") {
      return text;
    }
    return text.replace(/\r\n|\r/g, "\n");
  }
  if (eolNormalized && activeEol === "\r\n") {
    return text;
  }
  return text.replace(/\r\n|\r|\n/g, "\r\n");
}

// -----------------------------------------------------------------------------
// Red-Black Tree state, traversal, lookup, and balancing
// -----------------------------------------------------------------------------

/**
 * Self-balancing Red-Black tree storing {@link Piece} nodes augmented with
 * subtree UTF-16 length and line-feed counts.
 */
export class PieceTreeRBTree {
  readonly sentinel: TreeNode;
  root: TreeNode;
  length: number;
  lineCnt: number;

  constructor() {
    this.sentinel = createSentinel();
    this.root = this.sentinel;
    this.length = 0;
    this.lineCnt = 1;
  }

  /** Resets the tree to an empty single-line state. */
  reset(): void {
    this.root = this.sentinel;
    this.length = 0;
    this.lineCnt = 1;
  }

  /** Clones structure and metadata from `other` into this tree's sentinel. */
  copyFrom(other: PieceTreeRBTree): void {
    this.length = other.length;
    this.lineCnt = other.lineCnt;
    this.root = this.#cloneSubtree(other.root, other.sentinel, this.sentinel);
  }

  /** Returns the leftmost descendant of `node` (or `sentinel`). */
  leftest(node: TreeNode): TreeNode {
    let curr = node;
    while (curr !== this.sentinel && curr.left !== this.sentinel) {
      curr = curr.left;
    }
    return curr;
  }

  /** Returns the rightmost descendant of `node` (or `sentinel`). */
  rightest(node: TreeNode): TreeNode {
    let curr = node;
    while (curr !== this.sentinel && curr.right !== this.sentinel) {
      curr = curr.right;
    }
    return curr;
  }

  /** Returns the in-order successor of `node`, or `sentinel`. */
  nextNode(node: TreeNode): TreeNode {
    if (node.right !== this.sentinel) {
      return this.leftest(node.right);
    }
    let curr = node;
    while (curr.parent !== this.sentinel) {
      if (curr.parent.left === curr) {
        return curr.parent;
      }
      curr = curr.parent;
    }
    return this.sentinel;
  }

  /** Returns the in-order predecessor of `node`, or `sentinel`. */
  prevNode(node: TreeNode): TreeNode {
    if (node.left !== this.sentinel) {
      return this.rightest(node.left);
    }
    let curr = node;
    while (curr.parent !== this.sentinel) {
      if (curr.parent.right === curr) {
        return curr.parent;
      }
      curr = curr.parent;
    }
    return this.sentinel;
  }

  /** Locates the node and in-piece remainder covering 0-based `offset`. */
  nodeAt(offset: number): NodePosition {
    let curr = this.root;
    let remaining = offset;
    let nodeStartOffset = 0;

    while (curr !== this.sentinel) {
      if (curr.size_left > remaining) {
        curr = curr.left;
      } else {
        remaining -= curr.size_left;
        nodeStartOffset += curr.size_left;
        if (
          remaining < curr.piece.length ||
          (remaining === curr.piece.length && curr.right === this.sentinel)
        ) {
          return { node: curr, remainder: remaining, nodeStartOffset };
        }
        remaining -= curr.piece.length;
        nodeStartOffset += curr.piece.length;
        curr = curr.right;
      }
    }

    return { node: this.sentinel, remainder: 0, nodeStartOffset: 0 };
  }

  /** Locates the node containing the `lfTarget`-th (1-based) line break. */
  findLineStartNode(lfTarget: number): LineStartNodeResult {
    let curr = this.root;
    let remainingLF = lfTarget;
    let nodeStartOffset = 0;

    while (curr !== this.sentinel) {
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

    return { node: this.sentinel, lfIndex: 0, nodeStartOffset: 0 };
  }

  /** Propagates `delta` length and `lineFeedCntDelta` up ancestor left-counts. */
  updateTreeMetadata(
    node: TreeNode,
    delta: number,
    lineFeedCntDelta: number,
  ): void {
    let curr = node;
    while (curr !== this.root) {
      if (curr.parent.left === curr) {
        curr.parent.size_left += delta;
        curr.parent.lf_left += lineFeedCntDelta;
      }
      curr = curr.parent;
    }
  }

  /** Replaces `node.piece` with `newPiece` and updates tree metadata and totals. */
  replaceNodePiece(node: TreeNode, newPiece: Piece): void {
    const deltaLen = newPiece.length - node.piece.length;
    const deltaLF = newPiece.lineFeedCnt - node.piece.lineFeedCnt;
    node.piece = newPiece;
    this.updateTreeMetadata(node, deltaLen, deltaLF);
    this.length += deltaLen;
    this.lineCnt += deltaLF;
  }

  /** Inserts `piece` immediately after `node` (or as root when empty). */
  insertRight(node: TreeNode, piece: Piece): TreeNode {
    const z = new TreeNode(piece, NODE_RED, this.sentinel);
    if (this.root === this.sentinel) {
      this.root = z;
      z.color = NODE_BLACK;
    } else if (node.right === this.sentinel) {
      node.right = z;
      z.parent = node;
    } else {
      const next = this.leftest(node.right);
      next.left = z;
      z.parent = next;
    }

    this.updateTreeMetadata(z, piece.length, piece.lineFeedCnt);
    this.length += piece.length;
    this.lineCnt += piece.lineFeedCnt;
    this.#fixInsert(z);
    return z;
  }

  /** Inserts `piece` immediately before `node`. */
  insertLeft(node: TreeNode, piece: Piece): TreeNode {
    const z = new TreeNode(piece, NODE_RED, this.sentinel);
    if (node.left === this.sentinel) {
      node.left = z;
      z.parent = node;
    } else {
      const prev = this.rightest(node.left);
      prev.right = z;
      z.parent = prev;
    }

    this.updateTreeMetadata(z, piece.length, piece.lineFeedCnt);
    this.length += piece.length;
    this.lineCnt += piece.lineFeedCnt;
    this.#fixInsert(z);
    return z;
  }

  /** Removes `z` from the tree, rebalancing and updating totals. */
  deleteNode(z: TreeNode): void {
    this.length -= z.piece.length;
    this.lineCnt -= z.piece.lineFeedCnt;
    this.#rbDelete(z);
  }

  #cloneSubtree(
    src: TreeNode,
    srcSentinel: TreeNode,
    parent: TreeNode,
  ): TreeNode {
    if (src === srcSentinel) {
      return this.sentinel;
    }
    const copy = new TreeNode(src.piece, src.color, this.sentinel);
    copy.parent = parent;
    copy.size_left = src.size_left;
    copy.lf_left = src.lf_left;
    copy.left = this.#cloneSubtree(src.left, srcSentinel, copy);
    copy.right = this.#cloneSubtree(src.right, srcSentinel, copy);
    return copy;
  }

  #leftRotate(x: TreeNode): void {
    const y = x.right;
    y.size_left += x.size_left + x.piece.length;
    y.lf_left += x.lf_left + x.piece.lineFeedCnt;

    x.right = y.left;
    if (y.left !== this.sentinel) {
      y.left.parent = x;
    }
    y.parent = x.parent;
    if (x.parent === this.sentinel) {
      this.root = y;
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
    if (x.right !== this.sentinel) {
      x.right.parent = y;
    }
    x.parent = y.parent;
    if (y.parent === this.sentinel) {
      this.root = x;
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
    while (z !== this.root && z.parent.color === NODE_RED) {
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
    this.root.color = NODE_BLACK;
  }

  #transplant(u: TreeNode, v: TreeNode): void {
    if (u.parent === this.sentinel) {
      this.root = v;
    } else if (u === u.parent.left) {
      u.parent.left = v;
    } else {
      u.parent.right = v;
    }
    v.parent = u.parent;
  }

  #rbDelete(z: TreeNode): void {
    const sentinel = this.sentinel;
    let y = z;
    let yOriginalColor = y.color;
    let x: TreeNode;

    if (z.left === sentinel) {
      x = z.right;
      this.updateTreeMetadata(z, -z.piece.length, -z.piece.lineFeedCnt);
      this.#transplant(z, x);
    } else if (z.right === sentinel) {
      x = z.left;
      this.updateTreeMetadata(z, -z.piece.length, -z.piece.lineFeedCnt);
      this.#transplant(z, x);
    } else {
      y = this.leftest(z.right);
      yOriginalColor = y.color;
      x = y.right;

      if (y.parent === z) {
        this.updateTreeMetadata(z, -z.piece.length, -z.piece.lineFeedCnt);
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
        this.updateTreeMetadata(z, -z.piece.length, -z.piece.lineFeedCnt);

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

    if (this.root !== sentinel) {
      this.root.color = NODE_BLACK;
    }
  }

  #fixDelete(node: TreeNode): void {
    let x = node;
    while (x !== this.root && x.color === NODE_BLACK) {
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
          x = this.root;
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
          x = this.root;
        }
      }
    }
    x.color = NODE_BLACK;
  }
}

// -----------------------------------------------------------------------------
// Tree + buffer query helpers
// -----------------------------------------------------------------------------

/** Returns the 0-based document offset where 1-based `lineNumber` begins. */
export function getLineStartOffset(
  tree: PieceTreeRBTree,
  buffers: readonly InternalStringBuffer[],
  lineNumber: number,
): number {
  if (lineNumber <= 1) return 0;
  const found = tree.findLineStartNode(lineNumber - 1);
  return (
    found.nodeStartOffset +
    getAccumulatedValue(buffers, found.node.piece, found.lfIndex)
  );
}

/** Returns the raw UTF-16 length (including EOL) of 1-based `lineNumber`. */
export function getLineRawLength(
  tree: PieceTreeRBTree,
  buffers: readonly InternalStringBuffer[],
  lineNumber: number,
): number {
  const startOffset = getLineStartOffset(tree, buffers, lineNumber);
  const endOffset =
    lineNumber < tree.lineCnt
      ? getLineStartOffset(tree, buffers, lineNumber + 1)
      : tree.length;
  return endOffset - startOffset;
}

/** Returns the UTF-16 code unit at 0-based document `offset`. */
export function charCodeAtOffset(
  tree: PieceTreeRBTree,
  buffers: readonly InternalStringBuffer[],
  offset: number,
): number {
  const pos = tree.nodeAt(offset);
  const bufOffset = pieceStartOffset(buffers, pos.node.piece) + pos.remainder;
  return buffers[pos.node.piece.bufferIndex].buffer.charCodeAt(bufOffset);
}

/** Returns the EOL length (`1` or `2`) terminating non-final `lineNumber`. */
export function getLineEolLength(
  tree: PieceTreeRBTree,
  buffers: readonly InternalStringBuffer[],
  lineNumber: number,
): number {
  const nextLineStart = getLineStartOffset(tree, buffers, lineNumber + 1);
  const prevOffset = nextLineStart - 1;
  const lastChar = charCodeAtOffset(tree, buffers, prevOffset);
  if (lastChar === CHAR_LF && prevOffset > 0) {
    if (charCodeAtOffset(tree, buffers, prevOffset - 1) === CHAR_CR) {
      return 2;
    }
  }
  return 1;
}

/** Extracts the raw UTF-16 substring covering `[startOffset, endOffset)`. */
export function getSubstringByOffsets(
  tree: PieceTreeRBTree,
  buffers: readonly InternalStringBuffer[],
  startOffset: number,
  endOffset: number,
): string {
  const startPos = tree.nodeAt(startOffset);
  let curr = startPos.node;
  let pieceOffset = startPos.remainder;
  let remaining = endOffset - startOffset;
  const parts: string[] = [];

  while (curr !== tree.sentinel && remaining > 0) {
    const avail = curr.piece.length - pieceOffset;
    const take = Math.min(avail, remaining);
    const bufStart = pieceStartOffset(buffers, curr.piece) + pieceOffset;
    parts.push(
      buffers[curr.piece.bufferIndex].buffer.slice(bufStart, bufStart + take),
    );
    remaining -= take;
    pieceOffset = 0;
    curr = tree.nextNode(curr);
  }

  return parts.join("");
}

/** Creates an immutable chunked {@link ITextSnapshot} over `(tree, buffers)`. */
export function createPieceTreeSnapshot(
  tree: PieceTreeRBTree,
  buffers: readonly InternalStringBuffer[],
  bom = "",
): ITextSnapshot {
  const entries: SnapshotEntry[] = [];
  let curr = tree.leftest(tree.root);
  while (curr !== tree.sentinel) {
    const piece = curr.piece;
    const startOffset = pieceStartOffset(buffers, piece);
    entries.push({
      buffer: buffers[piece.bufferIndex],
      startOffset,
      endOffset: startOffset + piece.length,
    });
    curr = tree.nextNode(curr);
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

/** Tests whether two piece trees have identical UTF-16 text content. */
export function arePieceTreesEqual(
  treeA: PieceTreeRBTree,
  buffersA: readonly InternalStringBuffer[],
  treeB: PieceTreeRBTree,
  buffersB: readonly InternalStringBuffer[],
): boolean {
  if (treeA.length !== treeB.length) return false;
  if (treeA.lineCnt !== treeB.lineCnt) return false;
  if (treeA.length === 0) return true;

  let nodeA = treeA.leftest(treeA.root);
  let nodeB = treeB.leftest(treeB.root);
  let offA = 0;
  let offB = 0;

  while (nodeA !== treeA.sentinel && nodeB !== treeB.sentinel) {
    const remA = nodeA.piece.length - offA;
    const remB = nodeB.piece.length - offB;
    const cmpLen = Math.min(remA, remB);

    const startA = pieceStartOffset(buffersA, nodeA.piece) + offA;
    const startB = pieceStartOffset(buffersB, nodeB.piece) + offB;
    const sliceA = buffersA[nodeA.piece.bufferIndex].buffer.slice(
      startA,
      startA + cmpLen,
    );
    const sliceB = buffersB[nodeB.piece.bufferIndex].buffer.slice(
      startB,
      startB + cmpLen,
    );

    if (sliceA !== sliceB) {
      return false;
    }

    offA += cmpLen;
    offB += cmpLen;

    if (offA === nodeA.piece.length) {
      nodeA = treeA.nextNode(nodeA);
      offA = 0;
    }
    if (offB === nodeB.piece.length) {
      nodeB = treeB.nextNode(nodeB);
      offB = 0;
    }
  }

  return nodeA === treeA.sentinel && nodeB === treeB.sentinel;
}
