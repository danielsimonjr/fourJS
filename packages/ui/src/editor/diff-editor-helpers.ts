/**
 * Types, option resolvers, and decoration / view-zone projection helpers for
 * {@link DiffEditor}.
 */

import type { CodeEditor } from "./code-editor.js";
import type {
  EditorDimension,
  ICodeEditorViewState,
} from "./code-editor-types.js";
import type { IEditorOptions } from "./interaction/options-types.js";
import type { IModelDeltaDecoration } from "./model/decorations.js";
import type { ILineChange, UnchangedRegion } from "./model/diff-algorithm.js";
import { Range } from "./model/primitives.js";
import type { ITextModel } from "./model/text-model-types.js";
import {
  OverviewRulerLane,
  TrackedRangeStickiness,
  type EditorDisposable,
  type IEvent,
} from "./model/uri-events.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
} from "./view/dom-renderer.js";
import type { IViewZone } from "./widgets/widget-managers.js";

/** Default intrinsic diff editor width in logical pixels when none is specified. */
export const DEFAULT_DIFF_EDITOR_WIDTH = 800;

/** Default intrinsic diff editor height in logical pixels when none is specified. */
export const DEFAULT_DIFF_EDITOR_HEIGHT = 400;

/** Minimum allowed split view ratio (`original` width fraction). */
export const MIN_SPLIT_RATIO = 0.15;

/** Maximum allowed split view ratio (`original` width fraction). */
export const MAX_SPLIT_RATIO = 0.85;

/** Default split view ratio (`original` width fraction). */
const DEFAULT_SPLIT_RATIO = 0.5;

/** Default deterministic Myers edit-distance cap. */
const DEFAULT_MAX_COMPUTATION_EDIT_DISTANCE = 4096;

/** Default number of lines revealed when expanding a hidden unchanged region. */
const DEFAULT_HIDE_REVEAL_LINE_COUNT = 20;

/** Default minimum unchanged line count required before collapsing. */
const DEFAULT_HIDE_MINIMUM_LINE_COUNT = 4;

/** Default unchanged context lines kept visible around each hunk. */
const DEFAULT_HIDE_CONTEXT_LINE_COUNT = 3;

/** Overview ruler light-theme color for removed original lines. */
const DIFF_REMOVED_OVERVIEW_COLOR = "rgba(255, 0, 0, 0.7)";

/** Overview ruler dark-theme color for removed original lines. */
const DIFF_REMOVED_OVERVIEW_DARK_COLOR = "rgba(241, 76, 76, 0.7)";

/** Overview ruler light-theme color for inserted modified lines. */
const DIFF_INSERTED_OVERVIEW_COLOR = "rgba(0, 180, 0, 0.7)";

/** Overview ruler dark-theme color for inserted modified lines. */
const DIFF_INSERTED_OVERVIEW_DARK_COLOR = "rgba(115, 201, 145, 0.7)";

/**
 * Pair of text models displayed and compared by a {@link DiffEditor}.
 */
export interface IDiffEditorModel {
  /** Baseline (original / left) text model. */
  readonly original: ITextModel;
  /** Target (modified / right) text model. */
  readonly modified: ITextModel;
}

/**
 * Configuration options for collapsing unchanged line regions in a diff view.
 */
export interface IDiffEditorHideUnchangedRegionsOptions {
  /** Whether unchanged line regions should be collapsed. Defaults to `false`. */
  readonly enabled?: boolean;
  /** Number of lines revealed when expanding a collapsed region. Defaults to `20`. */
  readonly revealLineCount?: number;
  /** Minimum contiguous unchanged lines required to collapse a region. Defaults to `4`. */
  readonly minimumLineCount?: number;
  /** Number of unchanged context lines preserved above and below each hunk. Defaults to `3`. */
  readonly contextLineCount?: number;
}

/**
 * Fully resolved configuration for collapsing unchanged line regions.
 */
