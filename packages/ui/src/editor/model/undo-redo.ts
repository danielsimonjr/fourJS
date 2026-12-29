/**
 * Undo/redo history stack with deterministic edit grouping (typing coalescing)
 * and alternative version tracking for the `@fourjs/ui` code editor subsystem.
 *
 * Design of grouped undo boundaries (`pushStackElement`) and logical content
 * version equivalence (`getAlternativeVersionId`) is inspired by the
 * MIT-licensed VS Code / Monaco Editor text model edit stack.
 */

import { Range, type Selection } from "./primitives.js";
import type { IValidEditOperation } from "./uri-events.js";

/**
 * End-of-line sequence string tracked by undo/redo records.
 */
export type UndoRedoEolSequence = "\n" | "\r\n";

/**
 * Records an end-of-line sequence conversion within an undoable edit.
 */
export interface UndoRedoEolChange {
  /** EOL sequence before the change. */
  readonly before: UndoRedoEolSequence;
  /** EOL sequence after the change. */
  readonly after: UndoRedoEolSequence;
}

/**
 * Represents a single atomic edit step recorded in the undo/redo stack.
 */
export interface UndoRedoEditRecord {
  /** Validated edit operations applied in the forward direction. */
  readonly forwardEdits: readonly IValidEditOperation[];
  /** Validated inverse edit operations that revert {@link forwardEdits}. */
  readonly inverseEdits: readonly IValidEditOperation[];
  /** Cursor selections immediately before this edit was applied, or `null`. */
  readonly beforeCursorState: readonly Selection[] | null;
  /** Cursor selections immediately after this edit was applied, or `null`. */
  readonly afterCursorState: readonly Selection[] | null;
  /** Optional end-of-line conversion associated with this edit. */
  readonly eolChange?: UndoRedoEolChange;
}

/**
 * A grouped undo/redo boundary containing one or more atomic
 * {@link UndoRedoEditRecord} entries.
 */
export interface UndoRedoStackElement {
  /** Deterministic, monotonically increasing identifier for this stack element. */
  readonly id: number;
  /** Document version identifier before this grouped edit was applied. */
  readonly beforeVersionId: number;
  /** Document version identifier after this grouped edit was applied. */
  readonly afterVersionId: number;
  /** Cursor selections before the first edit in this group, or `null`. */
  readonly beforeCursorState: readonly Selection[] | null;
  /** Cursor selections after the last edit in this group, or `null`. */
  readonly afterCursorState: readonly Selection[] | null;
  /** Chronologically ordered atomic edit records in this group. */
  readonly edits: readonly UndoRedoEditRecord[];
  /** Optional human-readable label describing the edit group. */
  readonly label?: string;
}

/**
 * Result returned by {@link UndoRedoStack.undo} and {@link UndoRedoStack.redo}.
 */
export interface UndoRedoStepResult {
  /** Ordered edit operations to apply to the document. */
  readonly editsToApply: readonly IValidEditOperation[];
  /** Cursor selections to restore after applying the edits, or `null`. */
  readonly cursorState: readonly Selection[] | null;
  /** Document version identifier corresponding to the restored state. */
  readonly targetVersionId: number;
  /** End-of-line sequence to apply if this step reverts or reapplies an EOL change. */
  readonly eolToApply?: UndoRedoEolSequence;
}

/**
 * Configuration options for {@link UndoRedoStack}.
 */
export interface UndoRedoOptions {
  /**
   * Maximum number of undo/redo stack elements retained in each stack.
   * Defaults to `1000`.
   */
  readonly maxStackSize?: number;
  /**
   * Whether consecutive single-character typing insertions or single-character
   * deletions on adjacent columns are coalesced into a single undo boundary.
   * Defaults to `true`.
   */
  readonly coalesceTyping?: boolean;
}

/**
 * Default maximum number of grouped elements retained by {@link UndoRedoStack}.
 */
export const DEFAULT_MAX_UNDO_STACK_SIZE = 1000;

interface InternalStackElement {
  readonly id: number;
  readonly beforeVersionId: number;
  afterVersionId: number;
  readonly beforeAlternativeVersionId: number;
  afterAlternativeVersionId: number;
  readonly beforeCursorState: readonly Selection[] | null;
  afterCursorState: readonly Selection[] | null;
  readonly edits: UndoRedoEditRecord[];
  readonly label?: string;
}

type CoalescableEditKind = "insert" | "delete";

type OpenGroupKind = "insert" | "delete" | "backspace" | "forward-delete";

