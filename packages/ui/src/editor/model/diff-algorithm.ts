/**
 * Myers O(ND) line diff and intra-line word/character diff algorithm for the
 * `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Implements Eugene W.
 * Myers' 1986 O(ND) shortest-edit-script algorithm with fast common
 * prefix/suffix trimming, readability hunk shifting and coalescing, bounded
 * deterministic work budgets, intra-line token diffing, and unchanged-region
 * computation compatible with the MIT-licensed Monaco Editor `ILineChange`,
 * `ICharChange`, and `hideUnchangedRegions` interfaces.
 */

/** Default deterministic edit-distance work cap for line-level Myers diff. */
const DEFAULT_MAX_EDIT_DISTANCE = 4096;

/** Default deterministic edit-distance work cap for intra-line token diff. */
const DEFAULT_CHAR_DIFF_MAX_EDIT_DISTANCE = 512;

/** Maximum combined token count before falling back to an enclosing char change. */
const MAX_CHAR_DIFF_TOKENS = 4096;

/** Default number of visible unchanged context lines around each diff hunk. */
const DEFAULT_CONTEXT_LINES = 3;

/** Default minimum line count required to emit a collapsible unchanged region. */
const DEFAULT_MINIMUM_UNCHANGED_LINES = 4;

/** Space character code (`' '`). */
const CHAR_SPACE = 32;

/** Horizontal tab character code (`'\t'`). */
const CHAR_TAB = 9;

/** Carriage return character code (`'\r'`). */
const CHAR_CR = 13;

/**
 * Monaco-compatible intra-line character change describing a replaced,
 * inserted, or deleted span within a modified {@link ILineChange} hunk.
 *
 * All line numbers and columns are 1-based; end columns are exclusive.
 */
export interface ICharChange {
  /** 1-based starting line number in the original document. */
  readonly originalStartLineNumber: number;
  /** 1-based inclusive starting column in the original document. */
  readonly originalStartColumn: number;
  /** 1-based ending line number in the original document. */
  readonly originalEndLineNumber: number;
  /** 1-based exclusive ending column in the original document. */
  readonly originalEndColumn: number;
  /** 1-based starting line number in the modified document. */
  readonly modifiedStartLineNumber: number;
  /** 1-based inclusive starting column in the modified document. */
  readonly modifiedStartColumn: number;
  /** 1-based ending line number in the modified document. */
  readonly modifiedEndLineNumber: number;
  /** 1-based exclusive ending column in the modified document. */
  readonly modifiedEndColumn: number;
}

/**
 * Monaco-compatible line-level diff hunk between original and modified line
 * sequences.
 *
 * - Pure insertion: `originalEndLineNumber === 0`, indicating lines
 *   `modifiedStartLineNumber..modifiedEndLineNumber` were inserted immediately
 *   after `originalStartLineNumber` (or before line 1 when `originalStartLineNumber === 0`).
 * - Pure deletion: `modifiedEndLineNumber === 0`, indicating lines
 *   `originalStartLineNumber..originalEndLineNumber` were deleted immediately
 *   after `modifiedStartLineNumber` (or before line 1 when `modifiedStartLineNumber === 0`).
 * - Modification: both `originalEndLineNumber > 0` and `modifiedEndLineNumber > 0`.
 */
export interface ILineChange {
  /** 1-based inclusive start line in the original document (or anchor line for pure insertions). */
  readonly originalStartLineNumber: number;
  /** 1-based inclusive end line in the original document, or `0` for pure insertions. */
  readonly originalEndLineNumber: number;
  /** 1-based inclusive start line in the modified document (or anchor line for pure deletions). */
  readonly modifiedStartLineNumber: number;
  /** 1-based inclusive end line in the modified document, or `0` for pure deletions. */
  readonly modifiedEndLineNumber: number;
  /** Optional fine-grained intra-line character changes for modified hunks. */
  readonly charChanges?: readonly ICharChange[];
}

/**
 * Configuration options controlling {@link computeLineDiff}.
 */