export interface ResolvedHideUnchangedRegionsOptions {
  /** Whether unchanged line regions are collapsed. */
  readonly enabled: boolean;
  /** Number of lines revealed when expanding a collapsed region. */
  readonly revealLineCount: number;
  /** Minimum contiguous unchanged lines required to collapse a region. */
  readonly minimumLineCount: number;
  /** Number of unchanged context lines preserved above and below each hunk. */
  readonly contextLineCount: number;
}

/**
 * Mutable configuration options for {@link DiffEditor}, extending standard
 * {@link IEditorOptions} forwarded to both child editors.
 */
export interface IDiffEditorOptions extends IEditorOptions {
  /** Render original and modified panes side-by-side (`true`) or inline (`false`). Defaults to `true`. */
  readonly renderSideBySide?: boolean;
  /** Allow editing the original (left) editor. Defaults to `false`. */
  readonly originalEditable?: boolean;
  /** Ignore leading and trailing whitespace differences per line. Defaults to `true`. */
  readonly ignoreTrimWhitespace?: boolean;
  /** Show gutter diff indicators on removed/inserted lines. Defaults to `true`. */
  readonly renderIndicators?: boolean;
  /** Allow resizing the split sash between panes. Defaults to `true`. */
  readonly enableSplitViewResizing?: boolean;
  /** Width ratio allocated to the original pane in side-by-side mode (clamped `0.15..0.85`). Defaults to `0.5`. */
  readonly splitViewDefaultRatio?: number;
  /** Deterministic Myers edit-distance cap passed to {@link computeLineDiff}. Defaults to `4096`. */
  readonly maxComputationEditDistance?: number;
  /** Configuration for collapsing unchanged line regions. */
  readonly hideUnchangedRegions?: IDiffEditorHideUnchangedRegionsOptions;
  /** Synchronize vertical and horizontal scroll between panes in side-by-side mode. Defaults to `true`. */
  readonly syncScroll?: boolean;
}

/**
 * Construction options accepted by {@link DiffEditor} and
 * {@link createDiffEditor}.
 */
export interface IStandaloneDiffEditorConstructionOptions extends IDiffEditorOptions {
  /** Optional initial color theme name applied to the theme service. */
  readonly theme?: string;
}

/**
 * Validated snapshot of diff-specific configuration options.
 */
export interface ResolvedDiffEditorOptions {
  /** Whether original and modified editors are laid out side-by-side. */
  readonly renderSideBySide: boolean;
  /** Whether the original editor is editable. */
  readonly originalEditable: boolean;
  /** Whether leading/trailing whitespace differences are ignored. */
  readonly ignoreTrimWhitespace: boolean;
  /** Whether gutter diff indicators are rendered. */
  readonly renderIndicators: boolean;
  /** Whether split view resizing is enabled. */
  readonly enableSplitViewResizing: boolean;
  /** Clamped width ratio allocated to the original pane (`0.15..0.85`). */
  readonly splitViewDefaultRatio: number;
  /** Deterministic Myers edit-distance budget. */
  readonly maxComputationEditDistance: number;
  /** Resolved unchanged-region collapsing options. */
  readonly hideUnchangedRegions: ResolvedHideUnchangedRegionsOptions;
  /** Whether side-by-side pane scrolling is synchronized. */
  readonly syncScroll: boolean;
}

/**
 * Serializable view state pairing the original and modified editor view states.
 */
export interface IDiffEditorViewState {
  /** Captured view state of the original editor, or `null` when detached. */
  readonly original: ICodeEditorViewState | null;
  /** Captured view state of the modified editor, or `null` when detached. */
  readonly modified: ICodeEditorViewState | null;
}

/**
 * Event payload emitted whenever the diff editor recomputes line changes and
 * unchanged regions.
 */
