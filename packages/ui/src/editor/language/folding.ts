/**
 * Stateful {@link FoldingController} managing synchronous/asynchronous
 * {@link FoldingRangeProvider} integration, fold/unfold/level commands,
 * edit tracking, hidden-range projection, and sticky scroll scope extraction
 * for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Folding region
 * lifecycle and provider priority semantics are compatible with the
 * MIT-licensed Monaco Editor / VS Code folding architecture.
 */

import type { ITextModel } from "../model/text-model-types.js";
import {
  CancellationTokenSource,
  EventSignal,
  type CancellationToken,
  type EditorDisposable,
  type IEvent,
  type IModelContentChange,
  type IModelContentChangedEvent,
} from "../model/uri-events.js";
import type { FoldGutterState } from "../view/view-snapshot.js";
import type { HiddenLineRange, StickyScrollScope } from "../view/word-wrap.js";
import {
  DEFAULT_FOLDING_MARKERS,
  FoldingRangeKind,
  computeIndentFoldingRanges,
  limitFoldingRanges,
  normalizeMaxRanges,
  type FoldingControllerOptions,
  type FoldingMarkers,
  type FoldingRange,
  type FoldingRangeProvider,
  type FoldingRegion,
  type IFoldingChangedEvent,
} from "./folding-indent.js";

/** Carriage return character code (`'\r'`). */
const CHAR_CR = 13;

/** Line feed character code (`'\n'`). */
const CHAR_LF = 10;

interface MutableRegion {
  startLineNumber: number;
  endLineNumber: number;
  isCollapsed: boolean;
  kind?: string;
  level: number;
}

function countNewLines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === CHAR_LF) {
      count++;
    } else if (code === CHAR_CR) {
      count++;
      if (i + 1 < text.length && text.charCodeAt(i + 1) === CHAR_LF) {
        i++;
      }
    }
  }
  return count;
}

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    "then" in value &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function sanitizeAndNormalizeRanges(
  rawRanges: readonly FoldingRange[],
  lineCount: number,
  maxRanges: number,
): FoldingRange[] {
  if (lineCount <= 1 || maxRanges <= 0 || rawRanges.length === 0) {
    return [];
  }

  const byStart = new Map<number, FoldingRange>();
  for (const raw of rawRanges) {
    if (!Number.isFinite(raw.start) || !Number.isFinite(raw.end)) {
      continue;
    }
    const start = Math.max(1, Math.floor(raw.start));
    const end = Math.min(lineCount, Math.floor(raw.end));
    if (start >= end) {
      continue;
    }
    if (!byStart.has(start)) {
      byStart.set(
        start,
        raw.kind !== undefined
          ? { start, end, kind: raw.kind }
          : { start, end },
      );
    }
  }

  const sorted = Array.from(byStart.values());
  sorted.sort((a, b) => a.start - b.start);
  return limitFoldingRanges(sorted, maxRanges);
}

function assignNestingLevels(regions: MutableRegion[]): void {
  const stack: number[] = [];
  for (const region of regions) {
    while (stack.length > 0 && stack[stack.length - 1] < region.endLineNumber) {
      stack.pop();
    }
    region.level = stack.length + 1;
    stack.push(region.endLineNumber);
  }
}

function buildHiddenRanges(
  regions: readonly MutableRegion[],
): HiddenLineRange[] {
  const merged: HiddenLineRange[] = [];
  for (const region of regions) {
    if (!region.isCollapsed) {
      continue;
    }
    const hiddenStart = region.startLineNumber + 1;
    const hiddenEnd = region.endLineNumber;
    if (merged.length === 0) {
      merged.push({ startLineNumber: hiddenStart, endLineNumber: hiddenEnd });
    } else {
      const last = merged[merged.length - 1];
      if (hiddenStart <= last.endLineNumber + 1) {
        merged[merged.length - 1] = {
          startLineNumber: last.startLineNumber,
          endLineNumber: Math.max(last.endLineNumber, hiddenEnd),
        };
      } else {
        merged.push({ startLineNumber: hiddenStart, endLineNumber: hiddenEnd });
      }
    }
  }
  return merged;
}

