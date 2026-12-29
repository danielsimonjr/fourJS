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
 */

import type { Vector2 } from "@fourjs/math";

import { UIWidget } from "../widget.js";

import { CodeEditor } from "./code-editor.js";
import type {
  CodeEditorServices,
  EditorDimension,
} from "./code-editor-types.js";
import {
  DEFAULT_DIFF_EDITOR_HEIGHT,
  DEFAULT_DIFF_EDITOR_WIDTH,
  buildDiffDecorations,
  buildDiffViewZones,
  extractBaseEditorOptions,
  getHunkModifiedTargetLine,
  hideUnchangedOptionsChanged,
  mergeRawDiffOptions,
  resolveDiffOptions,
  type IDiffEditorModel,
  type IDiffEditorOptions,
  type IDiffEditorViewState,
  type IDiffUpdateEvent,
  type IStandaloneDiffEditor,
  type IStandaloneDiffEditorConstructionOptions,
  type ResolvedDiffEditorOptions,
} from "./diff-editor-helpers.js";
import type { IEditorDecorationsCollection } from "./model/decorations.js";
import {
  computeLineDiff,
  computeUnchangedRegions,
  type ILineChange,
  type UnchangedRegion,
} from "./model/diff-algorithm.js";
import { Position, Range } from "./model/primitives.js";
import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
} from "./model/uri-events.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
  EditorDOMHost,
} from "./view/dom-renderer.js";
import type { HiddenLineRange } from "./view/word-wrap.js";

/** Monotonic deterministic counter for diff editor IDs. */
let nextDiffEditorSequence = 1;

function px(value: number): string {
  return `${value}px`;
}

/**
 * Full-featured Monaco-compatible diff editor widget extending
 * {@link UIWidget} and implementing {@link IStandaloneDiffEditor}.
 */
export class DiffEditor extends UIWidget implements IStandaloneDiffEditor {
  readonly #id: string;
  readonly #originalEditor: CodeEditor;
  readonly #modifiedEditor: CodeEditor;

  readonly #doc: EditorDOMDocumentLike | null;
  readonly #domRoot: EditorDOMElementLike | null;
  readonly #originalContainer: EditorDOMElementLike | null;
  readonly #modifiedContainer: EditorDOMElementLike | null;
  readonly #sashEl: EditorDOMElementLike | null;
  readonly #sashUnsubs: (() => void)[] = [];
  #sashDragging = false;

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
    let sashEl: EditorDOMElementLike | null = null;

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

      const sash = doc.createElement("div");
      sash.setAttribute("data-four-diff-editor", "sash");
      sash.setAttribute("role", "separator");
      sash.setAttribute("aria-orientation", "vertical");
      sash.setAttribute("aria-label", "Resize diff panes");
      sash.className = "four-diff-editor-sash";

      const modEl = doc.createElement("div") as EditorDOMHost;
      modEl.setAttribute("data-four-diff-editor", "modified");
      modEl.className = "four-diff-editor-modified";
      modEl.style.position = "absolute";
      modEl.style.top = "0px";

      domRoot.appendChild(origEl);
      domRoot.appendChild(sash);
      domRoot.appendChild(modEl);
      container.appendChild(domRoot);