interface CoalescableEditInfo {
  readonly kind: CoalescableEditKind;
  readonly lineNumber: number;
  readonly column: number;
}

interface OpenGroupState {
  readonly element: InternalStackElement;
  kind: OpenGroupKind;
  lineNumber: number;
  column: number;
}

function normalizeLimit(limit: number): number {
  if (!Number.isFinite(limit)) {
    return limit > 0 ? Number.POSITIVE_INFINITY : 0;
  }
  return Math.max(0, Math.floor(limit));
}

function cloneCursorState(
  state: readonly Selection[] | null,
): readonly Selection[] | null {
  return state === null ? null : [...state];
}

function cloneRecord(record: UndoRedoEditRecord): UndoRedoEditRecord {
  const cloned: {
    readonly forwardEdits: readonly IValidEditOperation[];
    readonly inverseEdits: readonly IValidEditOperation[];
    readonly beforeCursorState: readonly Selection[] | null;
    readonly afterCursorState: readonly Selection[] | null;
    eolChange?: UndoRedoEolChange;
  } = {
    forwardEdits: [...record.forwardEdits],
    inverseEdits: [...record.inverseEdits],
    beforeCursorState: cloneCursorState(record.beforeCursorState),
    afterCursorState: cloneCursorState(record.afterCursorState),
  };
  if (record.eolChange !== undefined) {
    cloned.eolChange = {
      before: record.eolChange.before,
      after: record.eolChange.after,
    };
  }
  return cloned;
}

function toPublicElement(element: InternalStackElement): UndoRedoStackElement {
  const result: {
    readonly id: number;
    readonly beforeVersionId: number;
    readonly afterVersionId: number;
    readonly beforeCursorState: readonly Selection[] | null;
    readonly afterCursorState: readonly Selection[] | null;
    readonly edits: readonly UndoRedoEditRecord[];
    label?: string;
  } = {
    id: element.id,
    beforeVersionId: element.beforeVersionId,
    afterVersionId: element.afterVersionId,
    beforeCursorState: cloneCursorState(element.beforeCursorState),
    afterCursorState: cloneCursorState(element.afterCursorState),
    edits: [...element.edits],
  };
  if (element.label !== undefined) {
    result.label = element.label;
  }
  return result;
}

function classifyCoalescableEdit(
  record: UndoRedoEditRecord,
): CoalescableEditInfo | null {
  if (record.eolChange !== undefined) {
    return null;
  }
  if (record.forwardEdits.length !== 1) {
    return null;
  }
  if (
    (record.beforeCursorState !== null &&
      record.beforeCursorState.length > 1) ||
    (record.afterCursorState !== null && record.afterCursorState.length > 1)
  ) {
    return null;
  }

  const edit = record.forwardEdits[0];

  if (
    Range.isEmpty(edit.range) &&
    edit.text.length === 1 &&
    edit.text !== "\n" &&
    edit.text !== "\r"
  ) {
    return {
      kind: "insert",
      lineNumber: edit.range.startLineNumber,
      column: edit.range.startColumn,
    };
  }

  if (
    edit.text.length === 0 &&
    edit.range.startLineNumber === edit.range.endLineNumber &&
    edit.range.endColumn - edit.range.startColumn === 1
  ) {
    return {
      kind: "delete",
      lineNumber: edit.range.startLineNumber,
      column: edit.range.startColumn,
    };
  }

  return null;
}

function matchOpenGroup(
  open: OpenGroupState,
  editInfo: CoalescableEditInfo,
  label: string | undefined,
): { readonly kind: OpenGroupKind; readonly column: number } | null {
  if (open.element.label !== label) {
    return null;
  }
  if (open.lineNumber !== editInfo.lineNumber) {
    return null;
  }

  if (editInfo.kind === "insert") {
    if (open.kind === "insert" && editInfo.column === open.column) {
      return { kind: "insert", column: editInfo.column + 1 };
    }
    return null;
  }

  // editInfo.kind === "delete"
  if (open.kind === "delete") {
    if (editInfo.column === open.column - 1) {
      return { kind: "backspace", column: editInfo.column };
    }
    if (editInfo.column === open.column) {
      return { kind: "forward-delete", column: editInfo.column };
    }
    return null;
  }

  if (open.kind === "backspace" && editInfo.column === open.column - 1) {
    return { kind: "backspace", column: editInfo.column };
  }

  if (open.kind === "forward-delete" && editInfo.column === open.column) {
    return { kind: "forward-delete", column: editInfo.column };
  }

  return null;
}

