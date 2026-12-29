/**
 * Core geometric, coordinate, event, cancellation, and edit primitives for the
 * `@fourjs/ui` code editor subsystem.
 *
 * Uses 1-based line numbers and 1-based UTF-16 columns to match the Monaco
 * Editor public API while integrating natively with `@fourjs/core` events and
 * disposables.
 */

import { EventEmitter, type Disposable } from "@fourjs/core";

/**
 * A disposable handle compatible with both `@fourjs/core`'s {@link Disposable}
 * and Monaco's `IDisposable`.
 */
export type EditorDisposable = Disposable;

/**
 * A Monaco-style typed event subscription function returning a
 * {@link Disposable}.
 */
export type IEvent<T> = (listener: (event: T) => void) => EditorDisposable;

/**
 * Typed event emitter exposing a Monaco-style {@link IEvent} subscription
 * function backed by `@fourjs/core`'s {@link EventEmitter}.
 */
export class EventSignal<T> implements EditorDisposable {
  readonly #emitter = new EventEmitter<{ fire: T }>();
  #disposed = false;

  /**
   * Subscribes a listener to this signal and returns a {@link Disposable}.
   */
  readonly event: IEvent<T> = (
    listener: (event: T) => void,
  ): EditorDisposable => {
    if (this.#disposed) {
      return { dispose(): void {} };
    }
    const unsub = this.#emitter.on("fire", listener);
    let active = true;
    return {
      dispose(): void {
        if (!active) return;
        active = false;
        unsub();
      },
    };
  };

  /**
   * Number of active listeners registered on this signal.
   */
  get listenerCount(): number {
    return this.#emitter.listenerCount("fire");
  }

