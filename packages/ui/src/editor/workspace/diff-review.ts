/**
 * Unified diff parser, generator, formatter, and interactive hunk/comment
 * review session for `@fourjs/ui/editor`.
 *
 * Builds on `@fourjs/ui/editor`'s Myers `computeLineDiff` engine to support
 * multi-file unified diff round-tripping, selective per-hunk accept/reject/reset
 * patch application, pending hunk navigation, and inline review comment threads.
 */

import { computeLineDiff } from "../model/diff-algorithm.js";
import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
} from "../model/uri-events.js";

/** File-level status inferred from unified diff headers. */
export type DiffFileStatus = "modified" | "added" | "deleted" | "renamed";

/** Line classification inside a unified diff hunk. */
export type DiffLineKind = "context" | "add" | "delete";

/** Single line within a {@link ParsedDiffHunk}. */
export interface ParsedDiffLine {
  readonly kind: DiffLineKind;
  readonly text: string;
  readonly oldLineNumber: number | null;
  readonly newLineNumber: number | null;
  readonly noTrailingNewline?: boolean;
}

/** Single `@@ -oldStart,oldCount +newStart,newCount @@` hunk. */
export interface ParsedDiffHunk {
  readonly id: string;
  readonly filePath: string;
  readonly hunkIndex: number;
  readonly oldStart: number;
  readonly oldCount: number;
  readonly newStart: number;
  readonly newCount: number;
  readonly header: string;
  readonly lines: readonly ParsedDiffLine[];
}

/** Parsed unified diff entry for a single file. */
export interface ParsedDiffFile {
  readonly oldPath: string;
  readonly newPath: string;
  readonly path: string;
  readonly status: DiffFileStatus;
  readonly hunks: readonly ParsedDiffHunk[];
  readonly additions: number;
  readonly deletions: number;
}

/** Per-hunk review decision in {@link DiffReviewSession}. */
export type HunkReviewStatus = "pending" | "accepted" | "rejected";

/** Which side of a diff an inline comment thread attaches to. */
export type DiffCommentSide = "original" | "modified";

/** Individual comment inside a {@link DiffReviewThread}. */
export interface DiffReviewComment {
  readonly id: string;
  readonly author: string;
  readonly body: string;
  readonly createdAt: number;
}

/** Inline review comment thread anchored to a file, line, and diff side. */
export interface DiffReviewThread {
  readonly id: string;
  readonly filePath: string;
  readonly lineNumber: number;
  readonly side: DiffCommentSide;
  readonly resolved: boolean;
  readonly comments: readonly DiffReviewComment[];
}

/** Aggregate review progress metrics returned by {@link DiffReviewSession.getSummary}. */
export interface DiffReviewSummary {
  readonly totalFiles: number;
  readonly totalHunks: number;
  readonly acceptedHunks: number;
  readonly rejectedHunks: number;
  readonly pendingHunks: number;
  readonly additions: number;
  readonly deletions: number;
  readonly openThreads: number;
  readonly resolvedThreads: number;
}

/** Change reason emitted on {@link DiffReviewSession.onDidChange}. */
export type DiffReviewChangeReason = "hunk" | "thread";

/** Change event emitted by {@link DiffReviewSession}. */
export interface DiffReviewChangeEvent {
  readonly reason: DiffReviewChangeReason;
}

/** Options for {@link createUnifiedDiffFromText}. */
export interface CreateUnifiedDiffOptions {
  /** Number of unchanged context lines around each change hunk. Defaults to `3`. */
  readonly contextLines?: number;
}

/** Optional filter accepted by {@link DiffReviewSession.getThreads}. */
export interface DiffThreadFilter {
  readonly filePath?: string;
  readonly resolved?: boolean;
}

/** Thrown when an accepted hunk does not match the text it is applied to. */
export class DiffPatchConflictError extends Error {
  /** Identifier of the hunk that does not apply. */
  readonly hunkId: string;
  /** One-based line of the original text where the mismatch starts. */
  readonly lineNumber: number;