export interface IDiffUpdateEvent {
  /** Ordered line-level diff hunks between original and modified models. */
  readonly lineChanges: readonly ILineChange[];
  /** Collapsible unchanged regions when `hideUnchangedRegions.enabled` is `true`, otherwise empty. */
  readonly unchangedRegions: readonly UnchangedRegion[];
  /** `true` when original and modified models have zero diff hunks. */
  readonly identical: boolean;
  /** `true` when computation reached `maxComputationEditDistance` early. */
  readonly quitEarly: boolean;
}

/**
 * Headless descriptor stored in a side-by-side alignment spacer view zone when
 * no DOM host is mounted.
 */
export interface DiffSpacerZoneData {
  /** Discriminator identifying an alignment spacer zone. */
  readonly kind: "diff-spacer";
  /** Which pane hosts this alignment spacer. */
  readonly side: "original" | "modified";
  /** Number of spacer lines inserted to align with the opposite pane. */
  readonly lineCount: number;
}

/**
 * Headless descriptor stored in an inline deleted-lines view zone on the
 * modified editor when `renderSideBySide` is `false` and no DOM host is mounted.
 */
export interface DiffInlineDeletedZoneData {
  /** Discriminator identifying an inline deleted-lines zone. */
  readonly kind: "diff-inline-deleted";
  /** 1-based first deleted line number in the original document. */
  readonly startLineNumber: number;
  /** Deleted original line contents in document order. */
  readonly lines: readonly string[];
  /** Joined deleted text separated by `\n`. */
  readonly text: string;
}

/**
 * Monaco-compatible standalone diff editor interface coordinating two
 * {@link CodeEditor} panes with live diffing, decoration projection, view-zone
 * alignment, synchronized scrolling, hunk navigation, and hunk reversion.
 */
export interface IStandaloneDiffEditor extends EditorDisposable {
  /** Returns the deterministic unique diff editor identifier (e.g. `"diff-editor-1"`). */
  getId(): string;
  /** Returns the attached {@link IDiffEditorModel}, or `null` when detached. */
  getModel(): IDiffEditorModel | null;
  /** Attaches a pair of models to compare (or detaches when `null`). */
  setModel(model: IDiffEditorModel | null): void;
  /** Returns the original (left / baseline) child {@link CodeEditor}. */
  getOriginalEditor(): CodeEditor;
  /** Returns the modified (right / target) child {@link CodeEditor}. */
  getModifiedEditor(): CodeEditor;
  /** Returns the latest computed line diff hunks, or `null` when no model is attached. */
  getLineChanges(): readonly ILineChange[] | null;
  /** Returns the latest computed collapsible unchanged regions. */
  getUnchangedRegions(): readonly UnchangedRegion[];
  /**
   * Moves the modified editor cursor to and reveals the next or previous diff
   * hunk with wrap-around, returning the targeted hunk or `null` if none exist.
   */
  goToDiff(target: "next" | "previous"): ILineChange | null;
  /**
   * Reverts the hunk at `hunkIndex` in the modified model back to the original
   * model's lines via an undoable edit operation, respecting read-only mode.
   */
  revertHunk(hunkIndex: number): boolean;
  /** Merges diff-specific and base editor options, refreshing layout and diff as needed. */
  updateOptions(newOptions: IDiffEditorOptions): void;
  /** Returns the current resolved diff-specific options snapshot. */
  getDiffOptions(): ResolvedDiffEditorOptions;
  /** Lays out this diff editor widget and both child panes, optionally resizing to `dimension`. */
  layout(dimension?: EditorDimension): void;
  /** Moves focus to the modified child editor. */
  focus(): void;
  /** Captures view state for both original and modified child editors. */
  saveViewState(): IDiffEditorViewState;
  /** Restores previously captured view state onto both child editors. */
  restoreViewState(state: IDiffEditorViewState | null): void;
  /** Recomputes the diff, updates decorations/view zones/hidden areas, and emits {@link onDidUpdateDiff}. */
  recomputeDiff(): IDiffUpdateEvent | null;
  /** Event fired after each diff computation completes. */
  readonly onDidUpdateDiff: IEvent<IDiffUpdateEvent>;
  /** Event fired immediately before this diff editor finishes disposing. */
  readonly onDidDispose: IEvent<void>;
  /** Returns `true` if this diff editor has been disposed. */
  isDisposed(): boolean;
}