  /**
   * Emits a payload to all active listeners. No-op after {@link dispose}.
   */
  fire(payload: T): void {
    if (this.#disposed) return;
    this.#emitter.emit("fire", payload);
  }

  /**
   * Removes all listeners and prevents further emissions.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#emitter.removeAllListeners();
  }
}

/**
 * Cooperative cancellation token passed to asynchronous language providers.
 */
export interface CancellationToken {
  /** Whether cancellation has been requested. */
  readonly isCancellationRequested: boolean;
  /** Event fired once when cancellation is requested. */
  readonly onCancellationRequested: IEvent<void>;
}

/**
 * Controls a {@link CancellationToken} and notifies subscribers on cancel.
 */
export class CancellationTokenSource implements EditorDisposable {
  #cancelled = false;
  readonly #signal = new EventSignal<void>();
  readonly #token: CancellationToken;

  /**
   * Creates a new non-cancelled token source.
   */
  constructor() {
    const isCancelled = (): boolean => this.#cancelled;
    const subscribe = (listener: () => void): EditorDisposable => {
      if (this.#cancelled) {
        listener();
        return { dispose(): void {} };
      }
      return this.#signal.event(listener);
    };
    this.#token = {
      get isCancellationRequested(): boolean {
        return isCancelled();
      },
      onCancellationRequested: subscribe,
    };
  }

  /**
   * The read-only token controlled by this source.
   */
  get token(): CancellationToken {
    return this.#token;
  }

  /**
   * Marks the token as cancelled and fires {@link CancellationToken.onCancellationRequested}.
   */
  cancel(): void {
    if (this.#cancelled) return;
    this.#cancelled = true;
    this.#signal.fire();
  }

  /**
   * Disposes internal listeners. Optionally cancels before disposing.
   */
  dispose(cancel = false): void {
    if (cancel) {
      this.cancel();
    }
    this.#signal.dispose();
  }
}

/**
 * Structural representation of a 1-based line and column coordinate.
 */
export interface IPosition {
  /** 1-based line number. */
  readonly lineNumber: number;
  /** 1-based UTF-16 column index (1 is before the first character on the line). */
  readonly column: number;
}

/**
 * Immutable 1-based position in a text document.
 */
export class Position implements IPosition {
  /** 1-based line number. */
  readonly lineNumber: number;
  /** 1-based UTF-16 column index. */
  readonly column: number;

  /**
   * Creates a position at the given 1-based line and column.
   */
  constructor(lineNumber: number, column: number) {
    this.lineNumber = lineNumber;
    this.column = column;
  }

  /**
   * Returns a new {@link Position} with optionally replaced line or column.
   */
  with(
    newLineNumber: number = this.lineNumber,
    newColumn: number = this.column,
  ): Position {
    if (newLineNumber === this.lineNumber && newColumn === this.column) {
      return this;
    }
    return new Position(newLineNumber, newColumn);
  }

  /**
   * Returns a new {@link Position} offset by the given line and column deltas,
   * clamped to at least 1.
   */
  delta(deltaLineNumber = 0, deltaColumn = 0): Position {
    return this.with(
      Math.max(1, this.lineNumber + deltaLineNumber),
      Math.max(1, this.column + deltaColumn),
    );
  }

  /**
   * Tests whether this position equals `other`.
   */
  equals(other: IPosition | null | undefined): boolean {
    return Position.equals(this, other);
  }

  /**
   * Tests whether this position is strictly before `other`.
   */
  isBefore(other: IPosition): boolean {
    return Position.isBefore(this, other);
  }

  /**
   * Tests whether this position is before or equal to `other`.
   */
  isBeforeOrEqual(other: IPosition): boolean {
    return Position.isBeforeOrEqual(this, other);
  }

  /**
   * Returns a copy of this position.
   */
  clone(): Position {
    return new Position(this.lineNumber, this.column);
  }

  /**
   * Formats the position as `(lineNumber,column)`.
   */
  toString(): string {
    return `(${this.lineNumber},${this.column})`;
  }

  /**
   * Tests whether two positions have equal line and column numbers.
   */
  static equals(
    a: IPosition | null | undefined,
    b: IPosition | null | undefined,
  ): boolean {
    if (!a && !b) return true;
    return (
      Boolean(a) &&
      Boolean(b) &&
      a!.lineNumber === b!.lineNumber &&
      a!.column === b!.column
    );
  }

  /**
   * Tests whether position `a` is strictly before position `b`.
   */
  static isBefore(a: IPosition, b: IPosition): boolean {
    if (a.lineNumber < b.lineNumber) return true;
    if (b.lineNumber < a.lineNumber) return false;
    return a.column < b.column;
  }

  /**
   * Tests whether position `a` is before or equal to position `b`.
   */
  static isBeforeOrEqual(a: IPosition, b: IPosition): boolean {
    if (a.lineNumber < b.lineNumber) return true;
    if (b.lineNumber < a.lineNumber) return false;
    return a.column <= b.column;
  }

  /**
   * Compares two positions, returning negative if `a < b`, zero if equal, or
   * positive if `a > b`.
   */
  static compare(a: IPosition, b: IPosition): number {
    const lineDiff = a.lineNumber - b.lineNumber;
    if (lineDiff !== 0) return lineDiff;
    return a.column - b.column;
  }

  /**
   * Lifts an {@link IPosition} object literal into a {@link Position} instance.
   */
  static lift(pos: IPosition): Position {
    return pos instanceof Position
      ? pos
      : new Position(pos.lineNumber, pos.column);
  }

  /**
   * Type guard checking whether a value structurally implements {@link IPosition}.
   */
  static isIPosition(obj: unknown): obj is IPosition {
    if (typeof obj !== "object" || obj === null) return false;
    const candidate = obj as { lineNumber?: unknown; column?: unknown };
    return (
      typeof candidate.lineNumber === "number" &&
      typeof candidate.column === "number"
    );
  }
}

/**
 * Structural representation of a 1-based range in a text document.
 */
export interface IRange {
  /** 1-based starting line number. */
  readonly startLineNumber: number;
  /** 1-based starting column. */
  readonly startColumn: number;
  /** 1-based ending line number. */
  readonly endLineNumber: number;
  /** 1-based ending column. */
  readonly endColumn: number;
}

/**
 * Immutable ordered 1-based range in a text document.
 * Start is guaranteed to be before or equal to end.
 */
export class Range implements IRange {
  /** 1-based starting line number. */
  readonly startLineNumber: number;
  /** 1-based starting column. */
  readonly startColumn: number;
  /** 1-based ending line number. */
  readonly endLineNumber: number;
  /** 1-based ending column. */
  readonly endColumn: number;

  /**
   * Creates an ordered range, swapping start and end if inverted.
   */
  constructor(
    startLineNumber: number,
    startColumn: number,
    endLineNumber: number,
    endColumn: number,
  ) {
    if (
      startLineNumber > endLineNumber ||
      (startLineNumber === endLineNumber && startColumn > endColumn)
    ) {
      this.startLineNumber = endLineNumber;
      this.startColumn = endColumn;
      this.endLineNumber = startLineNumber;
      this.endColumn = startColumn;
    } else {
      this.startLineNumber = startLineNumber;
      this.startColumn = startColumn;
      this.endLineNumber = endLineNumber;
      this.endColumn = endColumn;
    }
  }

  /**
   * Returns `true` when the range has zero length.
   */
  isEmpty(): boolean {
    return Range.isEmpty(this);
  }

  /**
   * Returns `true` if `position` is inside or on the boundary of this range.
   */
  containsPosition(position: IPosition): boolean {
    return Range.containsPosition(this, position);
  }

  /**
   * Returns `true` if `range` is completely contained within this range.
   */
  containsRange(range: IRange): boolean {
    return Range.containsRange(this, range);
  }

  /**
   * Returns `true` if `range` is strictly inside this range (excluding equal edges).
   */
  strictContainsRange(range: IRange): boolean {
    return Range.strictContainsRange(this, range);
  }

  /**
   * Returns the smallest range covering both this range and `range`.
   */
  plusRange(range: IRange): Range {
    return Range.plusRange(this, range);
  }

  /**
   * Returns the intersection of this range and `range`, or `null` if disjoint.
   */
  intersectRanges(range: IRange): Range | null {
    return Range.intersectRanges(this, range);
  }

  /**
   * Tests whether this range equals `other`.
   */
  equalsRange(other: IRange | null | undefined): boolean {
    return Range.equalsRange(this, other);
  }

  /**
   * Returns the start position of this range.
   */
  getStartPosition(): Position {
    return new Position(this.startLineNumber, this.startColumn);
  }

  /**
   * Returns the end position of this range.
   */
  getEndPosition(): Position {
    return new Position(this.endLineNumber, this.endColumn);
  }

  /**
   * Returns an empty range at the start of this range.
   */
  collapseToStart(): Range {
    return new Range(
      this.startLineNumber,
      this.startColumn,
      this.startLineNumber,
      this.startColumn,
    );
  }

  /**
   * Returns an empty range at the end of this range.
   */
  collapseToEnd(): Range {
    return new Range(
      this.endLineNumber,
      this.endColumn,
      this.endLineNumber,
      this.endColumn,
    );
  }

  /**
   * Returns a new range using this range's start and a new end position.
   */
  setEndPosition(endLineNumber: number, endColumn: number): Range {
    return new Range(
      this.startLineNumber,
      this.startColumn,
      endLineNumber,
      endColumn,
    );
  }

  /**
   * Returns a new range using a new start position and this range's end.
   */
  setStartPosition(startLineNumber: number, startColumn: number): Range {
    return new Range(
      startLineNumber,
      startColumn,
      this.endLineNumber,
      this.endColumn,
    );
  }

  /**
   * Returns a clone of this range.
   */
  clone(): Range {
    return new Range(
      this.startLineNumber,
      this.startColumn,
      this.endLineNumber,
      this.endColumn,
    );
  }

  /**
   * Formats the range as `[startLine,startCol -> endLine,endCol]`.
   */
  toString(): string {
    return `[${this.startLineNumber},${this.startColumn} -> ${this.endLineNumber},${this.endColumn}]`;
  }

  /**
   * Tests whether `range` is empty.
   */
  static isEmpty(range: IRange): boolean {
    return (
      range.startLineNumber === range.endLineNumber &&
      range.startColumn === range.endColumn
    );
  }

  /**
   * Tests whether `position` lies inside or on the boundary of `range`.
   */
  static containsPosition(range: IRange, position: IPosition): boolean {
    if (
      position.lineNumber < range.startLineNumber ||
      position.lineNumber > range.endLineNumber
    ) {
      return false;
    }
    if (
      position.lineNumber === range.startLineNumber &&
      position.column < range.startColumn
    ) {
      return false;
    }
    if (
      position.lineNumber === range.endLineNumber &&
      position.column > range.endColumn
    ) {
      return false;
    }
    return true;
  }

  /**
   * Tests whether `otherRange` is inside `range`.
   */
  static containsRange(range: IRange, otherRange: IRange): boolean {
    if (
      otherRange.startLineNumber < range.startLineNumber ||
      otherRange.endLineNumber > range.endLineNumber
    ) {
      return false;
    }
    if (
      otherRange.startLineNumber === range.startLineNumber &&
      otherRange.startColumn < range.startColumn
    ) {
      return false;
    }
    if (
      otherRange.endLineNumber === range.endLineNumber &&
      otherRange.endColumn > range.endColumn
    ) {
      return false;
    }
    return true;
  }

  /**
   * Tests whether `otherRange` is strictly inside `range` without matching both edges.
   */
  static strictContainsRange(range: IRange, otherRange: IRange): boolean {
    if (!Range.containsRange(range, otherRange)) return false;
    return !Range.equalsRange(range, otherRange);
  }

  /**
   * Returns the bounding union of ranges `a` and `b`.
   */
  static plusRange(a: IRange, b: IRange): Range {
    let startLineNumber: number;
    let startColumn: number;
    if (b.startLineNumber < a.startLineNumber) {
      startLineNumber = b.startLineNumber;
      startColumn = b.startColumn;
    } else if (b.startLineNumber === a.startLineNumber) {
      startLineNumber = b.startLineNumber;
      startColumn = Math.min(b.startColumn, a.startColumn);
    } else {
      startLineNumber = a.startLineNumber;
      startColumn = a.startColumn;
    }

    let endLineNumber: number;
    let endColumn: number;
    if (b.endLineNumber > a.endLineNumber) {
      endLineNumber = b.endLineNumber;
      endColumn = b.endColumn;
    } else if (b.endLineNumber === a.endLineNumber) {
      endLineNumber = b.endLineNumber;
      endColumn = Math.max(b.endColumn, a.endColumn);
    } else {
      endLineNumber = a.endLineNumber;
      endColumn = a.endColumn;
    }

    return new Range(startLineNumber, startColumn, endLineNumber, endColumn);
  }

  /**
   * Returns the intersection of ranges `a` and `b`, or `null` if they do not touch.
   */
  static intersectRanges(a: IRange, b: IRange): Range | null {
    let resultStartLineNumber = a.startLineNumber;
    let resultStartColumn = a.startColumn;
    let resultEndLineNumber = a.endLineNumber;
    let resultEndColumn = a.endColumn;

    if (resultStartLineNumber < b.startLineNumber) {
      resultStartLineNumber = b.startLineNumber;
      resultStartColumn = b.startColumn;
    } else if (resultStartLineNumber === b.startLineNumber) {
      resultStartColumn = Math.max(resultStartColumn, b.startColumn);
    }

    if (resultEndLineNumber > b.endLineNumber) {
      resultEndLineNumber = b.endLineNumber;
      resultEndColumn = b.endColumn;
    } else if (resultEndLineNumber === b.endLineNumber) {
      resultEndColumn = Math.min(resultEndColumn, b.endColumn);
    }

    if (resultStartLineNumber > resultEndLineNumber) return null;
    if (
      resultStartLineNumber === resultEndLineNumber &&
      resultStartColumn > resultEndColumn
    ) {
      return null;
    }
    return new Range(
      resultStartLineNumber,
      resultStartColumn,
      resultEndLineNumber,
      resultEndColumn,
    );
  }

  /**
   * Tests whether two ranges have identical start and end coordinates.
   */
  static equalsRange(
    a: IRange | null | undefined,
    b: IRange | null | undefined,
  ): boolean {
    if (!a && !b) return true;
    return (
      Boolean(a) &&
      Boolean(b) &&
      a!.startLineNumber === b!.startLineNumber &&
      a!.startColumn === b!.startColumn &&
      a!.endLineNumber === b!.endLineNumber &&
      a!.endColumn === b!.endColumn
    );
  }

  /**
   * Tests whether two ranges overlap or touch at an endpoint.
   */
  static areIntersectingOrTouching(a: IRange, b: IRange): boolean {
    if (
      a.endLineNumber < b.startLineNumber ||
      (a.endLineNumber === b.startLineNumber && a.endColumn < b.startColumn)
    ) {
      return false;
    }
    if (
      b.endLineNumber < a.startLineNumber ||
      (b.endLineNumber === a.startLineNumber && b.endColumn < a.startColumn)
    ) {
      return false;
    }
    return true;
  }

  /**
   * Tests whether two ranges strictly intersect (more than just touching endpoints
   * unless one is empty inside the other).
   */
  static areIntersecting(a: IRange, b: IRange): boolean {
    if (
      a.endLineNumber < b.startLineNumber ||
      (a.endLineNumber === b.startLineNumber && a.endColumn <= b.startColumn)
    ) {
      return false;
    }
    if (
      b.endLineNumber < a.startLineNumber ||
      (b.endLineNumber === a.startLineNumber && b.endColumn <= a.startColumn)
    ) {
      return false;
    }
    return true;
  }

  /**
   * Compares two ranges by start position, then end position.
   */
  static compareRangesUsingStarts(
    a: IRange | null | undefined,
    b: IRange | null | undefined,
  ): number {
    if (a && b) {
      if (a.startLineNumber !== b.startLineNumber) {
        return a.startLineNumber - b.startLineNumber;
      }
      if (a.startColumn !== b.startColumn) {
        return a.startColumn - b.startColumn;
      }
      if (a.endLineNumber !== b.endLineNumber) {
        return a.endLineNumber - b.endLineNumber;
      }
      return a.endColumn - b.endColumn;
    }
    const aExists = a ? 1 : 0;
    const bExists = b ? 1 : 0;
    return aExists - bExists;
  }

  /**
   * Compares two ranges by end position, then start position.
   */
  static compareRangesUsingEnds(a: IRange, b: IRange): number {
    if (a.endLineNumber !== b.endLineNumber) {
      return a.endLineNumber - b.endLineNumber;
    }
    if (a.endColumn !== b.endColumn) {
      return a.endColumn - b.endColumn;
    }
    if (a.startLineNumber !== b.startLineNumber) {
      return a.startLineNumber - b.startLineNumber;
    }
    return a.startColumn - b.startColumn;
  }

  /**
   * Returns `true` if `range` spans more than one line.
   */
  static spansMultipleLines(range: IRange): boolean {
    return range.endLineNumber > range.startLineNumber;
  }

  /**
   * Creates a {@link Range} from two {@link IPosition} endpoints.
   */
  static fromPositions(start: IPosition, end: IPosition = start): Range {
    return new Range(
      start.lineNumber,
      start.column,
      end.lineNumber,
      end.column,
    );
  }

  /**
   * Lifts an {@link IRange} literal into a {@link Range} instance.
   */
  static lift(range: IRange): Range {
    return range instanceof Range
      ? range
      : new Range(
          range.startLineNumber,
          range.startColumn,
          range.endLineNumber,
          range.endColumn,
        );
  }

  /**
   * Type guard checking whether a value structurally implements {@link IRange}.
   */
  static isIRange(obj: unknown): obj is IRange {
    if (typeof obj !== "object" || obj === null) return false;
    const candidate = obj as {
      startLineNumber?: unknown;
      startColumn?: unknown;
      endLineNumber?: unknown;
      endColumn?: unknown;
    };
    return (
      typeof candidate.startLineNumber === "number" &&
      typeof candidate.startColumn === "number" &&
      typeof candidate.endLineNumber === "number" &&
      typeof candidate.endColumn === "number"
    );
  }
}

/**
 * Direction of a text {@link Selection}.
 */
export enum SelectionDirection {
  /** Anchor precedes active cursor position. */
  LTR = 0,
  /** Active cursor position precedes anchor. */
  RTL = 1,
}

/**
 * Structural representation of a directed text selection.
 */
export interface ISelection {
  /** 1-based line number where the selection started (anchor). */
  readonly selectionStartLineNumber: number;
  /** 1-based column where the selection started (anchor). */
  readonly selectionStartColumn: number;
  /** 1-based line number of the active cursor end. */
  readonly positionLineNumber: number;
  /** 1-based column of the active cursor end. */
  readonly positionColumn: number;
}

/**
 * Immutable directed selection extending {@link Range} with anchor and active
 * cursor position.
 */
export class Selection extends Range implements ISelection {
  /** 1-based line number of the anchor. */
  readonly selectionStartLineNumber: number;
  /** 1-based column of the anchor. */
  readonly selectionStartColumn: number;
  /** 1-based line number of the active cursor. */
  readonly positionLineNumber: number;
  /** 1-based column of the active cursor. */
  readonly positionColumn: number;

  /**
   * Creates a directed selection from anchor (`selectionStart*`) to active
   * cursor (`position*`).
   */
  constructor(
    selectionStartLineNumber: number,
    selectionStartColumn: number,
    positionLineNumber: number,
    positionColumn: number,
  ) {
    super(
      selectionStartLineNumber,
      selectionStartColumn,
      positionLineNumber,
      positionColumn,
    );
    this.selectionStartLineNumber = selectionStartLineNumber;
    this.selectionStartColumn = selectionStartColumn;
    this.positionLineNumber = positionLineNumber;
    this.positionColumn = positionColumn;
  }

  /**
   * Returns the active cursor {@link Position}.
   */
  getPosition(): Position {
    return new Position(this.positionLineNumber, this.positionColumn);
  }

  /**
   * Returns the anchor {@link Position}.
   */
  getSelectionStart(): Position {
    return new Position(
      this.selectionStartLineNumber,
      this.selectionStartColumn,
    );
  }

  /**
   * Returns {@link SelectionDirection.LTR} when the anchor is at or before the
   * active cursor, or {@link SelectionDirection.RTL} otherwise.
   */
  getDirection(): SelectionDirection {
    if (
      this.selectionStartLineNumber === this.startLineNumber &&
      this.selectionStartColumn === this.startColumn
    ) {
      return SelectionDirection.LTR;
    }
    return SelectionDirection.RTL;
  }

  /**
   * Returns a new {@link Selection} with a replaced end coordinate while
   * preserving selection direction.
   */
  override setEndPosition(endLineNumber: number, endColumn: number): Selection {
    if (this.getDirection() === SelectionDirection.LTR) {
      return new Selection(
        this.startLineNumber,
        this.startColumn,
        endLineNumber,
        endColumn,
      );
    }
    return new Selection(
      endLineNumber,
      endColumn,
      this.startLineNumber,
      this.startColumn,
    );
  }

  /**
   * Returns a new {@link Selection} with a replaced start coordinate while
   * preserving selection direction.
   */
  override setStartPosition(
    startLineNumber: number,
    startColumn: number,
  ): Selection {
    if (this.getDirection() === SelectionDirection.LTR) {
      return new Selection(
        startLineNumber,
        startColumn,
        this.endLineNumber,
        this.endColumn,
      );
    }
    return new Selection(
      this.endLineNumber,
      this.endColumn,
      startLineNumber,
      startColumn,
    );
  }

  /**
   * Tests whether this selection has the same anchor and cursor as `other`.
   */
  equalsSelection(other: ISelection | null | undefined): boolean {
    return Selection.selectionsEqual(this, other);
  }

  /**
   * Returns a copy of this selection.
   */
  override clone(): Selection {
    return new Selection(
      this.selectionStartLineNumber,
      this.selectionStartColumn,
      this.positionLineNumber,
      this.positionColumn,
    );
  }

  /**
   * Formats the selection as `[startLine,startCol -> posLine,posCol]`.
   */
  override toString(): string {
    return `[${this.selectionStartLineNumber},${this.selectionStartColumn} -> ${this.positionLineNumber},${this.positionColumn}]`;
  }

  /**
   * Tests whether two selections have identical anchor and active coordinates.
   */
  static selectionsEqual(
    a: ISelection | null | undefined,
    b: ISelection | null | undefined,
  ): boolean {
    if (!a && !b) return true;
    return (
      Boolean(a) &&
      Boolean(b) &&
      a!.selectionStartLineNumber === b!.selectionStartLineNumber &&
      a!.selectionStartColumn === b!.selectionStartColumn &&
      a!.positionLineNumber === b!.positionLineNumber &&
      a!.positionColumn === b!.positionColumn
    );
  }

  /**
   * Tests whether two arrays of selections are equal element-by-element.
   */
  static selectionsArrEqual(
    a: readonly ISelection[],
    b: readonly ISelection[],
  ): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!Selection.selectionsEqual(a[i], b[i])) return false;
    }
    return true;
  }

  /**
   * Creates a {@link Selection} from anchor and active {@link IPosition}s.
   */
  static fromPositions(
    selectionStart: IPosition,
    position: IPosition = selectionStart,
  ): Selection {
    return new Selection(
      selectionStart.lineNumber,
      selectionStart.column,
      position.lineNumber,
      position.column,
    );
  }

  /**
   * Creates a {@link Selection} from an unordered {@link IRange} and direction.
   */
  static fromRange(
    range: IRange,
    direction: SelectionDirection = SelectionDirection.LTR,
  ): Selection {
    return Selection.createWithDirection(
      range.startLineNumber,
      range.startColumn,
      range.endLineNumber,
      range.endColumn,
      direction,
    );
  }

  /**
   * Creates a {@link Selection} from ordered bounds and explicit direction.
   */
  static createWithDirection(
    startLineNumber: number,
    startColumn: number,
    endLineNumber: number,
    endColumn: number,
    direction: SelectionDirection,
  ): Selection {
    if (direction === SelectionDirection.LTR) {
      return new Selection(
        startLineNumber,
        startColumn,
        endLineNumber,
        endColumn,
      );
    }
    return new Selection(
      endLineNumber,
      endColumn,
      startLineNumber,
      startColumn,
    );
  }

  /**
   * Lifts an {@link ISelection} literal into a {@link Selection} instance.
   */
  static liftSelection(sel: ISelection): Selection {
    return sel instanceof Selection
      ? sel
      : new Selection(
          sel.selectionStartLineNumber,
          sel.selectionStartColumn,
          sel.positionLineNumber,
          sel.positionColumn,
        );
  }

  /**
   * Type guard checking whether a value structurally implements {@link ISelection}.
   */
  static isISelection(obj: unknown): obj is ISelection {
    if (typeof obj !== "object" || obj === null) return false;
    const candidate = obj as {
      selectionStartLineNumber?: unknown;
      selectionStartColumn?: unknown;
      positionLineNumber?: unknown;
      positionColumn?: unknown;
    };
    return (
      typeof candidate.selectionStartLineNumber === "number" &&
      typeof candidate.selectionStartColumn === "number" &&
      typeof candidate.positionLineNumber === "number" &&
      typeof candidate.positionColumn === "number"
    );
  }
}