  constructor(hunkId: string, lineNumber: number) {
    super(`Hunk "${hunkId}" does not match the text at line ${lineNumber}.`);
    this.name = "DiffPatchConflictError";
    this.hunkId = hunkId;
    this.lineNumber = lineNumber;
  }
}

const gitPathEscapes: Readonly<Record<string, string>> = {
  a: "\x07",
  b: "\b",
  t: "\t",
  n: "\n",
  v: "\v",
  f: "\f",
  r: "\r",
  '"': '"',
  "\\": "\\",
};

function decodeGitPath(path: string): string {
  if (!(path.startsWith('"') && path.endsWith('"'))) return path;
  return path
    .slice(1, -1)
    .replace(
      /(?:\\[0-3][0-7]{2})+|\\([abtnvfr"\\])/g,
      (escaped, character: string | undefined) => {
        if (character !== undefined) return gitPathEscapes[character];
        const bytes = escaped
          .slice(1)
          .split("\\")
          .map((octal) => Number.parseInt(octal, 8));
        return new TextDecoder("utf-8", { ignoreBOM: true }).decode(
          Uint8Array.from(bytes),
        );
      },
    );
}

function encodeGitPath(path: string): string {
  let quoted = "";
  for (const byte of new TextEncoder().encode(path)) {
    const character = String.fromCharCode(byte);
    const escape = Object.keys(gitPathEscapes).find(
      (key) => gitPathEscapes[key] === character,
    );
    if (escape) quoted += `\\${escape}`;
    else if (byte < 32 || byte >= 127)
      quoted += `\\${byte.toString(8).padStart(3, "0")}`;
    else quoted += character;
  }
  return quoted === path && path.trim() === path ? path : `"${quoted}"`;
}

/** Reads the path of a `---` or `+++` header, without its tab-separated timestamp. */
function parseHeaderPath(header: string): string {
  const path = decodeGitPath(header.slice(4).split("\t", 1)[0].trim());
  return path.startsWith("a/") || path.startsWith("b/") ? path.slice(2) : path;
}

function inferStatus(oldPath: string, newPath: string): DiffFileStatus {
  if (oldPath === "/dev/null") return "added";
  if (newPath === "/dev/null") return "deleted";
  if (oldPath !== newPath) return "renamed";
  return "modified";
}

interface TextLine {
  readonly text: string;
  /** Line terminator; empty only for a last line without one. */
  readonly eol: "" | "\n" | "\r\n";
}

function splitTextLines(text: string): TextLine[] {
  return (text.match(/[^\n]*\n|[^\n]+$/g) ?? []).map((line) => {
    const eol = line.endsWith("\r\n")
      ? "\r\n"
      : line.endsWith("\n")
        ? "\n"
        : "";
    return { text: line.slice(0, line.length - eol.length), eol };
  });
}

/** Key for line comparison: a missing final newline makes the last line different. */
function lineKey(line: TextLine): string {
  return line.eol ? line.text : `${line.text}\0`;
}

/** Marks a diff line that comes from a last line without a terminator. */
function newlineFlag(line: TextLine): { noTrailingNewline?: true } {
  return line.eol ? {} : { noTrailingNewline: true };
}

/**
 * Parses a standard unified diff (including multi-file `git diff` output) into
 * structured {@link ParsedDiffFile} records.
 */
export function parseUnifiedDiff(patchText: string): ParsedDiffFile[] {
  const rawLines = patchText.split(/\r?\n/);
  const files: ParsedDiffFile[] = [];

  let oldPath = "";
  let newPath = "";
  let hunks: ParsedDiffHunk[] = [];
  let additions = 0;
  let deletions = 0;
  let activeFile = false;
  let gitFile = false;
  let renameFrom: string | undefined;
  let renameTo: string | undefined;

  let currentHunk: {
    oldStart: number;
    oldCount: number;
    newStart: number;
    newCount: number;
    header: string;
    oldLine: number;
    newLine: number;
    /** Lines of each side that the header still announces. */
    oldLeft: number;
    newLeft: number;
    lines: ParsedDiffLine[];
  } | null = null;

  const invalidHunkCount = (): never => {
    throw new SyntaxError(
      `Unified diff hunk line counts do not match the header for "${newPath}".`,
    );
  };

  const finishHunk = (): void => {
    if (!currentHunk) return;
    if (currentHunk.oldLeft !== 0 || currentHunk.newLeft !== 0)
      invalidHunkCount();
    const filePath = newPath === "/dev/null" ? oldPath : newPath;
    const hunkIndex = hunks.length;
    hunks.push({
      id: `${filePath}#${hunkIndex}`,
      filePath,
      hunkIndex,
      oldStart: currentHunk.oldStart,
      oldCount: currentHunk.oldCount,
      newStart: currentHunk.newStart,
      newCount: currentHunk.newCount,
      header: currentHunk.header,
      lines: currentHunk.lines,
    });
    currentHunk = null;
  };

  const finishFile = (): void => {
    finishHunk();
    if (activeFile || (renameFrom !== undefined && renameTo !== undefined)) {
      const original = activeFile ? oldPath : renameFrom!;
      const modified = activeFile ? newPath : renameTo!;
      files.push({
        oldPath: original,
        newPath: modified,
        path: modified === "/dev/null" ? original : modified,
        status: inferStatus(original, modified),
        hunks,
        additions,
        deletions,
      });
    }
    oldPath = "";
    newPath = "";
    hunks = [];
    additions = 0;
    deletions = 0;
    activeFile = false;
    gitFile = false;
    renameFrom = undefined;
    renameTo = undefined;
  };

  const hunkHeaderRe = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];

    const nextFile =
      line.startsWith("--- ") && rawLines[i + 1]?.startsWith("+++ ");
    if (currentHunk) {
      const needsLines = currentHunk.oldLeft > 0 || currentHunk.newLeft > 0;
      const marker =
        line === "" && needsLines && i < rawLines.length - 1 ? " " : line[0];
      // A deleted "-- x" line reads "--- x". A header pair can start a
      // plain unified diff file once the current hunk has consumed its lines.
      if (
        !(nextFile && !needsLines && !gitFile) &&
        (marker === "+" || marker === "-" || marker === " ")
      ) {
        if (marker !== "+" && currentHunk.oldLeft-- <= 0) invalidHunkCount();
        if (marker !== "-" && currentHunk.newLeft-- <= 0) invalidHunkCount();
        const kind =
          marker === "+" ? "add" : marker === "-" ? "delete" : "context";
        currentHunk.lines.push({
          kind,
          text: line.slice(1),
          oldLineNumber: kind === "add" ? null : currentHunk.oldLine++,
          newLineNumber: kind === "delete" ? null : currentHunk.newLine++,
        });
        if (kind === "add") additions++;
        if (kind === "delete") deletions++;
        continue;
      }
      if (
        line === "\\ No newline at end of file" &&
        currentHunk.lines.length > 0
      ) {
        const last = currentHunk.lines[currentHunk.lines.length - 1];
        currentHunk.lines[currentHunk.lines.length - 1] = {
          ...last,
          noTrailingNewline: true,
        };
        continue;
      }
      if (line || i === rawLines.length - 1) finishHunk();
    }

    if (line.startsWith("diff --git ")) {
      finishFile();
      gitFile = true;
      continue;
    }

    if (gitFile && line.startsWith("rename from ")) {
      renameFrom = decodeGitPath(line.slice(12));
      continue;
    }
    if (gitFile && line.startsWith("rename to ")) {
      renameTo = decodeGitPath(line.slice(10));
      continue;
    }

    if (line.startsWith("--- ")) {
      if (activeFile) finishFile();
      oldPath = parseHeaderPath(line);
      activeFile = true;
      continue;
    }

    if (line.startsWith("+++ ") && activeFile) {
      newPath = parseHeaderPath(line);
      continue;
    }

    const hunkMatch = hunkHeaderRe.exec(line);
    if (hunkMatch && activeFile) {
      finishHunk();
      const oldStart = Number.parseInt(hunkMatch[1], 10);
      const oldCount =
        hunkMatch[2] !== undefined ? Number.parseInt(hunkMatch[2], 10) : 1;
      const newStart = Number.parseInt(hunkMatch[3], 10);
      const newCount =
        hunkMatch[4] !== undefined ? Number.parseInt(hunkMatch[4], 10) : 1;
      currentHunk = {
        oldStart,
        oldCount,
        newStart,
        newCount,
        header: hunkMatch[5].trim(),
        oldLine: oldStart,
        newLine: newStart,
        oldLeft: oldCount,
        newLeft: newCount,
        lines: [],
      };
      continue;
    }
  }

  finishFile();
  return files;
}