function clampFloat(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function clampInt(
  value: number | undefined,
  fallback: number,
  min: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.floor(value));
}

/** Resolves raw diff editor options with clamped defaults. */
export function resolveDiffOptions(
  raw: IDiffEditorOptions,
): ResolvedDiffEditorOptions {
  const rawHide = raw.hideUnchangedRegions;
  return {
    renderSideBySide: raw.renderSideBySide ?? true,
    originalEditable: raw.originalEditable ?? false,
    ignoreTrimWhitespace: raw.ignoreTrimWhitespace ?? true,
    renderIndicators: raw.renderIndicators ?? true,
    enableSplitViewResizing: raw.enableSplitViewResizing ?? true,
    splitViewDefaultRatio: clampFloat(
      raw.splitViewDefaultRatio,
      DEFAULT_SPLIT_RATIO,
      MIN_SPLIT_RATIO,
      MAX_SPLIT_RATIO,
    ),
    maxComputationEditDistance: clampInt(
      raw.maxComputationEditDistance,
      DEFAULT_MAX_COMPUTATION_EDIT_DISTANCE,
      0,
    ),
    hideUnchangedRegions: {
      enabled: rawHide?.enabled ?? false,
      revealLineCount: clampInt(
        rawHide?.revealLineCount,
        DEFAULT_HIDE_REVEAL_LINE_COUNT,
        1,
      ),
      minimumLineCount: clampInt(
        rawHide?.minimumLineCount,
        DEFAULT_HIDE_MINIMUM_LINE_COUNT,
        1,
      ),
      contextLineCount: clampInt(
        rawHide?.contextLineCount,
        DEFAULT_HIDE_CONTEXT_LINE_COUNT,
        0,
      ),
    },
    syncScroll: raw.syncScroll ?? true,
  };
}

/** Deep-merges diff options patches while preserving nested `hideUnchangedRegions`. */
export function mergeRawDiffOptions(
  base: IDiffEditorOptions,
  patch: IDiffEditorOptions,
): IDiffEditorOptions {
  const mergedHide: IDiffEditorHideUnchangedRegionsOptions | undefined =
    patch.hideUnchangedRegions !== undefined
      ? {
          ...base.hideUnchangedRegions,
          ...patch.hideUnchangedRegions,
        }
      : base.hideUnchangedRegions;

  return {
    ...base,
    ...patch,
    ...(mergedHide !== undefined ? { hideUnchangedRegions: mergedHide } : {}),
  };
}

/** Extracts standard {@link IEditorOptions} forwarded to child editors. */
export function extractBaseEditorOptions(
  options: IStandaloneDiffEditorConstructionOptions,
): IEditorOptions {
  const {
    renderSideBySide: _renderSideBySide,
    originalEditable: _originalEditable,
    ignoreTrimWhitespace: _ignoreTrimWhitespace,
    renderIndicators: _renderIndicators,
    enableSplitViewResizing: _enableSplitViewResizing,
    splitViewDefaultRatio: _splitViewDefaultRatio,
    maxComputationEditDistance: _maxComputationEditDistance,
    hideUnchangedRegions: _hideUnchangedRegions,
    syncScroll: _syncScroll,
    theme: _theme,
    ...baseOptions
  } = options;
  return baseOptions;
}

/** Returns the 1-based target line number in the modified model for a hunk. */
export function getHunkModifiedTargetLine(
  change: ILineChange,
  modifiedLineCount: number,
): number {
  return Math.min(
    Math.max(1, modifiedLineCount),
    Math.max(1, change.modifiedStartLineNumber),
  );
}