function regionsSnapshotEqual(
  a: readonly MutableRegion[],
  b: readonly MutableRegion[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ra = a[i];
    const rb = b[i];
    if (
      ra.startLineNumber !== rb.startLineNumber ||
      ra.endLineNumber !== rb.endLineNumber ||
      ra.isCollapsed !== rb.isCollapsed ||
      ra.kind !== rb.kind ||
      ra.level !== rb.level
    ) {
      return false;
    }
  }
  return true;
}

function toPublicRegion(region: MutableRegion): FoldingRegion {
  return region.kind !== undefined
    ? {
        startLineNumber: region.startLineNumber,
        endLineNumber: region.endLineNumber,
        isCollapsed: region.isCollapsed,
        kind: region.kind,
        level: region.level,
      }
    : {
        startLineNumber: region.startLineNumber,
        endLineNumber: region.endLineNumber,
        isCollapsed: region.isCollapsed,
        level: region.level,
      };
}

/**
 * Applies a single sequential content change to a tracked folding region,
 * returning the shifted region (unfolding automatically if the edit modifies
 * lines inside the region) or `null` if the region was eliminated.
 */
function applyChangeToRegion(
  region: MutableRegion,
  change: IModelContentChange,
): MutableRegion | null {
  const editStartLine = change.range.startLineNumber;
  const editEndLine = change.range.endLineNumber;
  const insertedNewLines = countNewLines(change.text);
  const removedLines = editEndLine - editStartLine;
  const lineDelta = insertedNewLines - removedLines;

  const rStart = region.startLineNumber;
  const rEnd = region.endLineNumber;

  // 1. Edit strictly after the region -> unaffected.
  if (editStartLine > rEnd) {
    return region;
  }

  // 2. Edit strictly before the region -> shift both endpoints.
  if (editEndLine < rStart) {
    return {
      startLineNumber: rStart + lineDelta,
      endLineNumber: rEnd + lineDelta,
      isCollapsed: region.isCollapsed,
      kind: region.kind,
      level: region.level,
    };
  }

  // 3. Deleting full lines immediately preceding rStart without modifying rStart.
  if (
    editStartLine < rStart &&
    editEndLine === rStart &&
    change.range.endColumn === 1
  ) {
    return {
      startLineNumber: rStart + lineDelta,
      endLineNumber: rEnd + lineDelta,
      isCollapsed: region.isCollapsed,
      kind: region.kind,
      level: region.level,
    };
  }

  // 4. Edit on the start header line only (editStartLine === rStart && editEndLine === rStart).
  if (editStartLine === rStart && editEndLine === rStart) {
    if (insertedNewLines === 0) {
      // Single-line edit on the visible header line does not touch hidden body.
      return region;
    }
    if (change.range.startColumn === 1 && change.range.endColumn === 1) {
      // Lines inserted at column 1 shift the header line and entire region down.
      return {
        startLineNumber: rStart + lineDelta,
        endLineNumber: rEnd + lineDelta,
        isCollapsed: region.isCollapsed,
        kind: region.kind,
        level: region.level,
      };
    }
    // Header line split mid-line -> expands body and auto-unfolds.
    return {
      startLineNumber: rStart,
      endLineNumber: rEnd + lineDelta,
      isCollapsed: false,
      kind: region.kind,
      level: region.level,
    };
  }

  // 5. Edit starts before rStart and extends into or past the region.
  if (editStartLine < rStart) {
    if (editEndLine >= rEnd) {
      return null;
    }
    const newStart = editStartLine + insertedNewLines;
    const newEnd = rEnd + lineDelta;
    return {
      startLineNumber: newStart,
      endLineNumber: newEnd,
      isCollapsed: false,
      kind: region.kind,
      level: region.level,
    };
  }

  // 6. Edit strictly contained within [rStart .. rEnd] (modifying interior or spanning header into body).
  if (editEndLine <= rEnd) {
    const newEnd = rEnd + lineDelta;
    if (newEnd <= rStart) {
      return null;
    }
    return {
      startLineNumber: rStart,
      endLineNumber: newEnd,
      isCollapsed: false,
      kind: region.kind,
      level: region.level,
    };
  }

  // 7. Edit starts inside [rStart .. rEnd] and extends past rEnd.
  if (editStartLine === rStart) {
    return null;
  }
  const newEnd =
    change.range.startColumn === 1
      ? editStartLine - 1 + insertedNewLines
      : editStartLine + insertedNewLines;
  if (newEnd <= rStart) {
    return null;
  }
  return {
    startLineNumber: rStart,
    endLineNumber: newEnd,
    isCollapsed: false,
    kind: region.kind,
    level: region.level,
  };
}