/**
 * Serializes structured {@link ParsedDiffFile} records back to standard unified
 * diff text. Every line, the last one included, ends with a newline.
 */
export function formatUnifiedDiff(files: readonly ParsedDiffFile[]): string {
  const out: string[] = [];
  for (const file of files) {
    const oldHeader =
      file.oldPath === "/dev/null"
        ? "/dev/null"
        : encodeGitPath(`a/${file.oldPath}`);
    const newHeader =
      file.newPath === "/dev/null"
        ? "/dev/null"
        : encodeGitPath(`b/${file.newPath}`);
    if (file.status === "renamed" && file.hunks.length === 0) {
      out.push(
        `diff --git ${oldHeader} ${newHeader}`,
        "similarity index 100%",
        `rename from ${encodeGitPath(file.oldPath)}`,
        `rename to ${encodeGitPath(file.newPath)}`,
      );
      continue;
    }
    out.push(`--- ${oldHeader}`);
    out.push(`+++ ${newHeader}`);
    for (const hunk of file.hunks) {
      const suffix = hunk.header ? ` ${hunk.header}` : "";
      out.push(
        `@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@${suffix}`,
      );
      for (const line of hunk.lines) {
        const prefix =
          line.kind === "add" ? "+" : line.kind === "delete" ? "-" : " ";
        out.push(`${prefix}${line.text}`);
        if (line.noTrailingNewline) {
          out.push("\\ No newline at end of file");
        }
      }
    }
  }
  return out.map((line) => `${line}\n`).join("");
}