export interface DiffComputationOptions {
  /**
   * When `true`, leading and trailing whitespace on each line is ignored during
   * line-level comparison. Defaults to `true`.
   */
  readonly ignoreTrimWhitespace?: boolean;
  /**
   * When `true`, computes intra-line {@link ICharChange} ranges for modified
   * hunks. Defaults to `true`.
   */
  readonly computeCharChanges?: boolean;
  /**
   * Deterministic maximum Myers edit-distance budget. When exceeded, the
   * algorithm returns early with a single enclosing hunk covering the remaining
   * differing middle range and sets {@link DiffComputationResult.quitEarly} to
   * `true`. Defaults to `4096`.
   */
  readonly maxEditDistance?: number;
}

/**
 * Result returned by {@link computeLineDiff}.
 */
export interface DiffComputationResult {
  /** Ordered list of non-overlapping line-level diff hunks. */
  readonly changes: readonly ILineChange[];
  /** `true` if the deterministic {@link DiffComputationOptions.maxEditDistance} budget was exceeded. */
  readonly quitEarly: boolean;
  /** `true` when the original and modified sequences produced zero diff hunks. */
  readonly identical: boolean;
}

/**
 * Contiguous 1-based range of unchanged lines that may be collapsed in a diff
 * editor (corresponding to Monaco's `hideUnchangedRegions` feature).
 */
export interface UnchangedRegion {
  /** 1-based inclusive start line number in the original document. */
  readonly originalStartLineNumber: number;
  /** 1-based inclusive end line number in the original document. */
  readonly originalEndLineNumber: number;
  /** 1-based inclusive start line number in the modified document. */
  readonly modifiedStartLineNumber: number;
  /** 1-based inclusive end line number in the modified document. */
  readonly modifiedEndLineNumber: number;
}

interface RawHunk {
  origStart: number;
  origLen: number;
  modStart: number;
  modLen: number;
}

interface TokenizedSlice {
  readonly starts: Int32Array;
  readonly ends: Int32Array;
  readonly ids: Int32Array;
}

interface LinePosition {
  readonly lineNumber: number;
  readonly column: number;
}

function linesEqual(
  a: string,
  b: string,
  ignoreTrimWhitespace: boolean,
): boolean {
  if (a === b) return true;
  return ignoreTrimWhitespace && a.trim() === b.trim();
}