      originalContainer = origEl;
      modifiedContainer = modEl;
      sashEl = sash;
    }

    this.#doc = doc;
    this.#domRoot = domRoot;
    this.#originalContainer = originalContainer;
    this.#modifiedContainer = modifiedContainer;
    this.#sashEl = sashEl;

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
    this.#wireSashResizing();
  }

  // --- UIWidget Layout Overrides ---------------------------------------------

  /** Reports intrinsic dimensions when explicit bounds are unset. */
  override measureIntrinsic(out: Vector2): void {
    out.set(this.#defaultWidth, this.#defaultHeight);
  }

  /** Positions and sizes the original and modified panes. */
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

        if (this.#sashEl !== null) {
          this.#sashEl.style.display = this.#diffOptions.enableSplitViewResizing
            ? ""
            : "none";
          this.#sashEl.style.left = px(Math.max(0, origWidth - 2));
          this.#sashEl.style.height = px(totalHeight);
        }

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
        if (this.#sashEl !== null) {
          this.#sashEl.style.display = "none";
        }

        this.#modifiedContainer.style.left = "0px";
        this.#modifiedContainer.style.width = px(totalWidth);
        this.#modifiedContainer.style.height = px(totalHeight);
      }
    }
    if (this.#domRoot !== null) {
      if (this.#diffOptions.renderSideBySide) {
        this.#originalEditor.renderSnapshot();
      }
      this.#modifiedEditor.renderSnapshot();
    }
  }

  /** Runs layout for this diff editor widget and both child panes. */
  override layout(dimension?: EditorDimension): void {
    if (this.#diffDisposed) return;
    if (dimension !== undefined) {
      this.width = Math.max(0, dimension.width);
      this.height = Math.max(0, dimension.height);
    }
    super.layout();
  }

  // --- Identity & Child Editors ----------------------------------------------

  /** Returns the deterministic unique diff editor identifier. */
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

  /** Attaches a pair of models (`original` and `modified`) to compare, or detaches when `null`. */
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

  /** Recomputes line/char diff, projects decorations/view zones/hidden areas, and emits event. */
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

    const { origDeltas, modDeltas } = buildDiffDecorations(
      diffResult.changes,
      this.#diffOptions.renderIndicators,
    );
    this.#originalDecorations?.set(origDeltas);
    this.#modifiedDecorations?.set(modDeltas);
    this.#projectViewZones(diffResult.changes, originalLines);
    this.#projectHiddenAreas(unchangedRegions);

    const event: IDiffUpdateEvent = {
      lineChanges: diffResult.changes,
      unchangedRegions,
      identical: diffResult.identical,
      quitEarly: diffResult.quitEarly,
    };

    this.#onDidUpdateDiff.fire(event);
    if (this.#domRoot !== null) {
      if (this.#diffOptions.renderSideBySide) {
        this.#originalEditor.renderSnapshot();
      }
      this.#modifiedEditor.renderSnapshot();
    }
    this.notifyContentChange();
    return event;
  }

  // --- Hunk Navigation & Reversion -------------------------------------------

  /** Jumps the modified editor cursor to the next or previous diff hunk with wrap-around. */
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

  /** Reverts the hunk at `hunkIndex` in the modified model back to the original lines. */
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

  /** Merges diff-specific and base editor options, refreshing layout and diff as needed. */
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

  /** Detaches models, clears diff overlays, disposes child editors, and cleans up DOM. */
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

    for (let i = 0; i < this.#sashUnsubs.length; i++) {
      this.#sashUnsubs[i]();
    }
    this.#sashUnsubs.length = 0;
    this.#sashDragging = false;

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

  #wireSashResizing(): void {
    if (this.#sashEl === null || this.#domRoot === null) return;
    const sash = this.#sashEl;
    const root = this.#domRoot;
    const onDown = (raw: unknown): void => {
      if (
        this.#diffDisposed ||
        !this.#diffOptions.enableSplitViewResizing ||
        !this.#diffOptions.renderSideBySide
      ) {
        return;
      }
      (raw as { preventDefault?: () => void }).preventDefault?.();
      this.#sashDragging = true;
    };
    const onMove = (raw: unknown): void => {
      if (!this.#sashDragging || this.#diffDisposed) return;
      const ev = raw as { clientX?: number };
      const rect = root.getBoundingClientRect?.();
      const totalWidth =
        rect && rect.width > 0 ? rect.width : this.contentWidth;
      if (totalWidth <= 0) return;
      const relX = (ev.clientX ?? 0) - (rect ? rect.left : 0);
      const ratio = relX / totalWidth;
      this.updateOptions({ splitViewDefaultRatio: ratio });
    };
    const onUp = (): void => {
      this.#sashDragging = false;
    };
    sash.addEventListener?.("mousedown", onDown);
    root.addEventListener?.("mousemove", onMove);
    root.addEventListener?.("mouseup", onUp);
    this.#sashUnsubs.push(
      () => sash.removeEventListener?.("mousedown", onDown),
      () => root.removeEventListener?.("mousemove", onMove),
      () => root.removeEventListener?.("mouseup", onUp),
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

  #projectViewZones(
    changes: readonly ILineChange[],
    originalLines: readonly string[],
  ): void {
    const oldOrigIds = this.#originalViewZoneIds;
    const oldModIds = this.#modifiedViewZoneIds;
    const { nextOrigZones, nextModZones } = buildDiffViewZones(
      changes,
      originalLines,
      this.#diffOptions.renderSideBySide,
      this.#doc,
    );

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