/**
 * Computes a {@link ParsedDiffFile} directly from original and modified file
 * strings using `@fourjs/ui/editor`'s Myers line-diff engine.
 */
export function createUnifiedDiffFromText(
  oldPath: string,
  newPath: string,
  originalText: string,
  modifiedText: string,
  options: CreateUnifiedDiffOptions = {},
): ParsedDiffFile {
  const contextLines = options.contextLines ?? 3;
  if (!Number.isSafeInteger(contextLines) || contextLines < 0) {
    throw new RangeError("contextLines must be a nonnegative safe integer.");
  }
  const origLines = splitTextLines(originalText);
  const modLines = splitTextLines(modifiedText);
  const diff = computeLineDiff(origLines.map(lineKey), modLines.map(lineKey), {
    ignoreTrimWhitespace: false,
    computeCharChanges: false,
  });

  const filePath = newPath === "/dev/null" ? oldPath : newPath;
  if (diff.identical || diff.changes.length === 0) {
    return {
      oldPath,
      newPath,
      path: filePath,
      status: inferStatus(oldPath, newPath),
      hunks: [],
      additions: 0,
      deletions: 0,
    };
  }

  // Group nearby line changes whose context windows overlap
  interface ChangeWindow {
    origStart: number; // 1-based inclusive
    origEnd: number; // 1-based inclusive (origEnd < origStart => 0 lines)
    modStart: number;
    modEnd: number;
    changes: Array<{
      origStart: number;
      origEnd: number;
      modStart: number;
      modEnd: number;
    }>;
  }

  const windows: ChangeWindow[] = [];
  for (const ch of diff.changes) {
    const isInsert = ch.originalEndLineNumber === 0;
    const isDelete = ch.modifiedEndLineNumber === 0;
    const origAnchorStart = isInsert
      ? ch.originalStartLineNumber + 1
      : ch.originalStartLineNumber;
    const origAnchorEnd = isInsert
      ? ch.originalStartLineNumber
      : ch.originalEndLineNumber;
    const modAnchorStart = isDelete
      ? ch.modifiedStartLineNumber + 1
      : ch.modifiedStartLineNumber;
    const modAnchorEnd = isDelete
      ? ch.modifiedStartLineNumber
      : ch.modifiedEndLineNumber;

    const ctxOrigStart = Math.max(1, origAnchorStart - contextLines);
    const ctxOrigEnd = Math.min(origLines.length, origAnchorEnd + contextLines);
    const ctxModStart = Math.max(1, modAnchorStart - contextLines);
    const ctxModEnd = Math.min(modLines.length, modAnchorEnd + contextLines);

    const entry = {
      origStart: origAnchorStart,
      origEnd: origAnchorEnd,
      modStart: modAnchorStart,
      modEnd: modAnchorEnd,
    };

    const prev = windows[windows.length - 1];
    if (prev && ctxOrigStart <= prev.origEnd + 1) {
      prev.origEnd = Math.max(prev.origEnd, ctxOrigEnd);
      prev.modEnd = Math.max(prev.modEnd, ctxModEnd);
      prev.changes.push(entry);
    } else {
      windows.push({
        origStart: ctxOrigStart,
        origEnd: ctxOrigEnd,
        modStart: ctxModStart,
        modEnd: ctxModEnd,
        changes: [entry],
      });
    }
  }

  const hunks: ParsedDiffHunk[] = [];
  let totalAdditions = 0;
  let totalDeletions = 0;

  for (let wIdx = 0; wIdx < windows.length; wIdx++) {
    const win = windows[wIdx];
    const lines: ParsedDiffLine[] = [];
    let oCursor = win.origStart;
    let mCursor = win.modStart;

    for (const ch of win.changes) {
      while (oCursor < ch.origStart && mCursor < ch.modStart) {
        lines.push({
          kind: "context",
          text: origLines[oCursor - 1].text,
          oldLineNumber: oCursor,
          newLineNumber: mCursor,
          ...newlineFlag(origLines[oCursor - 1]),
        });
        oCursor++;
        mCursor++;
      }
      while (oCursor <= ch.origEnd) {
        lines.push({
          kind: "delete",
          text: origLines[oCursor - 1].text,
          oldLineNumber: oCursor,
          newLineNumber: null,
          ...newlineFlag(origLines[oCursor - 1]),
        });
        totalDeletions++;
        oCursor++;
      }
      while (mCursor <= ch.modEnd) {
        lines.push({
          kind: "add",
          text: modLines[mCursor - 1].text,
          oldLineNumber: null,
          newLineNumber: mCursor,
          ...newlineFlag(modLines[mCursor - 1]),
        });
        totalAdditions++;
        mCursor++;
      }
    }

    while (oCursor <= win.origEnd && mCursor <= win.modEnd) {
      lines.push({
        kind: "context",
        text: origLines[oCursor - 1].text,
        oldLineNumber: oCursor,
        newLineNumber: mCursor,
        ...newlineFlag(origLines[oCursor - 1]),
      });
      oCursor++;
      mCursor++;
    }

    const oldCount = lines.filter((l) => l.kind !== "add").length;
    const newCount = lines.filter((l) => l.kind !== "delete").length;
    // An empty side names the line before the change, as in standard diffs.
    const oldStart = oldCount === 0 ? win.origStart - 1 : win.origStart;
    const newStart = newCount === 0 ? win.modStart - 1 : win.modStart;

    hunks.push({
      id: `${filePath}#${wIdx}`,
      filePath,
      hunkIndex: wIdx,
      oldStart,
      oldCount,
      newStart,
      newCount,
      header: "",
      lines,
    });
  }

  return {
    oldPath,
    newPath,
    path: filePath,
    status: inferStatus(oldPath, newPath),
    hunks,
    additions: totalAdditions,
    deletions: totalDeletions,
  };
}