function normalizeMaxEditDistance(value: number | undefined): number {
  if (value === undefined || Number.isNaN(value)) {
    return DEFAULT_MAX_EDIT_DISTANCE;
  }
  if (value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

function internLines(
  lines: readonly string[],
  start: number,
  len: number,
  ignoreTrimWhitespace: boolean,
  table: Map<string, number>,
): Int32Array {
  const ids = new Int32Array(len);
  for (let i = 0; i < len; i++) {
    const raw = lines[start + i];
    const key = ignoreTrimWhitespace ? raw.trim() : raw;
    let id = table.get(key);
    if (id === undefined) {
      id = table.size;
      table.set(key, id);
    }
    ids[i] = id;
  }
  return ids;
}

function extractRawHunks(
  origChanged: Uint8Array,
  modChanged: Uint8Array,
  origOffset: number,
  modOffset: number,
): RawHunk[] {
  const n = origChanged.length;
  const m = modChanged.length;
  const hunks: RawHunk[] = [];
  let i = 0;
  let j = 0;

  while (i < n || j < m) {
    if (i < n && j < m && origChanged[i] === 0 && modChanged[j] === 0) {
      i++;
      j++;
      continue;
    }
    const origStart = i;
    const modStart = j;
    while (i < n && origChanged[i] === 1) {
      i++;
    }
    while (j < m && modChanged[j] === 1) {
      j++;
    }
    hunks.push({
      origStart: origOffset + origStart,
      origLen: i - origStart,
      modStart: modOffset + modStart,
      modLen: j - modStart,
    });
  }

  return hunks;
}

/**
 * Myers O(ND) shortest-edit-script algorithm over dense integer token IDs.
 *
 * Precondition: `origIds.length > 0`, `modIds.length > 0`, and
 * `origIds[0] !== modIds[0]` (guaranteed by caller prefix/suffix trimming).
 */
function myersDiff(
  origIds: Int32Array,
  modIds: Int32Array,
  origOffset: number,
  modOffset: number,
  maxEditDistance: number,
): RawHunk[] | null {
  const n = origIds.length;
  const m = modIds.length;
  const maxD = Math.min(n + m, maxEditDistance);

  if (maxD === 0) {
    return null;
  }

  // d = 0: first elements differ by precondition, so snake terminates at (0, 0).
  const trace: Int32Array[] = [Int32Array.of(0)];
  let finalD = -1;

  for (let d = 1; d <= maxD; d++) {
    const prev = trace[d - 1];
    const curr = new Int32Array(d + 1);

    for (let idx = 0; idx <= d; idx++) {
      const k = 2 * idx - d;
      let x: number;
      if (idx === 0 || (idx < d && prev[idx - 1] < prev[idx])) {
        // Vertical step from diagonal k + 1 (insertion from modified)
        x = prev[idx];
      } else {
        // Horizontal step from diagonal k - 1 (deletion from original)
        x = prev[idx - 1] + 1;
      }

      let y = x - k;
      while (x < n && y < m && origIds[x] === modIds[y]) {
        x++;
        y++;
      }
      curr[idx] = x;

      if (x === n && y === m) {
        finalD = d;
        break;
      }
    }

    if (finalD !== -1) {
      break;
    }
    trace.push(curr);
  }

  if (finalD === -1) {
    return null;
  }

  const origChanged = new Uint8Array(n);
  const modChanged = new Uint8Array(m);
  let x = n;
  let y = m;

  for (let d = finalD; d >= 1; d--) {
    const prev = trace[d - 1];
    const k = x - y;
    const idx = (k + d) >> 1;

    if (idx === 0 || (idx < d && prev[idx - 1] < prev[idx])) {
      const prevX = prev[idx];
      const prevY = prevX - (k + 1);
      modChanged[prevY] = 1;
      x = prevX;
      y = prevY;
    } else {
      const prevX = prev[idx - 1];
      const prevY = prevX - (k - 1);
      origChanged[prevX] = 1;
      x = prevX;
      y = prevY;
    }
  }

  return extractRawHunks(origChanged, modChanged, origOffset, modOffset);
}

function lineIndent(line: string): number {
  let indent = 0;
  for (let i = 0; i < line.length; i++) {
    const code = line.charCodeAt(i);
    if (code === CHAR_SPACE) {
      indent += 1;
    } else if (code === CHAR_TAB) {
      indent += 4;
    } else {
      break;
    }
  }
  return indent;
}

function scoreHunkBoundary(
  lines: readonly string[],
  start: number,
  end: number,
): number {
  let score = 0;
  const beforeBlank = start === 0 || lines[start - 1].trim().length === 0;
  const afterBlank = end === lines.length || lines[end].trim().length === 0;
  const lastBlank = lines[end - 1].trim().length === 0;

  if (beforeBlank) score += 100;
  if (afterBlank) score += 100;
  if (lastBlank) score += 20;

  const beforeIndent = beforeBlank ? 0 : lineIndent(lines[start - 1]);
  const afterIndent = afterBlank ? 0 : lineIndent(lines[end]);
  const firstIndent =
    lines[start].trim().length === 0 ? 0 : lineIndent(lines[start]);

  score -= Math.max(beforeIndent, afterIndent) * 2 + firstIndent;
  return score;
}

function shiftAndCoalesceHunks(
  hunks: RawHunk[],
  originalLines: readonly string[],
  modifiedLines: readonly string[],
  ignoreTrimWhitespace: boolean,
): RawHunk[] {
  for (let idx = 0; idx < hunks.length; idx++) {
    const hunk = hunks[idx];
    const isPureInsert = hunk.origLen === 0;
    const isPureDelete = hunk.modLen === 0;
    if (!isPureInsert && !isPureDelete) {
      continue;
    }

    const prevEndOrig =
      idx > 0 ? hunks[idx - 1].origStart + hunks[idx - 1].origLen : 0;
    const prevEndMod =
      idx > 0 ? hunks[idx - 1].modStart + hunks[idx - 1].modLen : 0;
    const nextStartOrig =
      idx + 1 < hunks.length ? hunks[idx + 1].origStart : originalLines.length;
    const nextStartMod =
      idx + 1 < hunks.length ? hunks[idx + 1].modStart : modifiedLines.length;

    const lines = isPureInsert ? modifiedLines : originalLines;
    const len = isPureInsert ? hunk.modLen : hunk.origLen;
    const start = isPureInsert ? hunk.modStart : hunk.origStart;
    const minStart = isPureInsert ? prevEndMod : prevEndOrig;
    const maxEnd = isPureInsert ? nextStartMod : nextStartOrig;

    let earliest = start;
    while (
      earliest > minStart &&
      linesEqual(
        lines[earliest - 1],
        lines[earliest + len - 1],
        ignoreTrimWhitespace,
      )
    ) {
      earliest--;
    }

    let latest = earliest;
    while (
      latest + len < maxEnd &&
      linesEqual(lines[latest], lines[latest + len], ignoreTrimWhitespace)
    ) {
      latest++;
    }

    if (earliest === latest) {
      continue;
    }

    let bestPos = earliest;
    let bestScore = scoreHunkBoundary(lines, earliest, earliest + len);
    for (let pos = earliest + 1; pos <= latest; pos++) {
      const score = scoreHunkBoundary(lines, pos, pos + len);
      if (score >= bestScore) {
        bestScore = score;
        bestPos = pos;
      }
    }

    const delta = bestPos - start;
    hunk.origStart += delta;
    hunk.modStart += delta;
  }

  const merged: RawHunk[] = [];
  for (let idx = 0; idx < hunks.length; idx++) {
    const curr = hunks[idx];
    const prev = merged.length > 0 ? merged[merged.length - 1] : undefined;
    if (
      prev !== undefined &&
      prev.origStart + prev.origLen === curr.origStart &&
      prev.modStart + prev.modLen === curr.modStart
    ) {
      prev.origLen += curr.origLen;
      prev.modLen += curr.modLen;
    } else {
      merged.push(curr);
    }
  }

  return merged;
}

function isAsciiWordChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122)
  );
}