/** Returns `true` when any `hideUnchangedRegions` option changed. */
export function hideUnchangedOptionsChanged(
  prev: ResolvedHideUnchangedRegionsOptions,
  next: ResolvedHideUnchangedRegionsOptions,
): boolean {
  return (
    prev.enabled !== next.enabled ||
    prev.revealLineCount !== next.revealLineCount ||
    prev.minimumLineCount !== next.minimumLineCount ||
    prev.contextLineCount !== next.contextLineCount
  );
}

/** Projects line and intra-line character diff decorations for original and modified models. */
export function buildDiffDecorations(
  changes: readonly ILineChange[],
  renderIndicators: boolean,
): {
  readonly origDeltas: IModelDeltaDecoration[];
  readonly modDeltas: IModelDeltaDecoration[];
} {
  const origDeltas: IModelDeltaDecoration[] = [];
  const modDeltas: IModelDeltaDecoration[] = [];

  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];

    if (change.originalEndLineNumber > 0) {
      origDeltas.push({
        range: new Range(
          change.originalStartLineNumber,
          1,
          change.originalEndLineNumber,
          1,
        ),
        options: {
          className: "four-editor-diff-removed-line",
          isWholeLine: true,
          ...(renderIndicators
            ? {
                linesDecorationsClassName: "four-editor-diff-removed-indicator",
              }
            : {}),
          overviewRuler: {
            color: DIFF_REMOVED_OVERVIEW_COLOR,
            darkColor: DIFF_REMOVED_OVERVIEW_DARK_COLOR,
            position: OverviewRulerLane.Full,
          },
          stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          description: "diff-removed-line",
        },
      });
    }

    if (change.modifiedEndLineNumber > 0) {
      modDeltas.push({
        range: new Range(
          change.modifiedStartLineNumber,
          1,
          change.modifiedEndLineNumber,
          1,
        ),
        options: {
          className: "four-editor-diff-inserted-line",
          isWholeLine: true,
          ...(renderIndicators
            ? {
                linesDecorationsClassName:
                  "four-editor-diff-inserted-indicator",
              }
            : {}),
          overviewRuler: {
            color: DIFF_INSERTED_OVERVIEW_COLOR,
            darkColor: DIFF_INSERTED_OVERVIEW_DARK_COLOR,
            position: OverviewRulerLane.Full,
          },
          stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          description: "diff-inserted-line",
        },
      });
    }

    if (change.charChanges) {
      for (let j = 0; j < change.charChanges.length; j++) {
        const cc = change.charChanges[j];

        if (
          cc.originalStartLineNumber !== cc.originalEndLineNumber ||
          cc.originalStartColumn !== cc.originalEndColumn
        ) {
          origDeltas.push({
            range: new Range(
              cc.originalStartLineNumber,
              cc.originalStartColumn,
              cc.originalEndLineNumber,
              cc.originalEndColumn,
            ),
            options: {
              className: "four-editor-diff-removed-char",
              inlineClassName: "four-editor-diff-removed-char",
              stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
              description: "diff-removed-char",
            },
          });
        }

        if (
          cc.modifiedStartLineNumber !== cc.modifiedEndLineNumber ||
          cc.modifiedStartColumn !== cc.modifiedEndColumn
        ) {
          modDeltas.push({
            range: new Range(
              cc.modifiedStartLineNumber,
              cc.modifiedStartColumn,
              cc.modifiedEndLineNumber,
              cc.modifiedEndColumn,
            ),
            options: {
              className: "four-editor-diff-inserted-char",
              inlineClassName: "four-editor-diff-inserted-char",
              stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
              description: "diff-inserted-char",
            },
          });
        }
      }
    }
  }

  return { origDeltas, modDeltas };
}