interface MutableThread {
  readonly id: string;
  readonly filePath: string;
  readonly lineNumber: number;
  readonly side: DiffCommentSide;
  resolved: boolean;
  readonly comments: DiffReviewComment[];
}

/**
 * Interactive multi-file diff review session tracking per-hunk accept/reject
 * staging decisions, selective patch application, pending-hunk navigation, and
 * inline comment threads.
 */
export class DiffReviewSession implements EditorDisposable {
  readonly #onDidChange = new EventSignal<DiffReviewChangeEvent>();
  readonly #files: readonly ParsedDiffFile[];
  readonly #orderedHunks: readonly ParsedDiffHunk[];
  readonly #hunkStatus = new Map<string, HunkReviewStatus>();
  readonly #threads = new Map<string, MutableThread>();
  #nextThreadSeq = 1;
  #nextCommentSeq = 1;
  #disposed = false;

  constructor(files: readonly ParsedDiffFile[]) {
    this.#files = [...files];
    const allHunks: ParsedDiffHunk[] = [];
    for (const file of this.#files) {
      for (const hunk of file.hunks) {
        allHunks.push(hunk);
        this.#hunkStatus.set(hunk.id, "pending");
      }
    }
    this.#orderedHunks = allHunks;
  }

  /** Creates a review session directly from raw unified diff text. */
  static fromUnifiedDiff(patchText: string): DiffReviewSession {
    return new DiffReviewSession(parseUnifiedDiff(patchText));
  }