function isHorizontalSpace(code: number): boolean {
  return code === CHAR_SPACE || code === CHAR_TAB || code === CHAR_CR;
}

function tokenizeSlice(
  text: string,
  start: number,
  end: number,
  table: Map<string, number>,
): TokenizedSlice {
  const startsArr: number[] = [];
  const endsArr: number[] = [];
  const idsArr: number[] = [];

  let i = start;
  while (i < end) {
    const tokStart = i;
    const code = text.charCodeAt(i);
    if (isAsciiWordChar(code)) {
      i++;
      while (i < end && isAsciiWordChar(text.charCodeAt(i))) {
        i++;
      }
    } else if (isHorizontalSpace(code)) {
      i++;
      while (i < end && isHorizontalSpace(text.charCodeAt(i))) {
        i++;
      }
    } else {
      i++;
    }

    const token = text.slice(tokStart, i);
    let id = table.get(token);
    if (id === undefined) {
      id = table.size;
      table.set(token, id);
    }
    startsArr.push(tokStart);
    endsArr.push(i);
    idsArr.push(id);
  }

  return {
    starts: Int32Array.from(startsArr),
    ends: Int32Array.from(endsArr),
    ids: Int32Array.from(idsArr),
  };
}

function joinHunkLines(
  lines: readonly string[],
  start: number,
  len: number,
): { readonly text: string; readonly lineStarts: Int32Array } {
  const lineStarts = new Int32Array(len);
  if (len === 1) {
    return { text: lines[start], lineStarts };
  }
  const parts = new Array<string>(len);
  let offset = 0;
  for (let i = 0; i < len; i++) {
    lineStarts[i] = offset;
    const line = lines[start + i];
    parts[i] = line;
    offset += line.length + 1;
  }
  return { text: parts.join("\n"), lineStarts };
}

function offsetToPosition(
  offset: number,
  lineStarts: Int32Array,
  baseLineNumber: number,
): LinePosition {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (lineStarts[mid] <= offset) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return {
    lineNumber: baseLineNumber + low,
    column: offset - lineStarts[low] + 1,
  };
}

function buildCharChange(
  oStart: number,
  oEnd: number,
  mStart: number,
  mEnd: number,
  origLineStarts: Int32Array,
  modLineStarts: Int32Array,
  origBaseLine: number,
  modBaseLine: number,
): ICharChange {
  const origStartPos = offsetToPosition(oStart, origLineStarts, origBaseLine);
  const origEndPos = offsetToPosition(oEnd, origLineStarts, origBaseLine);
  const modStartPos = offsetToPosition(mStart, modLineStarts, modBaseLine);
  const modEndPos = offsetToPosition(mEnd, modLineStarts, modBaseLine);
  return {
    originalStartLineNumber: origStartPos.lineNumber,
    originalStartColumn: origStartPos.column,
    originalEndLineNumber: origEndPos.lineNumber,
    originalEndColumn: origEndPos.column,
    modifiedStartLineNumber: modStartPos.lineNumber,
    modifiedStartColumn: modStartPos.column,
    modifiedEndLineNumber: modEndPos.lineNumber,
    modifiedEndColumn: modEndPos.column,
  };
}