/**
 * Manages code folding state, provider refreshes, edit tracking, fold/unfold
 * commands, hidden-line interval projection, and sticky scroll scopes for an
 * {@link ITextModel}.
 */
export class FoldingController implements EditorDisposable {
  readonly #model: ITextModel;
  readonly #markers: FoldingMarkers | null;
  readonly #maxRanges: number;
  #provider: FoldingRangeProvider | null;
  #regions: MutableRegion[] = [];
  #hiddenRanges: HiddenLineRange[] = [];
  #requestGeneration = 0;
  #activeCts: CancellationTokenSource | null = null;
  #modelContentSub: EditorDisposable | null = null;
  #disposed = false;

  readonly #onDidChangeFolding = new EventSignal<IFoldingChangedEvent>();

  /**
   * Event fired whenever the set of folding regions or collapsed hidden ranges
   * changes.
   */
  readonly onDidChangeFolding: IEvent<IFoldingChangedEvent> =
    this.#onDidChangeFolding.event;

  /**
   * Creates a new {@link FoldingController} bound to `model`, computes initial
   * indent-based folding ranges, and starts an initial provider refresh when a
   * custom {@link FoldingRangeProvider} is supplied.
   */
  constructor(model: ITextModel, options: FoldingControllerOptions = {}) {
    this.#model = model;
    this.#markers =
      options.markers === undefined ? DEFAULT_FOLDING_MARKERS : options.markers;
    this.#provider = options.provider ?? null;
    this.#maxRanges = normalizeMaxRanges(options.maxRanges);

    const initialRanges = computeIndentFoldingRanges(this.#model, {
      markers: this.#markers,
      maxRanges: this.#maxRanges,
    });
    this.#replaceRegionsFromRanges(initialRanges, new Set<number>(), false);