/** Creates a side-by-side alignment spacer zone node (DOM or headless data). */
export function createSpacerZoneNode(
  doc: EditorDOMDocumentLike | null,
  side: "original" | "modified",
  lineCount: number,
): EditorDOMElementLike | DiffSpacerZoneData {
  if (doc !== null) {
    const el = doc.createElement("div");
    el.setAttribute("data-four-diff-zone", "spacer");
    el.setAttribute("data-four-diff-side", side);
    el.setAttribute("data-four-diff-lines", String(lineCount));
    el.className = "four-editor-diff-spacer";
    return el;
  }
  return {
    kind: "diff-spacer",
    side,
    lineCount,
  };
}

/** Creates an inline deleted-lines zone node (DOM or headless data). */
export function createInlineDeletedZoneNode(
  doc: EditorDOMDocumentLike | null,
  lines: readonly string[],
  startLineNumber: number,
): EditorDOMElementLike | DiffInlineDeletedZoneData {
  const text = lines.join("\n");
  if (doc !== null) {
    const el = doc.createElement("div");
    el.setAttribute("data-four-diff-zone", "inline-deleted");
    el.setAttribute("data-four-diff-start-line", String(startLineNumber));
    el.setAttribute("data-four-diff-lines", String(lines.length));
    el.className = "four-editor-diff-inline-deleted";
    el.textContent = text;
    return el;
  }
  return {
    kind: "diff-inline-deleted",
    startLineNumber,
    lines,
    text,
  };
}

/** Builds alignment / inline deleted view zones for original and modified editors. */
export function buildDiffViewZones(
  changes: readonly ILineChange[],
  originalLines: readonly string[],
  renderSideBySide: boolean,
  doc: EditorDOMDocumentLike | null,
): {
  readonly nextOrigZones: IViewZone[];
  readonly nextModZones: IViewZone[];
} {
  const nextOrigZones: IViewZone[] = [];
  const nextModZones: IViewZone[] = [];

  if (renderSideBySide) {
    for (let i = 0; i < changes.length; i++) {
      const change = changes[i];
      const origCount =
        change.originalEndLineNumber > 0
          ? change.originalEndLineNumber - change.originalStartLineNumber + 1
          : 0;
      const modCount =
        change.modifiedEndLineNumber > 0
          ? change.modifiedEndLineNumber - change.modifiedStartLineNumber + 1
          : 0;

      if (modCount > origCount) {
        const delta = modCount - origCount;
        const afterLineNumber =
          change.originalEndLineNumber > 0
            ? change.originalEndLineNumber
            : change.originalStartLineNumber;
        nextOrigZones.push({
          afterLineNumber,
          heightInLines: delta,
          suppressMouseDown: true,
          domNode: createSpacerZoneNode(doc, "original", delta),
        });
      } else if (origCount > modCount) {
        const delta = origCount - modCount;
        const afterLineNumber =
          change.modifiedEndLineNumber > 0
            ? change.modifiedEndLineNumber
            : change.modifiedStartLineNumber;
        nextModZones.push({
          afterLineNumber,
          heightInLines: delta,
          suppressMouseDown: true,
          domNode: createSpacerZoneNode(doc, "modified", delta),
        });
      }
    }
  } else {
    for (let i = 0; i < changes.length; i++) {
      const change = changes[i];
      if (change.originalEndLineNumber <= 0) {
        continue;
      }
      const origCount =
        change.originalEndLineNumber - change.originalStartLineNumber + 1;
      const deletedLines = originalLines.slice(
        change.originalStartLineNumber - 1,
        change.originalEndLineNumber,
      );
      const afterLineNumber =
        change.modifiedEndLineNumber > 0
          ? change.modifiedStartLineNumber - 1
          : change.modifiedStartLineNumber;

      nextModZones.push({
        afterLineNumber,
        heightInLines: origCount,
        suppressMouseDown: true,
        domNode: createInlineDeletedZoneNode(
          doc,
          deletedLines,
          change.originalStartLineNumber,
        ),
      });
    }
  }

  return { nextOrigZones, nextModZones };
}