function computeCharChangesForHunk(
  originalLines: readonly string[],
  modifiedLines: readonly string[],
  hunk: RawHunk,
  maxEditDistance: number,
): readonly ICharChange[] {
  const origJoined = joinHunkLines(originalLines, hunk.origStart, hunk.origLen);
  const modJoined = joinHunkLines(modifiedLines, hunk.modStart, hunk.modLen);
  const origText = origJoined.text;
  const modText = modJoined.text;
  const origBaseLine = hunk.origStart + 1;
  const modBaseLine = hunk.modStart + 1;

  const minLen = Math.min(origText.length, modText.length);
  let prefixLen = 0;
  while (
    prefixLen < minLen &&
    origText.charCodeAt(prefixLen) === modText.charCodeAt(prefixLen)
  ) {
    prefixLen++;
  }

  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    origText.charCodeAt(origText.length - 1 - suffixLen) ===
      modText.charCodeAt(modText.length - 1 - suffixLen)
  ) {
    suffixLen++;
  }

  const origMidStart = prefixLen;
  const origMidEnd = origText.length - suffixLen;
  const modMidStart = prefixLen;
  const modMidEnd = modText.length - suffixLen;

  if (origMidStart === origMidEnd || modMidStart === modMidEnd) {
    return [
      buildCharChange(
        origMidStart,
        origMidEnd,
        modMidStart,
        modMidEnd,
        origJoined.lineStarts,
        modJoined.lineStarts,
        origBaseLine,
        modBaseLine,
      ),
    ];
  }

  const tokenTable = new Map<string, number>();
  const origTokens = tokenizeSlice(
    origText,
    origMidStart,
    origMidEnd,
    tokenTable,
  );
  const modTokens = tokenizeSlice(modText, modMidStart, modMidEnd, tokenTable);

  const charMaxD = Math.min(
    maxEditDistance,
    DEFAULT_CHAR_DIFF_MAX_EDIT_DISTANCE,
  );
  const tokenHunks =
    origTokens.ids.length + modTokens.ids.length <= MAX_CHAR_DIFF_TOKENS
      ? myersDiff(origTokens.ids, modTokens.ids, 0, 0, charMaxD)
      : null;

  if (tokenHunks === null) {
    return [
      buildCharChange(
        origMidStart,
        origMidEnd,
        modMidStart,
        modMidEnd,
        origJoined.lineStarts,
        modJoined.lineStarts,
        origBaseLine,
        modBaseLine,
      ),
    ];
  }

  const result: ICharChange[] = [];
  for (let i = 0; i < tokenHunks.length; i++) {
    const th = tokenHunks[i];
    let oStart: number;
    let oEnd: number;
    if (th.origLen > 0) {
      oStart = origTokens.starts[th.origStart];
      oEnd = origTokens.ends[th.origStart + th.origLen - 1];
    } else {
      oStart =
        th.origStart < origTokens.starts.length
          ? origTokens.starts[th.origStart]
          : origMidEnd;
      oEnd = oStart;
    }

    let mStart: number;
    let mEnd: number;
    if (th.modLen > 0) {
      mStart = modTokens.starts[th.modStart];
      mEnd = modTokens.ends[th.modStart + th.modLen - 1];
    } else {
      mStart =
        th.modStart < modTokens.starts.length
          ? modTokens.starts[th.modStart]
          : modMidEnd;
      mEnd = mStart;
    }

    // Refine word-level hunk by trimming any shared leading/trailing characters
    while (
      oStart < oEnd &&
      mStart < mEnd &&
      origText.charCodeAt(oStart) === modText.charCodeAt(mStart)
    ) {
      oStart++;
      mStart++;
    }
    while (
      oEnd > oStart &&
      mEnd > mStart &&
      origText.charCodeAt(oEnd - 1) === modText.charCodeAt(mEnd - 1)
    ) {
      oEnd--;
      mEnd--;
    }

    result.push(
      buildCharChange(
        oStart,
        oEnd,
        mStart,
        mEnd,
        origJoined.lineStarts,
        modJoined.lineStarts,
        origBaseLine,
        modBaseLine,
      ),
    );
  }

  return result;
}

