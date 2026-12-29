/**
 * Standalone Monaco-compatible side-by-side and inline diff editor widget
 * (`DiffEditor` / `IStandaloneDiffEditor`) and {@link createDiffEditor} factory
 * for `@fourjs/ui`.
 *
 * Original native TypeScript implementation for fourJS extending
 * {@link UIWidget} and hosting two child {@link CodeEditor} widgets
 * (`originalEditor` and `modifiedEditor`) with live Myers O(ND) diffing,
 * line and intra-line character decoration projection, alignment / inline
 * deleted-line view zones, synchronized scrolling, collapsible unchanged
 * regions, hunk navigation, and undoable hunk reversion.
 *
 * Public API shape, decoration semantics, and side-by-side / inline diff
 * layout conventions are inspired by the MIT-licensed Monaco Editor / VS Code
 * diff editor architecture.
 */

import type { Vector2 } from "@fourjs/math";

import { UIWidget } from "../widget.js";

import {
  CodeEditor,
  type CodeEditorServices,
  type EditorDimension,
  type ICodeEditorViewState,
} from "./code-editor.js";
import type {
  IEditorDecorationsCollection,
  IModelDeltaDecoration,
} from "./decorations.js";
import {
  computeLineDiff,
  computeUnchangedRegions,
  type ILineChange,
  type UnchangedRegion,
} from "./diff-algorithm.js";
import type { IEditorOptions } from "./options.js";
import type { ITextModel } from "./text-model.js";
import {
  EventSignal,
  OverviewRulerLane,
  Position,
  Range,
  TrackedRangeStickiness,
  type EditorDisposable,
  type IEvent,
} from "./types.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
  EditorDOMHost,
} from "./view-renderer.js";
import type { HiddenLineRange } from "./viewport.js";
import type { IViewZone } from "./widgets.js";

/** Default intrinsic diff editor width in logical pixels when none is specified. */
const DEFAULT_DIFF_EDITOR_WIDTH = 800;

/** Default intrinsic diff editor height in logical pixels when none is specified. */
const DEFAULT_DIFF_EDITOR_HEIGHT = 400;

/** Minimum allowed split view ratio (`original` width fraction). */
const MIN_SPLIT_RATIO = 0.15;

/** Maximum allowed split view ratio (`original` width fraction). */
const MAX_SPLIT_RATIO = 0.85;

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

/** Monotonic deterministic counter for diff editor IDs. */
let nextDiffEditorSequence = 1;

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