  /** Fires whenever hunk decisions or review threads change. */
  get onDidChange(): IEvent<DiffReviewChangeEvent> {
    return this.#onDidChange.event;
  }

  /** Returns all diff files in this review session. */
  getFiles(): readonly ParsedDiffFile[] {
    return this.#files;
  }

  /** Returns the current review status for a hunk ID. */
  getHunkStatus(hunkId: string): HunkReviewStatus {
    return this.#hunkStatus.get(hunkId) ?? "pending";
  }

  /** Marks a hunk as accepted for selective patch application. */
  acceptHunk(hunkId: string): void {
    this.#setHunkStatus(hunkId, "accepted");
  }

  /** Marks a hunk as rejected. */
  rejectHunk(hunkId: string): void {
    this.#setHunkStatus(hunkId, "rejected");
  }

  /** Resets a hunk back to `"pending"`. */
  resetHunk(hunkId: string): void {
    this.#setHunkStatus(hunkId, "pending");
  }

  /** Accepts all hunks belonging to `filePath`. */
  acceptFile(filePath: string): void {
    this.#setFileStatus(filePath, "accepted");
  }

  /** Rejects all hunks belonging to `filePath`. */
  rejectFile(filePath: string): void {
    this.#setFileStatus(filePath, "rejected");
  }

  /** Accepts every hunk across all files. */
  acceptAll(): void {
    this.#setAllStatus("accepted");
  }

  /** Resets every hunk across all files back to `"pending"`. */
  resetAll(): void {
    this.#setAllStatus("pending");
  }