/**
 * Components accepted by {@link Uri.from} and {@link Uri.with}.
 */
export interface UriComponents {
  /** URI scheme, e.g. `"inmemory"` or `"file"`. */
  readonly scheme: string;
  /** Optional authority component. */
  readonly authority?: string;
  /** Path component. */
  readonly path?: string;
  /** Optional query string without leading `?`. */
  readonly query?: string;
  /** Optional fragment without leading `#`. */
  readonly fragment?: string;
}

/**
 * Lightweight RFC 3986 uniform resource identifier used to key text models,
 * markers, and cross-file navigation targets.
 */
export class Uri {
  /** URI scheme (e.g. `"inmemory"`, `"file"`, `"untitled"`). */
  readonly scheme: string;
  /** Authority segment (empty string when absent). */
  readonly authority: string;
  /** Path segment. */
  readonly path: string;
  /** Query string without `?` (empty string when absent). */
  readonly query: string;
  /** Fragment without `#` (empty string when absent). */
  readonly fragment: string;

  /**
   * Creates an immutable {@link Uri}.
   */
  constructor(
    scheme: string,
    authority = "",
    path = "",
    query = "",
    fragment = "",
  ) {
    this.scheme = scheme;
    this.authority = authority;
    this.path = path;
    this.query = query;
    this.fragment = fragment;
  }