function resolveDiffOptions(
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

function mergeRawDiffOptions(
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

function extractBaseEditorOptions(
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

function px(value: number): string {
  return `${value}px`;
}

function getHunkModifiedTargetLine(
  change: ILineChange,
  modifiedLineCount: number,
): number {
  return Math.min(
    Math.max(1, modifiedLineCount),
    Math.max(1, change.modifiedStartLineNumber),
  );
}

function hideUnchangedOptionsChanged(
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

/**
 * Full-featured Monaco-compatible diff editor widget extending
 * {@link UIWidget} and implementing {@link IStandaloneDiffEditor}.
 *
 * Hosts two child {@link CodeEditor} widgets in either side-by-side split mode
 * or inline mode, projecting diff decorations, alignment / inline view zones,
 * collapsible unchanged regions, and synchronized scrolling deterministically
 * in both headless scene-graph mode and duck-typed DOM-hosted mode.
 */
export class DiffEditor extends UIWidget implements IStandaloneDiffEditor {
  readonly #id: string;
  readonly #originalEditor: CodeEditor;
  readonly #modifiedEditor: CodeEditor;

  readonly #doc: EditorDOMDocumentLike | null;
  readonly #domRoot: EditorDOMElementLike | null;
  readonly #originalContainer: EditorDOMElementLike | null;
  readonly #modifiedContainer: EditorDOMElementLike | null;

  #rawDiffOptions: IDiffEditorOptions;
  #diffOptions: ResolvedDiffEditorOptions;
  readonly #defaultWidth: number;
  readonly #defaultHeight: number;

  #model: IDiffEditorModel | null = null;
  #lineChanges: readonly ILineChange[] | null = null;
  #unchangedRegions: readonly UnchangedRegion[] = [];

  #originalDecorations: IEditorDecorationsCollection | null = null;
  #modifiedDecorations: IEditorDecorationsCollection | null = null;
  #originalViewZoneIds: string[] = [];
  #modifiedViewZoneIds: string[] = [];

  readonly #editorDisposables: EditorDisposable[] = [];
  readonly #modelDisposables: EditorDisposable[] = [];

  #syncingScroll = false;
  #diffDisposed = false;

  readonly #onDidUpdateDiff = new EventSignal<IDiffUpdateEvent>();
  readonly #onDidDispose = new EventSignal<void>();

  /** Event fired after each diff computation completes. */
  readonly onDidUpdateDiff: IEvent<IDiffUpdateEvent> =
    this.#onDidUpdateDiff.event;

  /** Event fired immediately before this diff editor finishes disposing. */
  readonly onDidDispose: IEvent<void> = this.#onDidDispose.event;

  /**
   * Constructs a new {@link DiffEditor} optionally mounted into `container`,
   * configured with `options`, and backed by optional injectable `services`.
   */
  constructor(
    container: EditorDOMHost | null,
    options: IStandaloneDiffEditorConstructionOptions = {},
    services: CodeEditorServices = {},
  ) {
    const seq = nextDiffEditorSequence++;
    const diffId = `diff-editor-${seq}`;
    const resolvedDiff = resolveDiffOptions(options);
    const baseOptions = extractBaseEditorOptions(options);

    const initialWidth =
      container?.clientWidth && container.clientWidth > 0
        ? container.clientWidth
        : DEFAULT_DIFF_EDITOR_WIDTH;
    const initialHeight =
      container?.clientHeight && container.clientHeight > 0
        ? container.clientHeight
        : DEFAULT_DIFF_EDITOR_HEIGHT;

    super({
      id: diffId,
      focusable: false,
      interactive: true,
      accessibility: {
        role: "region",
        label: baseOptions.ariaLabel ?? "Diff Editor",
      },
    });

    this.#id = diffId;
    this.#rawDiffOptions = { ...options };
    this.#diffOptions = resolvedDiff;
    this.#defaultWidth = initialWidth;
    this.#defaultHeight = initialHeight;

    let doc: EditorDOMDocumentLike | null = null;
    let domRoot: EditorDOMElementLike | null = null;
    let originalContainer: EditorDOMHost | null = null;
    let modifiedContainer: EditorDOMHost | null = null;

    if (container !== null && container.ownerDocument) {
      doc = container.ownerDocument;
      domRoot = doc.createElement("div");
      domRoot.setAttribute("data-four-diff-editor", "root");
      domRoot.className = "four-diff-editor-root";
      domRoot.style.position = "relative";
      domRoot.style.display = "flex";

      const origEl = doc.createElement("div") as EditorDOMHost;
      origEl.setAttribute("data-four-diff-editor", "original");
      origEl.className = "four-diff-editor-original";
      origEl.style.position = "absolute";
      origEl.style.top = "0px";

      const modEl = doc.createElement("div") as EditorDOMHost;
      modEl.setAttribute("data-four-diff-editor", "modified");
      modEl.className = "four-diff-editor-modified";
      modEl.style.position = "absolute";
      modEl.style.top = "0px";

      domRoot.appendChild(origEl);
      domRoot.appendChild(modEl);
      container.appendChild(domRoot);

      originalContainer = origEl;
      modifiedContainer = modEl;
    }

    this.#doc = doc;
    this.#domRoot = domRoot;
    this.#originalContainer = originalContainer;
    this.#modifiedContainer = modifiedContainer;

    const themeOpt =
      options.theme !== undefined ? { theme: options.theme } : {};

    this.#originalEditor = new CodeEditor(
      originalContainer,
      {
        ...baseOptions,
        ...themeOpt,
        model: null,
        readOnly: !resolvedDiff.originalEditable,
      },
      services,
    );

    this.#modifiedEditor = new CodeEditor(
      modifiedContainer,
      {
        ...baseOptions,
        ...themeOpt,
        model: null,
        readOnly: baseOptions.readOnly ?? false,
      },
      services,
    );

    this.add(this.#originalEditor, this.#modifiedEditor);
    if (!resolvedDiff.renderSideBySide) {
      this.#originalEditor.visible = false;
      this.#originalEditor.enabled = false;
      if (this.#originalContainer !== null) {
        this.#originalContainer.style.display = "none";
      }
    }

    this.#wireScrollSync();
  }

  // --- UIWidget Layout Overrides ---------------------------------------------

  /**
   * Reports the diff editor's intrinsic dimensions when explicit
   * `width`/`height` are not set on the widget.
   */
  override measureIntrinsic(out: Vector2): void {
    out.set(this.#defaultWidth, this.#defaultHeight);
  }

  /**
   * Positions and sizes the child original and modified {@link CodeEditor}
   * panes according to `renderSideBySide` and `splitViewDefaultRatio`, and
   * updates any mounted split DOM containers.
   */
  override arrange(): void {
    const totalWidth = this.contentWidth;
    const totalHeight = this.contentHeight;
    const padLeft = this.padding.left;
    const padTop = this.padding.top;

    if (this.#domRoot !== null) {
      this.#domRoot.style.width = px(totalWidth);
      this.#domRoot.style.height = px(totalHeight);
    }

    if (this.#diffOptions.renderSideBySide) {
      this.#originalEditor.visible = true;
      this.#originalEditor.enabled = true;

      const origWidth = Math.floor(
        totalWidth * this.#diffOptions.splitViewDefaultRatio,
      );
      const modWidth = Math.max(0, totalWidth - origWidth);

      this.#originalEditor.setMeasuredSize(origWidth, totalHeight);
      this.#originalEditor.applyLayout(padLeft, padTop);

      this.#modifiedEditor.setMeasuredSize(modWidth, totalHeight);
      this.#modifiedEditor.applyLayout(padLeft + origWidth, padTop);

      if (
        this.#originalContainer !== null &&
        this.#modifiedContainer !== null
      ) {
        this.#originalContainer.style.display = "";
        this.#originalContainer.style.left = "0px";
        this.#originalContainer.style.width = px(origWidth);
        this.#originalContainer.style.height = px(totalHeight);

        this.#modifiedContainer.style.left = px(origWidth);
        this.#modifiedContainer.style.width = px(modWidth);
        this.#modifiedContainer.style.height = px(totalHeight);
      }
    } else {
      this.#originalEditor.visible = false;
      this.#originalEditor.enabled = false;

      this.#modifiedEditor.setMeasuredSize(totalWidth, totalHeight);
      this.#modifiedEditor.applyLayout(padLeft, padTop);

      if (
        this.#originalContainer !== null &&
        this.#modifiedContainer !== null
      ) {
        this.#originalContainer.style.display = "none";
        this.#originalContainer.style.width = "0px";
        this.#originalContainer.style.height = px(totalHeight);

        this.#modifiedContainer.style.left = "0px";
        this.#modifiedContainer.style.width = px(totalWidth);
        this.#modifiedContainer.style.height = px(totalHeight);
      }
    }
  }

  /**
   * Runs layout for this diff editor widget and both child panes, optionally
   * resizing to explicit `dimension` bounds first.
   */
  override layout(dimension?: EditorDimension): void {
    if (this.#diffDisposed) return;
    if (dimension !== undefined) {
      this.width = Math.max(0, dimension.width);
      this.height = Math.max(0, dimension.height);
    }
    super.layout();
  }

  // --- Identity & Child Editors ----------------------------------------------

  /** Returns the deterministic unique diff editor identifier (e.g. `"diff-editor-1"`). */
  getId(): string {
    return this.#id;
  }

  /** Returns the original (left / baseline) child {@link CodeEditor}. */
  getOriginalEditor(): CodeEditor {
    return this.#originalEditor;
  }

  /** Returns the modified (right / target) child {@link CodeEditor}. */
  getModifiedEditor(): CodeEditor {
    return this.#modifiedEditor;
  }

  // --- Model & Diff Accessors ------------------------------------------------

  /** Returns the currently attached {@link IDiffEditorModel}, or `null` when detached. */
  getModel(): IDiffEditorModel | null {
    return this.#model;
  }

  /**
   * Attaches a pair of models (`original` and `modified`) to compare, or
   * detaches when `null`. Recomputes the diff immediately upon attachment.
   */
  setModel(model: IDiffEditorModel | null): void {
    if (this.#diffDisposed) return;
    if (
      this.#model === model ||
      (this.#model !== null &&
        model !== null &&
        this.#model.original === model.original &&
        this.#model.modified === model.modified)
    ) {
      return;
    }

    this.#detachModel();
    this.#model = model;

    if (model === null) {
      this.#originalEditor.setModel(null);
      this.#modifiedEditor.setModel(null);
      this.#lineChanges = null;
      this.#unchangedRegions = [];
      this.notifyContentChange();
      return;
    }

    this.#originalEditor.setModel(model.original);
    this.#modifiedEditor.setModel(model.modified);

    this.#originalDecorations =
      this.#originalEditor.createDecorationsCollection();
    this.#modifiedDecorations =
      this.#modifiedEditor.createDecorationsCollection();

    this.#modelDisposables.push(
      model.original.onDidChangeContent(() => {
        this.recomputeDiff();
      }),
      model.modified.onDidChangeContent(() => {
        this.recomputeDiff();
      }),
      model.original.onWillDispose(() => {
        if (!this.#diffDisposed && this.#model === model) {
          this.setModel(null);
        }
      }),
      model.modified.onWillDispose(() => {
        if (!this.#diffDisposed && this.#model === model) {
          this.setModel(null);
        }
      }),
    );

    this.recomputeDiff();
  }

  /** Returns the latest computed line diff hunks, or `null` when detached. */
  getLineChanges(): readonly ILineChange[] | null {
    return this.#lineChanges;
  }

  /** Returns the latest computed collapsible unchanged regions. */
  getUnchangedRegions(): readonly UnchangedRegion[] {
    return this.#unchangedRegions;
  }

  // --- Diff Computation & Projection -----------------------------------------

  /**
   * Recomputes the Myers line and intra-line character diff between attached
   * models, projects decorations and alignment / inline view zones, updates
   * hidden unchanged regions, and emits {@link onDidUpdateDiff}.
   */
  recomputeDiff(): IDiffUpdateEvent | null {
    if (this.#diffDisposed || this.#model === null) {
      return null;
    }

    const originalLines = this.#model.original.getLinesContent();
    const modifiedLines = this.#model.modified.getLinesContent();

    const diffResult = computeLineDiff(originalLines, modifiedLines, {
      ignoreTrimWhitespace: this.#diffOptions.ignoreTrimWhitespace,
      computeCharChanges: true,
      maxEditDistance: this.#diffOptions.maxComputationEditDistance,
    });

    const hideOpts = this.#diffOptions.hideUnchangedRegions;
    const unchangedRegions: readonly UnchangedRegion[] = hideOpts.enabled
      ? computeUnchangedRegions(
          originalLines.length,
          modifiedLines.length,
          diffResult.changes,
          hideOpts.contextLineCount,
          hideOpts.minimumLineCount,
        )
      : [];

    this.#lineChanges = diffResult.changes;
    this.#unchangedRegions = unchangedRegions;

    this.#projectDecorations(diffResult.changes);
    this.#projectViewZones(diffResult.changes, originalLines);
    this.#projectHiddenAreas(unchangedRegions);

    const event: IDiffUpdateEvent = {
      lineChanges: diffResult.changes,
      unchangedRegions,
      identical: diffResult.identical,
      quitEarly: diffResult.quitEarly,
    };

    this.#onDidUpdateDiff.fire(event);
    this.notifyContentChange();
    return event;
  }

  // --- Hunk Navigation & Reversion -------------------------------------------

  /**
   * Jumps the modified editor cursor to and reveals the next or previous diff
   * hunk with wrap-around. Returns the targeted {@link ILineChange}, or `null`
   * when no hunks exist or no model is attached.
   */
  goToDiff(target: "next" | "previous"): ILineChange | null {
    if (
      this.#diffDisposed ||
      this.#model === null ||
      this.#lineChanges === null ||
      this.#lineChanges.length === 0
    ) {
      return null;
    }

    const changes = this.#lineChanges;
    const modLineCount = this.#model.modified.getLineCount();
    const currentLine = this.#modifiedEditor.getPosition()?.lineNumber ?? 1;

    let chosen: ILineChange;
    if (target === "next") {
      let found: ILineChange | null = null;
      for (let i = 0; i < changes.length; i++) {
        const line = getHunkModifiedTargetLine(changes[i], modLineCount);
        if (line > currentLine) {
          found = changes[i];
          break;
        }
      }
      chosen = found ?? changes[0];
    } else {
      let found: ILineChange | null = null;
      for (let i = changes.length - 1; i >= 0; i--) {
        const line = getHunkModifiedTargetLine(changes[i], modLineCount);
        if (line < currentLine) {
          found = changes[i];
          break;
        }
      }
      chosen = found ?? changes[changes.length - 1];
    }

    const targetLine = getHunkModifiedTargetLine(chosen, modLineCount);
    this.#modifiedEditor.setPosition(new Position(targetLine, 1), "goToDiff");
    this.#modifiedEditor.revealLineInCenter(targetLine);
    return chosen;
  }

  /**
   * Replaces the modified model's lines for the hunk at `hunkIndex` with the
   * corresponding original model lines via an undoable `pushEditOperations`
   * call. Returns `false` if disposed, detached, read-only, or out of range.
   */
  revertHunk(hunkIndex: number): boolean {
    if (
      this.#diffDisposed ||
      this.#model === null ||
      this.#lineChanges === null ||
      this.#modifiedEditor.getOption("readOnly")
    ) {
      return false;
    }
    if (
      !Number.isInteger(hunkIndex) ||
      hunkIndex < 0 ||
      hunkIndex >= this.#lineChanges.length
    ) {
      return false;
    }

    const change = this.#lineChanges[hunkIndex];
    const origModel = this.#model.original;
    const modModel = this.#model.modified;
    const eol = modModel.getEOL();

    let range: Range;
    let replacement: string;

    if (change.originalEndLineNumber > 0 && change.modifiedEndLineNumber > 0) {
      // Modification: replace modified hunk lines with original hunk lines.
      const origLines: string[] = [];
      for (
        let ln = change.originalStartLineNumber;
        ln <= change.originalEndLineNumber;
        ln++
      ) {
        origLines.push(origModel.getLineContent(ln));
      }
      range = new Range(
        change.modifiedStartLineNumber,
        1,
        change.modifiedEndLineNumber,
        modModel.getLineMaxColumn(change.modifiedEndLineNumber),
      );
      replacement = origLines.join(eol);
    } else if (
      change.originalEndLineNumber === 0 &&
      change.modifiedEndLineNumber > 0
    ) {
      // Pure insertion: delete the inserted modified lines.
      const modLineCount = modModel.getLineCount();
      const start = change.modifiedStartLineNumber;
      const end = change.modifiedEndLineNumber;
      if (end < modLineCount) {
        range = new Range(start, 1, end + 1, 1);
      } else {
        const prevLine = start - 1;
        range = new Range(
          prevLine,
          modModel.getLineMaxColumn(prevLine),
          end,
          modModel.getLineMaxColumn(end),
        );
      }
      replacement = "";
    } else {
      // Pure deletion: re-insert original deleted lines at the modified anchor.
      const origLines: string[] = [];
      for (
        let ln = change.originalStartLineNumber;
        ln <= change.originalEndLineNumber;
        ln++
      ) {
        origLines.push(origModel.getLineContent(ln));
      }
      const inserted = origLines.join(eol);
      if (change.modifiedStartLineNumber === 0) {
        range = new Range(1, 1, 1, 1);
        replacement = `${inserted}${eol}`;
      } else {
        const anchor = Math.min(
          modModel.getLineCount(),
          change.modifiedStartLineNumber,
        );
        const col = modModel.getLineMaxColumn(anchor);
        range = new Range(anchor, col, anchor, col);
        replacement = `${eol}${inserted}`;
      }
    }

    const beforeSelections = this.#modifiedEditor.getSelections();
    modModel.pushEditOperations(
      beforeSelections,
      [{ range, text: replacement }],
      null,
      "diff.revertHunk",
    );
    return true;
  }

  // --- Configuration API -----------------------------------------------------

  /**
   * Merges `newOptions`, forwards base editor options to both child editors
   * (keeping `originalEditor.readOnly` bound to `!originalEditable`), updates
   * split/inline layout, and recomputes the diff when comparison or display
   * options change.
   */
  updateOptions(newOptions: IDiffEditorOptions): void {
    if (this.#diffDisposed) return;

    const prevDiff = this.#diffOptions;
    this.#rawDiffOptions = mergeRawDiffOptions(
      this.#rawDiffOptions,
      newOptions,
    );
    const nextDiff = resolveDiffOptions(this.#rawDiffOptions);
    this.#diffOptions = nextDiff;

    const basePatch = extractBaseEditorOptions(newOptions);
    const hasBaseKeys = Object.keys(basePatch).length > 0;
    const origEditableChanged =
      prevDiff.originalEditable !== nextDiff.originalEditable;

    if (hasBaseKeys || origEditableChanged) {
      this.#originalEditor.updateOptions({
        ...basePatch,
        readOnly: !nextDiff.originalEditable,
      });
    }
    if (hasBaseKeys) {
      this.#modifiedEditor.updateOptions(basePatch);
    }

    const layoutChanged =
      prevDiff.renderSideBySide !== nextDiff.renderSideBySide ||
      prevDiff.splitViewDefaultRatio !== nextDiff.splitViewDefaultRatio;

    if (layoutChanged) {
      this.#originalEditor.visible = nextDiff.renderSideBySide;
      this.#originalEditor.enabled = nextDiff.renderSideBySide;
      this.markUiDirty(true);
      if (this.measuredWidth > 0 || this.measuredHeight > 0) {
        this.arrange();
      } else if (this.#originalContainer !== null) {
        this.#originalContainer.style.display = nextDiff.renderSideBySide
          ? ""
          : "none";
      }
    }

    const diffNeedsRecompute =
      prevDiff.ignoreTrimWhitespace !== nextDiff.ignoreTrimWhitespace ||
      prevDiff.renderSideBySide !== nextDiff.renderSideBySide ||
      prevDiff.renderIndicators !== nextDiff.renderIndicators ||
      prevDiff.maxComputationEditDistance !==
        nextDiff.maxComputationEditDistance ||
      hideUnchangedOptionsChanged(
        prevDiff.hideUnchangedRegions,
        nextDiff.hideUnchangedRegions,
      );

    if (diffNeedsRecompute && this.#model !== null) {
      this.recomputeDiff();
    }
  }

  /** Returns the current resolved diff-specific options snapshot. */
  getDiffOptions(): ResolvedDiffEditorOptions {
    return this.#diffOptions;
  }

  // --- Focus & View State ----------------------------------------------------

  /** Moves focus to the modified child editor. */
  override focus(): void {
    if (this.#diffDisposed) return;
    this.#modifiedEditor.focus();
  }

  /** Captures view state for both original and modified child editors. */
  saveViewState(): IDiffEditorViewState {
    if (this.#diffDisposed) {
      return { original: null, modified: null };
    }
    return {
      original: this.#originalEditor.saveViewState(),
      modified: this.#modifiedEditor.saveViewState(),
    };
  }

  /** Restores previously captured view state onto both child editors. */
  restoreViewState(state: IDiffEditorViewState | null): void {
    if (this.#diffDisposed || state === null) return;
    this.#syncingScroll = true;
    try {
      this.#originalEditor.restoreViewState(state.original);
      this.#modifiedEditor.restoreViewState(state.modified);
    } finally {
      this.#syncingScroll = false;
    }
  }

  // --- Disposal --------------------------------------------------------------

  /** Returns `true` if {@link dispose} has run on this diff editor. */
  isDisposed(): boolean {
    return this.#diffDisposed;
  }

  /**
   * Detaches caller-owned models (without disposing them), clears diff
   * decorations and view zones, disposes both child editors and listeners,
   * removes any mounted DOM wrapper, and emits {@link onDidDispose}.
   * Idempotent.
   */
  override dispose(): void {
    if (this.#diffDisposed) {
      return;
    }

    this.#onDidDispose.fire();
    this.#diffDisposed = true;

    this.#detachModel();
    this.#model = null;
    this.#lineChanges = null;
    this.#unchangedRegions = [];

    this.#originalEditor.setModel(null);
    this.#modifiedEditor.setModel(null);

    for (let i = 0; i < this.#editorDisposables.length; i++) {
      this.#editorDisposables[i].dispose();
    }
    this.#editorDisposables.length = 0;

    this.#originalEditor.dispose();
    this.#modifiedEditor.dispose();

    this.#domRoot?.remove();

    this.#onDidUpdateDiff.dispose();
    this.#onDidDispose.dispose();

    super.dispose();
  }

  // --- Internal Helpers ------------------------------------------------------

  #wireScrollSync(): void {
    this.#editorDisposables.push(
      this.#originalEditor.onDidScrollChange((event) => {
        if (
          this.#diffDisposed ||
          this.#syncingScroll ||
          !this.#diffOptions.syncScroll ||
          !this.#diffOptions.renderSideBySide ||
          (!event.scrollTopChanged && !event.scrollLeftChanged)
        ) {
          return;
        }
        this.#syncingScroll = true;
        try {
          this.#modifiedEditor.setScrollPosition({
            ...(event.scrollTopChanged ? { scrollTop: event.scrollTop } : {}),
            ...(event.scrollLeftChanged
              ? { scrollLeft: event.scrollLeft }
              : {}),
          });
        } finally {
          this.#syncingScroll = false;
        }
      }),
      this.#modifiedEditor.onDidScrollChange((event) => {
        if (
          this.#diffDisposed ||
          this.#syncingScroll ||
          !this.#diffOptions.syncScroll ||
          !this.#diffOptions.renderSideBySide ||
          (!event.scrollTopChanged && !event.scrollLeftChanged)
        ) {
          return;
        }
        this.#syncingScroll = true;
        try {
          this.#originalEditor.setScrollPosition({
            ...(event.scrollTopChanged ? { scrollTop: event.scrollTop } : {}),
            ...(event.scrollLeftChanged
              ? { scrollLeft: event.scrollLeft }
              : {}),
          });
        } finally {
          this.#syncingScroll = false;
        }
      }),
    );
  }

  #detachModel(): void {
    for (let i = 0; i < this.#modelDisposables.length; i++) {
      this.#modelDisposables[i].dispose();
    }
    this.#modelDisposables.length = 0;

    this.#originalDecorations?.clear();
    this.#modifiedDecorations?.clear();
    this.#originalDecorations = null;
    this.#modifiedDecorations = null;

    this.#clearViewZones();

    this.#originalEditor.viewport?.setHiddenAreas([]);
    this.#modifiedEditor.viewport?.setHiddenAreas([]);
  }

  #clearViewZones(): void {
    if (this.#originalViewZoneIds.length > 0) {
      const ids = this.#originalViewZoneIds;
      this.#originalViewZoneIds = [];
      this.#originalEditor.changeViewZones((accessor) => {
        for (let i = 0; i < ids.length; i++) {
          accessor.removeZone(ids[i]);
        }
      });
    }
    if (this.#modifiedViewZoneIds.length > 0) {
      const ids = this.#modifiedViewZoneIds;
      this.#modifiedViewZoneIds = [];
      this.#modifiedEditor.changeViewZones((accessor) => {
        for (let i = 0; i < ids.length; i++) {
          accessor.removeZone(ids[i]);
        }
      });
    }
  }

  #projectDecorations(changes: readonly ILineChange[]): void {
    const origDeltas: IModelDeltaDecoration[] = [];
    const modDeltas: IModelDeltaDecoration[] = [];
    const renderIndicators = this.#diffOptions.renderIndicators;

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
                  linesDecorationsClassName:
                    "four-editor-diff-removed-indicator",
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

    this.#originalDecorations?.set(origDeltas);
    this.#modifiedDecorations?.set(modDeltas);
  }

  #projectViewZones(
    changes: readonly ILineChange[],
    originalLines: readonly string[],
  ): void {
    const oldOrigIds = this.#originalViewZoneIds;
    const oldModIds = this.#modifiedViewZoneIds;
    const nextOrigZones: IViewZone[] = [];
    const nextModZones: IViewZone[] = [];

    if (this.#diffOptions.renderSideBySide) {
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
            domNode: this.#createSpacerZoneNode("original", delta),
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
            domNode: this.#createSpacerZoneNode("modified", delta),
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
          domNode: this.#createInlineDeletedZoneNode(
            deletedLines,
            change.originalStartLineNumber,
          ),
        });
      }
    }

    const newOrigIds: string[] = [];
    if (oldOrigIds.length > 0 || nextOrigZones.length > 0) {
      this.#originalEditor.changeViewZones((accessor) => {
        for (let i = 0; i < oldOrigIds.length; i++) {
          accessor.removeZone(oldOrigIds[i]);
        }
        for (let i = 0; i < nextOrigZones.length; i++) {
          newOrigIds.push(accessor.addZone(nextOrigZones[i]));
        }
      });
    }
    this.#originalViewZoneIds = newOrigIds;

    const newModIds: string[] = [];
    if (oldModIds.length > 0 || nextModZones.length > 0) {
      this.#modifiedEditor.changeViewZones((accessor) => {
        for (let i = 0; i < oldModIds.length; i++) {
          accessor.removeZone(oldModIds[i]);
        }
        for (let i = 0; i < nextModZones.length; i++) {
          newModIds.push(accessor.addZone(nextModZones[i]));
        }
      });
    }
    this.#modifiedViewZoneIds = newModIds;
  }

  #projectHiddenAreas(unchangedRegions: readonly UnchangedRegion[]): void {
    const origViewport = this.#originalEditor.viewport;
    const modViewport = this.#modifiedEditor.viewport;
    if (unchangedRegions.length === 0) {
      origViewport?.setHiddenAreas([]);
      modViewport?.setHiddenAreas([]);
      return;
    }

    const origHidden: HiddenLineRange[] = new Array<HiddenLineRange>(
      unchangedRegions.length,
    );
    const modHidden: HiddenLineRange[] = new Array<HiddenLineRange>(
      unchangedRegions.length,
    );
    for (let i = 0; i < unchangedRegions.length; i++) {
      const region = unchangedRegions[i];
      origHidden[i] = {
        startLineNumber: region.originalStartLineNumber,
        endLineNumber: region.originalEndLineNumber,
      };
      modHidden[i] = {
        startLineNumber: region.modifiedStartLineNumber,
        endLineNumber: region.modifiedEndLineNumber,
      };
    }

    origViewport?.setHiddenAreas(origHidden);
    modViewport?.setHiddenAreas(modHidden);
  }

  #createSpacerZoneNode(
    side: "original" | "modified",
    lineCount: number,
  ): EditorDOMElementLike | DiffSpacerZoneData {
    if (this.#doc !== null) {
      const el = this.#doc.createElement("div");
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

  #createInlineDeletedZoneNode(
    lines: readonly string[],
    startLineNumber: number,
  ): EditorDOMElementLike | DiffInlineDeletedZoneData {
    const text = lines.join("\n");
    if (this.#doc !== null) {
      const el = this.#doc.createElement("div");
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
}

/**
 * Factory function creating a standalone {@link DiffEditor} mounted into
 * `container` (or headless when `container` is `null`), configured with
 * `options` and optional injectable `services`.
 */
export function createDiffEditor(
  container: EditorDOMHost | null,
  options?: IStandaloneDiffEditorConstructionOptions,
  services?: CodeEditorServices,
): DiffEditor {
  return new DiffEditor(container, options, services);
}