    this.#modelContentSub = this.#model.onDidChangeContent((event) => {
      this.#handleModelContentChanged(event);
    });

    if (this.#provider !== null) {
      this.#triggerBackgroundRefresh();
    }
  }

  /**
   * Sets or clears the active {@link FoldingRangeProvider} and triggers a
   * refresh. Synchronous providers and `null` (falling back to indent folding)
   * apply immediately; asynchronous providers resolve via the latest monotonic
   * request generation.
   */
  setProvider(provider: FoldingRangeProvider | null): void {
    if (this.#disposed) return;
    this.#provider = provider;
    this.#triggerBackgroundRefresh();
  }

  /**
   * Recomputes folding ranges from the active {@link FoldingRangeProvider}
   * (or indent-based folding when no provider is set or the provider returns
   * `null`/`undefined`), preserving collapsed state by start line.
   *
   * Overlapping async refreshes use a monotonic request generation and
   * cooperative {@link CancellationToken} so stale provider responses are
   * always discarded.
   */
  refresh(token?: CancellationToken): Promise<void> {
    return this.#refreshInternal(token, true);
  }

  /**
   * Returns an ordered snapshot of all active {@link FoldingRegion}s sorted by
   * `startLineNumber` ascending.
   */
  getRegions(): readonly FoldingRegion[] {
    return this.#regions.map(toPublicRegion);
  }

  /**
   * Returns the {@link FoldingRegion} starting at 1-based `lineNumber`, or
   * `null` if no folding region starts on that line.
   */
  getRegionAtLine(lineNumber: number): FoldingRegion | null {
    const idx = this.#findRegionIndexByStart(lineNumber);
    return idx >= 0 ? toPublicRegion(this.#regions[idx]) : null;
  }

  /**
   * Returns the gutter chevron state (`"none" | "expanded" | "collapsed"`) for
   * 1-based `lineNumber`.
   */
  getFoldState(lineNumber: number): FoldGutterState {
    const idx = this.#findRegionIndexByStart(lineNumber);
    if (idx < 0) {
      return "none";
    }
    return this.#regions[idx].isCollapsed ? "collapsed" : "expanded";
  }

  /**
   * Collapses the folding region starting at `lineNumber`, or the innermost
   * enclosing folding region if `lineNumber` lies inside one. Returns `true`
   * if a region transitioned to collapsed.
   */
  fold(lineNumber: number): boolean {
    if (this.#disposed) return false;
    const idx = this.#findTargetRegionIndex(lineNumber);
    if (idx < 0) return false;
    const region = this.#regions[idx];
    if (region.isCollapsed) return false;
    region.isCollapsed = true;
    this.#syncHiddenRangesAndEmit();
    return true;
  }

  /**
   * Expands the folding region starting at `lineNumber` (or the innermost
   * enclosing collapsed/matching region when `lineNumber` is inside one). When
   * `recursive` is `true`, also expands all nested descendant regions inside
   * the target region. Returns `true` if at least one region expanded.
   */
  unfold(lineNumber: number, recursive = false): boolean {
    if (this.#disposed) return false;

    let idx = this.#findRegionIndexByStart(lineNumber);
    if (idx < 0) {
      idx = this.#findInnermostEnclosingRegionIndex(lineNumber, true);
      if (idx < 0 && recursive) {
        idx = this.#findInnermostEnclosingRegionIndex(lineNumber, false);
      }
    }
    if (idx < 0) return false;

    const target = this.#regions[idx];
    let changed = false;

    if (target.isCollapsed) {
      target.isCollapsed = false;
      changed = true;
    }

    if (recursive) {
      const targetEnd = target.endLineNumber;
      for (let i = idx + 1; i < this.#regions.length; i++) {
        const candidate = this.#regions[i];
        if (candidate.startLineNumber > targetEnd) {
          break;
        }
        if (candidate.endLineNumber <= targetEnd && candidate.isCollapsed) {
          candidate.isCollapsed = false;
          changed = true;
        }
      }
    }

    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
    return changed;
  }

  /**
   * Toggles the collapsed state of the folding region starting at `lineNumber`
   * (or the innermost enclosing region). Returns `true` if a region was
   * toggled.
   */
  toggleFold(lineNumber: number): boolean {
    if (this.#disposed) return false;
    const idx = this.#findTargetRegionIndex(lineNumber);
    if (idx < 0) return false;
    const region = this.#regions[idx];
    region.isCollapsed = !region.isCollapsed;
    this.#syncHiddenRangesAndEmit();
    return true;
  }

  /**
   * Collapses every folding region in the document.
   */
  foldAll(): void {
    if (this.#disposed) return;
    let changed = false;
    for (const region of this.#regions) {
      if (!region.isCollapsed) {
        region.isCollapsed = true;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Expands every folding region in the document.
   */
  unfoldAll(): void {
    if (this.#disposed) return;
    let changed = false;
    for (const region of this.#regions) {
      if (region.isCollapsed) {
        region.isCollapsed = false;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Collapses all folding regions at the exact 1-based nesting depth `level`,
   * expanding regions at all other nesting levels so target regions are
   * cleanly visible.
   */
  foldLevel(level: number): void {
    if (this.#disposed || !Number.isFinite(level)) return;
    const targetLevel = Math.floor(level);
    if (targetLevel < 1) return;

    let changed = false;
    for (const region of this.#regions) {
      const shouldCollapse = region.level === targetLevel;
      if (region.isCollapsed !== shouldCollapse) {
        region.isCollapsed = shouldCollapse;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Collapses all folding regions whose `kind` is
   * {@link FoldingRangeKind.Comment}.
   */
  foldAllBlockComments(): void {
    if (this.#disposed) return;
    let changed = false;
    for (const region of this.#regions) {
      if (region.kind === FoldingRangeKind.Comment && !region.isCollapsed) {
        region.isCollapsed = true;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Collapses all folding regions whose `kind` is
   * {@link FoldingRangeKind.Region}.
   */
  foldAllMarkerRegions(): void {
    if (this.#disposed) return;
    let changed = false;
    for (const region of this.#regions) {
      if (region.kind === FoldingRangeKind.Region && !region.isCollapsed) {
        region.isCollapsed = true;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
  }

  /**
   * Expands every collapsed folding region currently hiding `lineNumber`
   * (`startLineNumber < lineNumber <= endLineNumber`), making `lineNumber`
   * visible. Returns `true` if any region was expanded.
   */
  unfoldIfHidden(lineNumber: number): boolean {
    if (this.#disposed) return false;
    let changed = false;
    for (const region of this.#regions) {
      if (region.startLineNumber >= lineNumber) {
        break;
      }
      if (region.isCollapsed && lineNumber <= region.endLineNumber) {
        region.isCollapsed = false;
        changed = true;
      }
    }
    if (changed) {
      this.#syncHiddenRangesAndEmit();
    }
    return changed;
  }

  /**
   * Returns `true` if 1-based `lineNumber` is currently hidden inside a
   * collapsed folding region (O(log H) binary search).
   */
  isLineHidden(lineNumber: number): boolean {
    const hidden = this.#hiddenRanges;
    let lo = 0;
    let hi = hidden.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const range = hidden[mid];
      if (lineNumber < range.startLineNumber) {
        hi = mid - 1;
      } else if (lineNumber > range.endLineNumber) {
        lo = mid + 1;
      } else {
        return true;
      }
    }
    return false;
  }

  /**
   * Returns merged, sorted hidden line intervals (`[startLineNumber + 1 .. endLineNumber]`)
   * ready to pass to `ViewportManager.setHiddenAreas`.
   */
  getHiddenRanges(): HiddenLineRange[] {
    return this.#hiddenRanges.map((r) => ({
      startLineNumber: r.startLineNumber,
      endLineNumber: r.endLineNumber,
    }));
  }

  /**
   * Returns enclosing code scopes derived from active non-comment/non-import
   * folding regions, ready to pass to `ViewportManager.setStickyScopes`.
   */
  getStickyScopes(): StickyScrollScope[] {
    const scopes: StickyScrollScope[] = [];
    for (const region of this.#regions) {
      if (
        region.kind === FoldingRangeKind.Comment ||
        region.kind === FoldingRangeKind.Imports
      ) {
        continue;
      }
      scopes.push({
        startLineNumber: region.startLineNumber,
        endLineNumber: region.endLineNumber,
      });
    }
    return scopes;
  }

  /**
   * Cancels pending async provider refreshes, detaches from model content
   * events, and disposes owned event signals.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#cancelActiveRequest();
    if (this.#modelContentSub !== null) {
      this.#modelContentSub.dispose();
      this.#modelContentSub = null;
    }
    this.#onDidChangeFolding.dispose();
    this.#regions = [];
    this.#hiddenRanges = [];
  }

  #cancelActiveRequest(): void {
    if (this.#activeCts !== null) {
      const prev = this.#activeCts;
      this.#activeCts = null;
      prev.dispose(true);
    }
  }

  #triggerBackgroundRefresh(preserveCollapsed = true): void {
    void this.#refreshInternal(undefined, preserveCollapsed).catch(() => {
      // Background refresh errors are swallowed to prevent unhandled rejections.
    });
  }

  #refreshInternal(
    token: CancellationToken | undefined,
    preserveCollapsed: boolean,
  ): Promise<void> {
    if (this.#disposed || token?.isCancellationRequested) {
      return Promise.resolve();
    }

    this.#cancelActiveRequest();
    const generation = ++this.#requestGeneration;
    const cts = new CancellationTokenSource();
    this.#activeCts = cts;

    let externalSub: EditorDisposable | null = null;
    if (token !== undefined) {
      externalSub = token.onCancellationRequested(() => {
        cts.cancel();
      });
    }

    const cleanup = (): void => {
      if (externalSub !== null) {
        externalSub.dispose();
        externalSub = null;
      }
      if (this.#activeCts === cts) {
        this.#activeCts = null;
      }
      cts.dispose();
    };

    if (this.#provider === null) {
      const indentRanges = computeIndentFoldingRanges(this.#model, {
        markers: this.#markers,
        maxRanges: this.#maxRanges,
      });
      this.#applyComputedRanges(indentRanges, preserveCollapsed);
      cleanup();
      return Promise.resolve();
    }

    const providerResult = this.#provider.provideFoldingRanges(
      this.#model,
      { maxRanges: this.#maxRanges },
      cts.token,
    );

    if (
      !isPromiseLike<readonly FoldingRange[] | null | undefined>(providerResult)
    ) {
      const cancelled =
        this.#disposed ||
        generation !== this.#requestGeneration ||
        cts.token.isCancellationRequested;
      cleanup();
      if (!cancelled) {
        this.#applyProviderResult(providerResult, preserveCollapsed);
      }
      return Promise.resolve();
    }

    if (!preserveCollapsed && this.#regions.length > 0) {
      this.#regions = [];
      this.#hiddenRanges = [];
      this.#emitChange();
    }

    return (async (): Promise<void> => {
      try {
        const resolved = await providerResult;
        if (
          this.#disposed ||
          generation !== this.#requestGeneration ||
          cts.token.isCancellationRequested
        ) {
          return;
        }
        this.#applyProviderResult(resolved, preserveCollapsed);
      } finally {
        cleanup();
      }
    })();
  }

  #applyProviderResult(
    result: readonly FoldingRange[] | null | undefined,
    preserveCollapsed: boolean,
  ): void {
    if (result === null || result === undefined) {
      const fallback = computeIndentFoldingRanges(this.#model, {
        markers: this.#markers,
        maxRanges: this.#maxRanges,
      });
      this.#applyComputedRanges(fallback, preserveCollapsed);
      return;
    }
    const sanitized = sanitizeAndNormalizeRanges(
      result,
      this.#model.getLineCount(),
      this.#maxRanges,
    );
    this.#applyComputedRanges(sanitized, preserveCollapsed);
  }

  #applyComputedRanges(
    ranges: readonly FoldingRange[],
    preserveCollapsed: boolean,
  ): void {
    const collapsedStarts = new Set<number>();
    if (preserveCollapsed) {
      for (const region of this.#regions) {
        if (region.isCollapsed) {
          collapsedStarts.add(region.startLineNumber);
        }
      }
    }
    this.#replaceRegionsFromRanges(ranges, collapsedStarts, true);
  }

  #replaceRegionsFromRanges(
    ranges: readonly FoldingRange[],
    collapsedStarts: ReadonlySet<number>,
    emitIfChanged: boolean,
  ): void {
    const nextRegions: MutableRegion[] = ranges.map((r) => ({
      startLineNumber: r.start,
      endLineNumber: r.end,
      isCollapsed: collapsedStarts.has(r.start),
      kind: r.kind,
      level: 1,
    }));
    assignNestingLevels(nextRegions);

    if (regionsSnapshotEqual(this.#regions, nextRegions)) {
      return;
    }

    this.#regions = nextRegions;
    this.#hiddenRanges = buildHiddenRanges(this.#regions);

    if (emitIfChanged) {
      this.#emitChange();
    }
  }

  #handleModelContentChanged(event: IModelContentChangedEvent): void {
    if (this.#disposed || event.isEolChange) {
      return;
    }

    if (event.isFlush) {
      if (this.#provider === null) {
        const nextRanges = computeIndentFoldingRanges(this.#model, {
          markers: this.#markers,
          maxRanges: this.#maxRanges,
        });
        this.#replaceRegionsFromRanges(nextRanges, new Set<number>(), true);
      } else {
        this.#triggerBackgroundRefresh(false);
      }
      return;
    }

    const lineCount = this.#model.getLineCount();
    let tracked: MutableRegion[] = this.#regions.map((r) => ({
      startLineNumber: r.startLineNumber,
      endLineNumber: r.endLineNumber,
      isCollapsed: r.isCollapsed,
      kind: r.kind,
      level: r.level,
    }));

    for (const change of event.changes) {
      const next: MutableRegion[] = [];
      for (const region of tracked) {
        const updated = applyChangeToRegion(region, change);
        if (updated !== null) {
          next.push(updated);
        }
      }
      tracked = next;
    }

    // Clamp surviving regions to valid post-edit line bounds and deduplicate starts.
    const deduped = new Map<number, MutableRegion>();
    for (const region of tracked) {
      const start = Math.max(1, region.startLineNumber);
      const end = Math.min(lineCount, region.endLineNumber);
      if (start < end && !deduped.has(start)) {
        deduped.set(start, {
          startLineNumber: start,
          endLineNumber: end,
          isCollapsed: region.isCollapsed,
          kind: region.kind,
          level: region.level,
        });
      }
    }

    const normalizedTracked = Array.from(deduped.values());
    normalizedTracked.sort((a, b) => a.startLineNumber - b.startLineNumber);
    assignNestingLevels(normalizedTracked);

    if (this.#provider === null) {
      const preservedCollapsed = new Set<number>();
      for (const region of normalizedTracked) {
        if (region.isCollapsed) {
          preservedCollapsed.add(region.startLineNumber);
        }
      }
      const recomputed = computeIndentFoldingRanges(this.#model, {
        markers: this.#markers,
        maxRanges: this.#maxRanges,
      });
      this.#replaceRegionsFromRanges(recomputed, preservedCollapsed, true);
      return;
    }

    if (regionsSnapshotEqual(this.#regions, normalizedTracked)) {
      return;
    }

    this.#regions = normalizedTracked;
    this.#hiddenRanges = buildHiddenRanges(this.#regions);
    this.#emitChange();
  }

  #findRegionIndexByStart(lineNumber: number): number {
    const regions = this.#regions;
    let lo = 0;
    let hi = regions.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const start = regions[mid].startLineNumber;
      if (lineNumber < start) {
        hi = mid - 1;
      } else if (lineNumber > start) {
        lo = mid + 1;
      } else {
        return mid;
      }
    }
    return -1;
  }

  #findInnermostEnclosingRegionIndex(
    lineNumber: number,
    collapsedOnly: boolean,
  ): number {
    const regions = this.#regions;
    let bestIndex = -1;
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i];
      if (r.startLineNumber > lineNumber) {
        break;
      }
      if (lineNumber <= r.endLineNumber) {
        if (!collapsedOnly || r.isCollapsed) {
          bestIndex = i;
        }
      }
    }
    return bestIndex;
  }

  #findTargetRegionIndex(lineNumber: number): number {
    const exact = this.#findRegionIndexByStart(lineNumber);
    if (exact >= 0) {
      return exact;
    }
    return this.#findInnermostEnclosingRegionIndex(lineNumber, false);
  }

  #syncHiddenRangesAndEmit(): void {
    this.#hiddenRanges = buildHiddenRanges(this.#regions);
    this.#emitChange();
  }

  #emitChange(): void {
    this.#onDidChangeFolding.fire({
      regions: this.getRegions(),
      hiddenRanges: this.getHiddenRanges(),
    });
  }
}