  /**
   * Returns the next pending hunk after `afterHunkId` (wrapping around), or
   * `null` if no hunks remain pending.
   */
  nextPendingHunk(afterHunkId?: string): ParsedDiffHunk | null {
    const count = this.#orderedHunks.length;
    if (count === 0) return null;
    const startIdx = afterHunkId
      ? (this.#orderedHunks.findIndex((h) => h.id === afterHunkId) + 1) % count
      : 0;
    for (let step = 0; step < count; step++) {
      const hunk = this.#orderedHunks[(startIdx + step) % count];
      if (this.#hunkStatus.get(hunk.id) === "pending") {
        return hunk;
      }
    }
    return null;
  }

  /**
   * Returns the previous pending hunk before `beforeHunkId` (wrapping around),
   * or `null` if no hunks remain pending. An unknown ID starts at the last hunk.
   */
  previousPendingHunk(beforeHunkId?: string): ParsedDiffHunk | null {
    const count = this.#orderedHunks.length;
    if (count === 0) return null;
    const idx = this.#orderedHunks.findIndex((h) => h.id === beforeHunkId);
    const startIdx = (Math.max(idx, 0) - 1 + count) % count;
    for (let step = 0; step < count; step++) {
      const hunk = this.#orderedHunks[(startIdx - step + count) % count];
      if (this.#hunkStatus.get(hunk.id) === "pending") {
        return hunk;
      }
    }
    return null;
  }

  /**
   * Applies ONLY the `"accepted"` hunks for `filePath` onto `originalText`,
   * leaving pending and rejected hunks untouched. Unchanged lines keep their
   * line endings; added lines use the ending of the first line.
   *
   * @throws {@link DiffPatchConflictError} when an accepted hunk does not match
   * `originalText`.
   */
  applyAcceptedHunks(filePath: string, originalText: string): string {
    const file = this.#files.find((f) => f.path === filePath);
    if (!file) return originalText;
    const accepted = file.hunks.filter(
      (h) => this.#hunkStatus.get(h.id) === "accepted",
    );
    if (accepted.length === 0) return originalText;

    const origLines = splitTextLines(originalText);
    const eol = origLines[0]?.eol || "\n";
    const out: TextLine[] = [];
    let cursor = 0; // zero-based next original line to emit

    for (const hunk of accepted) {
      const start = hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart - 1;
      if (start < cursor || start > origLines.length) {
        throw new DiffPatchConflictError(hunk.id, start + 1);
      }
      while (cursor < start) out.push(origLines[cursor++]);
      for (const line of hunk.lines) {
        if (line.kind === "add") {
          out.push({
            text: line.text,
            eol: line.noTrailingNewline ? "" : eol,
          });
          continue;
        }
        const current = origLines.at(cursor);
        if (
          current?.text !== line.text ||
          (current.eol === "") !== (line.noTrailingNewline === true)
        ) {
          throw new DiffPatchConflictError(hunk.id, cursor + 1);
        }
        if (line.kind === "context") out.push(current);
        cursor++;
      }
    }

    while (cursor < origLines.length) out.push(origLines[cursor++]);
    // Only the last line can lack a terminator.
    return out
      .map(
        (line, i) =>
          line.text + (i < out.length - 1 ? line.eol || eol : line.eol),
      )
      .join("");
  }

  /** Opens a new inline review comment thread on a file/line/side. */
  addCommentThread(
    filePath: string,
    lineNumber: number,
    side: DiffCommentSide,
    author: string,
    body: string,
    createdAt?: number,
  ): DiffReviewThread {
    const threadId = `thread-${this.#nextThreadSeq++}`;
    const seq = this.#nextCommentSeq++;
    const comment: DiffReviewComment = {
      id: `comment-${seq}`,
      author,
      body,
      createdAt: createdAt ?? seq,
    };
    const thread: MutableThread = {
      id: threadId,
      filePath,
      lineNumber,
      side,
      resolved: false,
      comments: [comment],
    };
    this.#threads.set(threadId, thread);
    this.#emit("thread");
    return this.#snapshotThread(thread);
  }

  /** Appends a reply to an existing review thread. */
  replyToThread(
    threadId: string,
    author: string,
    body: string,
    createdAt?: number,
  ): DiffReviewComment | null {
    const thread = this.#threads.get(threadId);
    if (!thread) return null;
    const seq = this.#nextCommentSeq++;
    const comment: DiffReviewComment = {
      id: `comment-${seq}`,
      author,
      body,
      createdAt: createdAt ?? seq,
    };
    thread.comments.push(comment);
    this.#emit("thread");
    return comment;
  }

  /** Marks a comment thread as resolved. */
  resolveThread(threadId: string): boolean {
    const thread = this.#threads.get(threadId);
    if (!thread || thread.resolved) return false;
    thread.resolved = true;
    this.#emit("thread");
    return true;
  }

  /** Reopens a previously resolved comment thread. */
  reopenThread(threadId: string): boolean {
    const thread = this.#threads.get(threadId);
    if (!thread || !thread.resolved) return false;
    thread.resolved = false;
    this.#emit("thread");
    return true;
  }

  /** Deletes a comment thread by ID. */
  deleteThread(threadId: string): boolean {
    if (!this.#threads.delete(threadId)) return false;
    this.#emit("thread");
    return true;
  }

  /** Lists review threads, optionally filtered by file path or resolved state. */
  getThreads(filter: DiffThreadFilter = {}): readonly DiffReviewThread[] {
    const result: DiffReviewThread[] = [];
    for (const thread of this.#threads.values()) {
      if (
        filter.filePath !== undefined &&
        thread.filePath !== filter.filePath
      ) {
        continue;
      }
      if (
        filter.resolved !== undefined &&
        thread.resolved !== filter.resolved
      ) {
        continue;
      }
      result.push(this.#snapshotThread(thread));
    }
    return result;
  }

  /** Computes aggregate counts for hunks, line deltas, and comment threads. */
  getSummary(): DiffReviewSummary {
    let acceptedHunks = 0;
    let rejectedHunks = 0;
    let pendingHunks = 0;
    for (const status of this.#hunkStatus.values()) {
      if (status === "accepted") acceptedHunks++;
      else if (status === "rejected") rejectedHunks++;
      else pendingHunks++;
    }
    let additions = 0;
    let deletions = 0;
    for (const file of this.#files) {
      additions += file.additions;
      deletions += file.deletions;
    }
    let openThreads = 0;
    let resolvedThreads = 0;
    for (const thread of this.#threads.values()) {
      if (thread.resolved) resolvedThreads++;
      else openThreads++;
    }
    return {
      totalFiles: this.#files.length,
      totalHunks: this.#orderedHunks.length,
      acceptedHunks,
      rejectedHunks,
      pendingHunks,
      additions,
      deletions,
      openThreads,
      resolvedThreads,
    };
  }

  /** Disposes event listeners held by this session. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#onDidChange.dispose();
  }

  #setHunkStatus(hunkId: string, status: HunkReviewStatus): void {
    if (!this.#hunkStatus.has(hunkId)) return;
    if (this.#hunkStatus.get(hunkId) === status) return;
    this.#hunkStatus.set(hunkId, status);
    this.#emit("hunk");
  }

  #setFileStatus(filePath: string, status: HunkReviewStatus): void {
    let changed = false;
    for (const hunk of this.#orderedHunks) {
      if (
        hunk.filePath === filePath &&
        this.#hunkStatus.get(hunk.id) !== status
      ) {
        this.#hunkStatus.set(hunk.id, status);
        changed = true;
      }
    }
    if (changed) this.#emit("hunk");
  }

  #setAllStatus(status: HunkReviewStatus): void {
    let changed = false;
    for (const hunk of this.#orderedHunks) {
      if (this.#hunkStatus.get(hunk.id) !== status) {
        this.#hunkStatus.set(hunk.id, status);
        changed = true;
      }
    }
    if (changed) this.#emit("hunk");
  }

  #snapshotThread(thread: MutableThread): DiffReviewThread {
    return {
      id: thread.id,
      filePath: thread.filePath,
      lineNumber: thread.lineNumber,
      side: thread.side,
      resolved: thread.resolved,
      comments: [...thread.comments],
    };
  }

  #emit(reason: DiffReviewChangeReason): void {
    if (this.#disposed) return;
    this.#onDidChange.fire({ reason });
  }
}