function toLineChange(
  hunk: RawHunk,
  charChanges?: readonly ICharChange[],
): ILineChange {
  const originalStartLineNumber =
    hunk.origLen > 0 ? hunk.origStart + 1 : hunk.origStart;
  const originalEndLineNumber =
    hunk.origLen > 0 ? hunk.origStart + hunk.origLen : 0;
  const modifiedStartLineNumber =
    hunk.modLen > 0 ? hunk.modStart + 1 : hunk.modStart;
  const modifiedEndLineNumber =
    hunk.modLen > 0 ? hunk.modStart + hunk.modLen : 0;

  if (charChanges !== undefined) {
    return {
      originalStartLineNumber,
      originalEndLineNumber,
      modifiedStartLineNumber,
      modifiedEndLineNumber,
      charChanges,
    };
  }

  return {
    originalStartLineNumber,
    originalEndLineNumber,
    modifiedStartLineNumber,
    modifiedEndLineNumber,
  };
}

/**
 * Computes a deterministic line-level and optional intra-line character diff
 * between two arrays of lines using Myers' O(ND) shortest-edit-script algorithm.
 *
 * Performs O(N) common prefix/suffix trimming with zero Myers allocations on
 * identical inputs, shifts ambiguous insert/delete hunks to clean boundaries,
 * and caps work deterministically via {@link DiffComputationOptions.maxEditDistance}.
 *
 * @param originalLines - Lines of the original document (0-indexed array, 1-based line coordinates in output).
 * @param modifiedLines - Lines of the modified document (0-indexed array, 1-based line coordinates in output).
 * @param options - Optional diff comparison and budget settings.
 * @returns The computed line changes, early-termination flag, and identity flag.
 */
export function computeLineDiff(
  originalLines: readonly string[],
  modifiedLines: readonly string[],
  options?: DiffComputationOptions,
): DiffComputationResult {
  const ignoreTrimWhitespace = options?.ignoreTrimWhitespace ?? true;
  const computeCharChanges = options?.computeCharChanges ?? true;
  const maxEditDistance = normalizeMaxEditDistance(options?.maxEditDistance);

  const origLen = originalLines.length;
  const modLen = modifiedLines.length;
  const minLen = Math.min(origLen, modLen);

  let commonPrefix = 0;
  while (
    commonPrefix < minLen &&
    linesEqual(
      originalLines[commonPrefix],
      modifiedLines[commonPrefix],
      ignoreTrimWhitespace,
    )
  ) {
    commonPrefix++;
  }

  if (commonPrefix === origLen && commonPrefix === modLen) {
    return {
      changes: [],
      quitEarly: false,
      identical: true,
    };
  }

  let commonSuffix = 0;
  const maxSuffix = minLen - commonPrefix;
  while (
    commonSuffix < maxSuffix &&
    linesEqual(
      originalLines[origLen - 1 - commonSuffix],
      modifiedLines[modLen - 1 - commonSuffix],
      ignoreTrimWhitespace,
    )
  ) {
    commonSuffix++;
  }

  const origMidStart = commonPrefix;
  const origMidLen = origLen - commonPrefix - commonSuffix;
  const modMidStart = commonPrefix;
  const modMidLen = modLen - commonPrefix - commonSuffix;

  if (origMidLen === 0 || modMidLen === 0) {
    const shifted = shiftAndCoalesceHunks(
      [
        {
          origStart: origMidStart,
          origLen: origMidLen,
          modStart: modMidStart,
          modLen: modMidLen,
        },
      ],
      originalLines,
      modifiedLines,
      ignoreTrimWhitespace,
    );
    return {
      changes: shifted.map((hunk) => toLineChange(hunk)),
      quitEarly: false,
      identical: false,
    };
  }

  const table = new Map<string, number>();
  const origIds = internLines(
    originalLines,
    origMidStart,
    origMidLen,
    ignoreTrimWhitespace,
    table,
  );
  const modIds = internLines(
    modifiedLines,
    modMidStart,
    modMidLen,
    ignoreTrimWhitespace,
    table,
  );

  const rawHunks = myersDiff(
    origIds,
    modIds,
    origMidStart,
    modMidStart,
    maxEditDistance,
  );

  if (rawHunks === null) {
    return {
      changes: [
        toLineChange({
          origStart: origMidStart,
          origLen: origMidLen,
          modStart: modMidStart,
          modLen: modMidLen,
        }),
      ],
      quitEarly: true,
      identical: false,
    };
  }

  const hunks = shiftAndCoalesceHunks(
    rawHunks,
    originalLines,
    modifiedLines,
    ignoreTrimWhitespace,
  );

  const changes: ILineChange[] = new Array<ILineChange>(hunks.length);
  for (let i = 0; i < hunks.length; i++) {
    const hunk = hunks[i];
    if (computeCharChanges && hunk.origLen > 0 && hunk.modLen > 0) {
      const charChanges = computeCharChangesForHunk(
        originalLines,
        modifiedLines,
        hunk,
        maxEditDistance,
      );
      changes[i] = toLineChange(hunk, charChanges);
    } else {
      changes[i] = toLineChange(hunk);
    }
  }

  return {
    changes,
    quitEarly: false,
    identical: false,
  };
}