  /**
   * Returns a new {@link Uri} with selected components overridden.
   */
  with(change: Partial<UriComponents>): Uri {
    return new Uri(
      change.scheme ?? this.scheme,
      change.authority ?? this.authority,
      change.path ?? this.path,
      change.query ?? this.query,
      change.fragment ?? this.fragment,
    );
  }

  /**
   * Serializes this URI to its canonical string form.
   */
  toString(): string {
    let result = "";
    if (this.scheme) {
      result += `${this.scheme}:`;
    }
    if (
      this.authority ||
      this.scheme === "file" ||
      this.scheme === "inmemory"
    ) {
      result += `//${this.authority}`;
    }
    if (this.path) {
      if (
        (this.authority ||
          this.scheme === "file" ||
          this.scheme === "inmemory") &&
        !this.path.startsWith("/")
      ) {
        result += `/${this.path}`;
      } else {
        result += this.path;
      }
    }
    if (this.query) {
      result += `?${this.query}`;
    }
    if (this.fragment) {
      result += `#${this.fragment}`;
    }
    return result;
  }

  /**
   * Tests whether this URI equals `other`.
   */
  equals(other: Uri | null | undefined): boolean {
    if (!other) return false;
    return this.toString() === other.toString();
  }

  /**
   * Parses a URI string into a {@link Uri} instance.
   */
  static parse(value: string): Uri {
    const match =
      /^(([^:/?#]+?):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#(.*))?$/.exec(
        value,
      );
    if (!match) {
      return new Uri("", "", value, "", "");
    }
    return new Uri(
      match[2] ?? "",
      match[4] ?? "",
      match[5] ?? "",
      match[7] ?? "",
      match[9] ?? "",
    );
  }

  /**
   * Creates a `file://` {@link Uri} from a filesystem path.
   */
  static file(path: string): Uri {
    const normalized = path.replace(/\\/g, "/");
    const prefixed = normalized.startsWith("/") ? normalized : `/${normalized}`;
    return new Uri("file", "", prefixed, "", "");
  }

  /**
   * Constructs a {@link Uri} from component fields.
   */
  static from(components: UriComponents): Uri {
    return new Uri(
      components.scheme,
      components.authority ?? "",
      components.path ?? "",
      components.query ?? "",
      components.fragment ?? "",
    );
  }
}

/**
 * End-of-line character sequence used by a text model.
 */
export enum EndOfLineSequence {
  /** Line feed (`\n`). */
  LF = 0,
  /** Carriage return followed by line feed (`\r\n`). */
  CRLF = 1,
}

/**
 * Preference controlling which EOL sequence is emitted when reading text.
 */
export enum EndOfLinePreference {
  /** Use the model's current EOL sequence. */
  TextDefined = 0,
  /** Emit `\n`. */
  LF = 1,
  /** Emit `\r\n`. */
  CRLF = 2,
}

/**
 * Single atomic text edit operation targeting a 1-based range.
 */
export interface IIdentifiedSingleEditOperation {
  /** Range to replace. */
  readonly range: IRange;
  /** Replacement text (`null` deletes the range). */
  readonly text: string | null;
  /** When `true`, markers at the start of the range are pushed forward. */
  readonly forceMoveMarkers?: boolean;
}

/**
 * Validated edit operation produced by the model (used for inverse edits).
 */
export interface IValidEditOperation {
  /** Validated range in the document. */
  readonly range: Range;
  /** Replacement text. */
  readonly text: string;
}

/**
 * Callback computing post-edit cursor selections from the inverse edits.
 */
export type CursorStateComputer = (
  inverseEditOperations: readonly IValidEditOperation[],
) => readonly Selection[] | null;

/**
 * Single content delta included in {@link IModelContentChangedEvent}.
 */
export interface IModelContentChange {
  /** Range in the document before the edit was applied. */
  readonly range: Range;
  /** Zero-based UTF-16 offset of the replaced range before the edit. */
  readonly rangeOffset: number;
  /** UTF-16 length of the replaced text before the edit. */
  readonly rangeLength: number;
  /** Inserted replacement text. */
  readonly text: string;
}

/**
 * Event emitted whenever a text model's content changes.
 */
export interface IModelContentChangedEvent {
  /** Ordered list of content deltas applied in this change. */
  readonly changes: readonly IModelContentChange[];
  /** Active EOL sequence string (`"\n"` or `"\r\n"`). */
  readonly eol: string;
  /** Monotonically increasing version identifier. */
  readonly versionId: number;
  /** `true` if this change originated from an undo operation. */
  readonly isUndoing: boolean;
  /** `true` if this change originated from a redo operation. */
  readonly isRedoing: boolean;
  /** `true` if the entire document value was replaced (`setValue`). */
  readonly isFlush: boolean;
  /** `true` if this change was caused by {@link EndOfLineSequence} conversion. */
  readonly isEolChange: boolean;
}

/**
 * Editable options on a text model.
 */
export interface ITextModelUpdateOptions {
  /** Number of columns per tab character. */
  readonly tabSize?: number;
  /** Number of spaces per indentation level, or `"tabSize"` to mirror `tabSize`. */
  readonly indentSize?: number | "tabSize";
  /** Whether pressing Tab inserts spaces instead of a tab character. */
  readonly insertSpaces?: boolean;
  /** Whether trailing auto-inserted whitespace is trimmed on blank lines. */
  readonly trimAutoWhitespace?: boolean;
}

/**
 * Resolved model-level formatting and indentation options.
 */
export interface TextModelResolvedOptions {
  /** Number of columns per tab character. */
  readonly tabSize: number;
  /** Number of spaces per indentation level. */
  readonly indentSize: number;
  /** Whether indentation uses spaces. */
  readonly insertSpaces: boolean;
  /** Whether auto-inserted trailing whitespace is trimmed. */
  readonly trimAutoWhitespace: boolean;
  /** Default EOL sequence for newly constructed content. */
  readonly defaultEOL: EndOfLineSequence;
}

/**
 * Word boundaries at a cursor position on a single line.
 */
export interface WordAtPosition {
  /** Matched word substring. */
  readonly word: string;
  /** 1-based inclusive start column. */
  readonly startColumn: number;
  /** 1-based exclusive end column. */
  readonly endColumn: number;
}

/**
 * Match result returned by text model search methods.
 */
export interface FindMatch {
  /** 1-based range of the match. */
  readonly range: Range;
  /** Match and capture groups when `captureMatches` is enabled, or `null`. */
  readonly matches: readonly string[] | null;
}

/**
 * Incremental chunk reader over a point-in-time text snapshot.
 */
export interface ITextSnapshot {
  /** Returns the next chunk of text, or `null` when exhausted. */
  read(): string | null;
}

/**
 * Controls how tracked decoration ranges expand or contract when text is typed
 * directly at their edges.
 */
export enum TrackedRangeStickiness {
  /** Typing at either edge expands the decoration range. */
  AlwaysGrowsWhenTypingAtEdges = 0,
  /** Typing at either edge never expands the decoration range. */
  NeverGrowsWhenTypingAtEdges = 1,
  /** Typing at the start edge expands the range; typing at the end does not. */
  GrowsOnlyWhenTypingBefore = 2,
  /** Typing at the end edge expands the range; typing at the start does not. */
  GrowsOnlyWhenTypingAfter = 3,
}

/**
 * Lane placement inside the vertical overview ruler.
 */
export enum OverviewRulerLane {
  /** Left lane. */
  Left = 1,
  /** Center lane. */
  Center = 2,
  /** Right lane. */
  Right = 4,
  /** Spans all lanes. */
  Full = 7,
}

/**
 * Lane placement inside the glyph margin.
 */
export enum GlyphMarginLane {
  /** Left glyph lane. */
  Left = 1,
  /** Center glyph lane. */
  Center = 2,
  /** Right glyph lane. */
  Right = 3,
}

/**
 * Diagnostic severity levels matching Monaco's `MarkerSeverity`.
 */
export enum MarkerSeverity {
  /** Subtle hint. */
  Hint = 1,
  /** Informational diagnostic. */
  Info = 2,
  /** Warning diagnostic. */
  Warning = 4,
  /** Error diagnostic. */
  Error = 8,
}

/**
 * Supplemental diagnostic tags matching Monaco's `MarkerTag`.
 */
export enum MarkerTag {
  /** Unused or faded code. */
  Unnecessary = 1,
  /** Deprecated symbol rendered with strikethrough. */
  Deprecated = 2,
}

/**
 * Markdown-formatted string used by hovers, completion docs, and diagnostics.
 */
export interface IMarkdownString {
  /** Markdown source text. */
  readonly value: string;
  /** Whether command links inside the markdown are trusted. */
  readonly isTrusted?: boolean;
  /** Whether theme icon syntax is supported. */
  readonly supportThemeIcons?: boolean;
  /** Whether inline HTML is permitted. */
  readonly supportHtml?: boolean;
}