/**
 * Deterministic undo/redo stack managing past and future grouped edits,
 * single-character typing coalescing, and logical alternative version IDs.
 */
export class UndoRedoStack {
  readonly #past: InternalStackElement[] = [];
  readonly #future: InternalStackElement[] = [];
  readonly #coalesceTyping: boolean;
  #maxStackSize: number;
  #openGroup: OpenGroupState | null = null;
  #nextElementId = 1;
  #alternativeVersionId: number | null = null;

  /**
   * Creates a new {@link UndoRedoStack} with optional size and coalescing
   * settings.
   */
  constructor(options: UndoRedoOptions = {}) {
    this.#maxStackSize = normalizeLimit(
      options.maxStackSize ?? DEFAULT_MAX_UNDO_STACK_SIZE,
    );
    this.#coalesceTyping = options.coalesceTyping ?? true;
  }

  /**
   * Records a new atomic edit into the undo history, clearing the redo stack.
   *
   * When typing coalescing is enabled and an open group exists, consecutive
   * single-character insertions or deletions on adjacent columns of the same
   * line merge into the open group rather than creating a new undo boundary.
   */
  pushEdit(
    record: UndoRedoEditRecord,
    beforeVersionId: number,
    afterVersionId: number,
    label?: string,
  ): void {
    this.#future.length = 0;

    const cloned = cloneRecord(record);
    const beforeAlternativeVersionId =
      this.#alternativeVersionId ?? beforeVersionId;
    this.#alternativeVersionId = afterVersionId;

    if (this.#maxStackSize === 0) {
      this.#openGroup = null;
      return;
    }

    const editInfo = this.#coalesceTyping
      ? classifyCoalescableEdit(cloned)
      : null;

    if (this.#openGroup !== null && editInfo !== null) {
      const matched = matchOpenGroup(this.#openGroup, editInfo, label);
      if (matched !== null) {
        const element = this.#openGroup.element;
        element.edits.push(cloned);
        element.afterVersionId = afterVersionId;
        element.afterAlternativeVersionId = afterVersionId;
        element.afterCursorState = cloneCursorState(cloned.afterCursorState);
        this.#openGroup.kind = matched.kind;
        this.#openGroup.column = matched.column;
        return;
      }
    }

    const element: InternalStackElement =
      label !== undefined
        ? {
            id: this.#nextElementId++,
            beforeVersionId,
            afterVersionId,
            beforeAlternativeVersionId,
            afterAlternativeVersionId: afterVersionId,
            beforeCursorState: cloneCursorState(cloned.beforeCursorState),
            afterCursorState: cloneCursorState(cloned.afterCursorState),
            edits: [cloned],
            label,
          }
        : {
            id: this.#nextElementId++,
            beforeVersionId,
            afterVersionId,
            beforeAlternativeVersionId,
            afterAlternativeVersionId: afterVersionId,
            beforeCursorState: cloneCursorState(cloned.beforeCursorState),
            afterCursorState: cloneCursorState(cloned.afterCursorState),
            edits: [cloned],
          };

    this.#past.push(element);
    this.#trimStack(this.#past);

    if (editInfo !== null) {
      this.#openGroup = {
        element,
        kind: editInfo.kind,
        lineNumber: editInfo.lineNumber,
        column:
          editInfo.kind === "insert" ? editInfo.column + 1 : editInfo.column,
      };
    } else {
      this.#openGroup = null;
    }
  }

  /**
   * Explicitly closes the current open edit group so that the next edit starts
   * a new undo boundary.
   */
  pushStackElement(): void {
    this.#openGroup = null;
  }

  /**
   * Undoes the most recent grouped edit element, returning the inverse edits
   * in reverse chronological order along with the cursor state and version ID
   * to restore, or `null` if the undo stack is empty.
   */
  undo(): UndoRedoStepResult | null {
    this.#openGroup = null;

    const element = this.#past.pop();
    if (element === undefined) {
      return null;
    }

    this.#future.push(element);
    this.#trimStack(this.#future);
    this.#alternativeVersionId = element.beforeAlternativeVersionId;

    const editsToApply: IValidEditOperation[] = [];
    let eolToApply: UndoRedoEolSequence | undefined;
    for (let i = element.edits.length - 1; i >= 0; i--) {
      const rec = element.edits[i];
      for (const edit of rec.inverseEdits) editsToApply.push(edit);
      if (rec.eolChange !== undefined) {
        eolToApply = rec.eolChange.before;
      }
    }

    const result: {
      readonly editsToApply: readonly IValidEditOperation[];
      readonly cursorState: readonly Selection[] | null;
      readonly targetVersionId: number;
      eolToApply?: UndoRedoEolSequence;
    } = {
      editsToApply,
      cursorState: cloneCursorState(element.beforeCursorState),
      targetVersionId: element.beforeVersionId,
    };
    if (eolToApply !== undefined) {
      result.eolToApply = eolToApply;
    }
    return result;
  }

  /**
   * Redoes the most recently undone grouped edit element, returning the
   * forward edits in chronological order along with the cursor state and
   * version ID to restore, or `null` if the redo stack is empty.
   */
  redo(): UndoRedoStepResult | null {
    this.#openGroup = null;

    const element = this.#future.pop();
    if (element === undefined) {
      return null;
    }

    this.#past.push(element);
    this.#trimStack(this.#past);
    this.#alternativeVersionId = element.afterAlternativeVersionId;

    const editsToApply: IValidEditOperation[] = [];
    let eolToApply: UndoRedoEolSequence | undefined;
    for (const rec of element.edits) {
      for (const edit of rec.forwardEdits) editsToApply.push(edit);
      if (rec.eolChange !== undefined) {
        eolToApply = rec.eolChange.after;
      }
    }

    const result: {
      readonly editsToApply: readonly IValidEditOperation[];
      readonly cursorState: readonly Selection[] | null;
      readonly targetVersionId: number;
      eolToApply?: UndoRedoEolSequence;
    } = {
      editsToApply,
      cursorState: cloneCursorState(element.afterCursorState),
      targetVersionId: element.afterVersionId,
    };
    if (eolToApply !== undefined) {
      result.eolToApply = eolToApply;
    }
    return result;
  }

  /**
   * Returns `true` if at least one grouped edit can be undone.
   */
  canUndo(): boolean {
    return this.#past.length > 0;
  }

  /**
   * Returns `true` if at least one grouped edit can be redone.
   */
  canRedo(): boolean {
    return this.#future.length > 0;
  }

  /**
   * Returns the number of grouped edit elements currently in the undo stack.
   */
  getUndoStackDepth(): number {
    return this.#past.length;
  }

  /**
   * Returns the number of grouped edit elements currently in the redo stack.
   */
  getRedoStackDepth(): number {
    return this.#future.length;
  }

  /**
   * Returns a read-only snapshot of the top element on the undo stack, or
   * `null` if the undo stack is empty.
   */
  peekUndo(): UndoRedoStackElement | null {
    if (this.#past.length === 0) {
      return null;
    }
    return toPublicElement(this.#past[this.#past.length - 1]);
  }

  /**
   * Returns a read-only snapshot of the top element on the redo stack, or
   * `null` if the redo stack is empty.
   */
  peekRedo(): UndoRedoStackElement | null {
    if (this.#future.length === 0) {
      return null;
    }
    return toPublicElement(this.#future[this.#future.length - 1]);
  }

  /**
   * Returns the alternative version identifier representing logical content
   * equivalence.
   *
   * After undoing back to a prior state (even across subsequent redos or
   * undone branch edits), this returns the original version ID of that state,
   * matching Monaco's `getAlternativeVersionId()` dirty-state semantics.
   */
  getAlternativeVersionId(currentVersionId: number): number {
    return this.#alternativeVersionId ?? currentVersionId;
  }

  /**
   * Returns the configured maximum number of grouped elements retained per stack.
   */
  getLimit(): number {
    return this.#maxStackSize;
  }

  /**
   * Updates the maximum number of grouped elements retained per stack,
   * trimming oldest undo entries and furthest redo entries if necessary.
   */
  setLimit(maxStackSize: number): void {
    this.#maxStackSize = normalizeLimit(maxStackSize);
    this.#trimStack(this.#past);
    this.#trimStack(this.#future);
    if (this.#past.length === 0) {
      this.#openGroup = null;
    }
  }

  /**
   * Empties both undo and redo stacks and resets open grouping and alternative
   * version tracking.
   */
  clear(): void {
    this.#past.length = 0;
    this.#future.length = 0;
    this.#openGroup = null;
    this.#alternativeVersionId = null;
  }

  #trimStack(stack: InternalStackElement[]): void {
    if (stack.length > this.#maxStackSize) {
      stack.splice(0, stack.length - this.#maxStackSize);
    }
  }
}