/**
 * Computes collapsible unchanged line regions for a diff view while preserving
 * visible context lines above and below each diff hunk.
 *
 * Regions shorter than `minimumLineCount` lines after reserving `contextLines`
 * adjacent to neighboring hunks are omitted.
 *
 * @param originalLineCount - Total number of lines in the original document.
 * @param modifiedLineCount - Total number of lines in the modified document.
 * @param changes - Ordered line-level diff hunks from {@link computeLineDiff}.
 * @param contextLines - Number of unchanged lines kept visible adjacent to each hunk (default `3`).
 * @param minimumLineCount - Minimum collapsible span length required to emit a region (default `4`).
 * @returns Ordered list of collapsible {@link UnchangedRegion} entries.
 */
export function computeUnchangedRegions(
  originalLineCount: number,
  modifiedLineCount: number,
  changes: readonly ILineChange[],
  contextLines = DEFAULT_CONTEXT_LINES,
  minimumLineCount = DEFAULT_MINIMUM_UNCHANGED_LINES,
): UnchangedRegion[] {
  if (originalLineCount <= 0 || modifiedLineCount <= 0) {
    return [];
  }

  const context = Math.max(0, Math.floor(contextLines));
  const minLines = Math.max(1, Math.floor(minimumLineCount));
  const regions: UnchangedRegion[] = [];

  const pushRegion = (
    origStart: number,
    origEnd: number,
    modStart: number,
    modEnd: number,
    hasHunkAbove: boolean,
    hasHunkBelow: boolean,
  ): void => {
    const origSpan = origEnd - origStart + 1;
    const modSpan = modEnd - modStart + 1;
    const span = Math.min(origSpan, modSpan);
    const trimTop = hasHunkAbove ? context : 0;
    const trimBottom = hasHunkBelow ? context : 0;
    const remaining = span - trimTop - trimBottom;
    if (remaining >= minLines) {
      regions.push({
        originalStartLineNumber: origStart + trimTop,
        originalEndLineNumber: origStart + trimTop + remaining - 1,
        modifiedStartLineNumber: modStart + trimTop,
        modifiedEndLineNumber: modStart + trimTop + remaining - 1,
      });
    }
  };

  let origCursor = 1;
  let modCursor = 1;

  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];
    const gapOrigEnd =
      change.originalEndLineNumber === 0
        ? change.originalStartLineNumber
        : change.originalStartLineNumber - 1;
    const gapModEnd =
      change.modifiedEndLineNumber === 0
        ? change.modifiedStartLineNumber
        : change.modifiedStartLineNumber - 1;

    pushRegion(origCursor, gapOrigEnd, modCursor, gapModEnd, i > 0, true);

    origCursor =
      change.originalEndLineNumber === 0
        ? change.originalStartLineNumber + 1
        : change.originalEndLineNumber + 1;
    modCursor =
      change.modifiedEndLineNumber === 0
        ? change.modifiedStartLineNumber + 1
        : change.modifiedEndLineNumber + 1;
  }

  pushRegion(
    origCursor,
    originalLineCount,
    modCursor,
    modifiedLineCount,
    changes.length > 0,
    false,
  );

  return regions;
}
