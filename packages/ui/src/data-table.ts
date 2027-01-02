/**
 * Generic sortable, filterable, multi-select virtualized data table widget for
 * `@fourjs/ui`, suited for scene statistics, asset inventories, bone/morph
 * lists, and physics body tables.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { SceneKeyEvent } from "@fourjs/input";
import type { Vector2 } from "@fourjs/math";
import { requireFinite, resolveRowHeight } from "./numbers.js";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Horizontal text alignment for a {@link DataTableColumn}. */
export type DataTableAlignment = "left" | "center" | "right";

/** Sort direction for {@link DataTableSortState}. */
export type DataTableSortDirection = "asc" | "desc";

/** Column descriptor for {@link DataTableWidget}. */
export interface DataTableColumn {
  readonly id: string;
  readonly label: string;
  readonly width: number;
  readonly minWidth?: number;
  readonly align?: DataTableAlignment;
  readonly sortable?: boolean;
}

/** Active sort column and direction. */
export interface DataTableSortState {
  readonly columnId: string;
  readonly direction: DataTableSortDirection;
}

/** Virtualized row slice returned by {@link DataTableWidget.getVisibleRows}. */
export interface DataTableVisibleSlice<T> {
  readonly startIndex: number;
  readonly endIndex: number;
  readonly totalHeight: number;
  readonly rows: readonly T[];
}

/** Change reason emitted on {@link DataTableWidget}. */
export type DataTableChangeReason =
  "rows" | "sort" | "filter" | "columns" | "selection";

/** Event payload emitted when table rows, sort, filter, columns, or selection change. */
export interface DataTableChangeEvent {
  readonly reason: DataTableChangeReason;
  readonly totalRowCount: number;
  readonly filteredRowCount: number;
  readonly selectedRowIds: readonly string[];
}

/** Configuration options for {@link DataTableWidget}. */
export interface DataTableWidgetOptions<T> extends UIWidgetOptions {
  readonly columns: readonly DataTableColumn[];
  readonly getRowId: (row: T) => string;
  readonly getCellValue: (
    row: T,
    columnId: string,
  ) => string | number | boolean;
  readonly rowHeight?: number;
  readonly onChange?: (event: DataTableChangeEvent) => void;
  readonly onActivateRow?: (row: T) => void;
}

interface MutableColumn {
  readonly id: string;
  readonly label: string;
  width: number;
  readonly minWidth: number;
  readonly align: DataTableAlignment;
  readonly sortable: boolean;
}

type CellValue = string | number | boolean;

function cellSortRank(value: CellValue): number {
  return typeof value === "number" ? 0 : typeof value === "string" ? 1 : 2;
}

function compareCells(a: CellValue, b: CellValue): number {
  const rank = cellSortRank(a) - cellSortRank(b);
  if (rank !== 0) return rank;
  if (typeof a === "number" && typeof b === "number") {
    const nanRank = Number(Number.isNaN(a)) - Number(Number.isNaN(b));
    if (nanRank !== 0) return nanRank;
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (typeof a === "string" && typeof b === "string") {
    return a.localeCompare(b) || (a < b ? -1 : a > b ? 1 : 0);
  }
  return Number(a) - Number(b);
}

/**
 * Retained-mode virtualized data table widget with sorting, substring
 * filtering, resizable columns, multi-selection, and keyboard row navigation.
 */
export class DataTableWidget<T> extends UIWidget {
  readonly #columns: MutableColumn[];
  readonly #getRowId: (row: T) => string;
  readonly #getCellValue: (
    row: T,
    columnId: string,
  ) => string | number | boolean;
  readonly #rowHeight: number;
  readonly #onActivateRow?: (row: T) => void;
  readonly #listeners = new Set<(event: DataTableChangeEvent) => void>();
  #rows: readonly T[] = [];
  #processed: readonly T[] = [];
  #sortState: DataTableSortState | null = null;
  #filter = "";
  #selectedIds = new Set<string>();
  #focusedRowId: string | null = null;

  constructor(options: DataTableWidgetOptions<T>) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "grid",
        label: "Data Table",
      },
    });
    this.#columns = options.columns.map((c) => {
      const minWidth = Math.max(
        24,
        requireFinite("DataTableWidget", "minWidth", c.minWidth ?? 48),
      );
      return {
        id: c.id,
        label: c.label,
        width: Math.max(
          minWidth,
          requireFinite("DataTableWidget", "width", c.width),
        ),
        minWidth,
        align: c.align ?? "left",
        sortable: c.sortable ?? true,
      };
    });
    this.#getRowId = options.getRowId;
    this.#getCellValue = options.getCellValue;
    this.#rowHeight = resolveRowHeight(
      "DataTableWidget",
      options.rowHeight ?? 24,
    );
    this.#onActivateRow = options.onActivateRow;
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }

    this.addSubscription(() => {
      this.#listeners.clear();
    });
    this.addSubscription(
      this.on("keydown", (event: SceneKeyEvent) => {
        if (event.target !== this || this.disabled || !this.enabled) return;
        if (this.#processed.length === 0) return;
        const last = this.#processed.length - 1;
        // Without a focused row, the first arrow key lands on the first row.
        const current = this.#focusedRowId === null ? -1 : this.focusedRowIndex;
        let next: number;
        switch (event.key) {
          case "ArrowDown":
            next = Math.min(last, current + 1);
            break;
          case "ArrowUp":
            next = Math.max(0, current - 1);
            break;
          case "Home":
            next = 0;
            break;
          case "End":
            next = last;
            break;
          case "Enter":
            this.activateRow();
            event.preventDefault();
            return;
          default:
            return;
        }
        this.selectRow(this.#getRowId(this.#processed[next]));
        event.preventDefault();
      }),
    );
  }

  /** Current column configurations including resized widths. */
  get columns(): readonly DataTableColumn[] {
    return this.#columns.map((c) => ({
      id: c.id,
      label: c.label,
      width: c.width,
      minWidth: c.minWidth,
      align: c.align,
      sortable: c.sortable,
    }));
  }

  /** Pixel height used by virtualized rows. */
  get rowHeight(): number {
    return this.#rowHeight;
  }

  /** Index of the focused row in the processed list, or -1 if it is absent. */
  get focusedRowIndex(): number {
    const id = this.#focusedRowId;
    if (id === null) return this.#processed.length ? 0 : -1;
    return this.#processed.findIndex((row) => this.#getRowId(row) === id);
  }

  /** Returns the configured identity of a row. */
  getRowId(row: T): string {
    return this.#getRowId(row);
  }

  /** Returns the configured value of a cell. */
  getCellValue(row: T, columnId: string): CellValue {
    return this.#getCellValue(row, columnId);
  }

  /** Activates the focused row, or the specified row if it is visible to the current filter. */
  activateRow(rowId?: string): void {
    const index =
      rowId === undefined
        ? this.focusedRowIndex
        : this.#processed.findIndex((row) => this.#getRowId(row) === rowId);
    if (index >= 0) this.#onActivateRow?.(this.#processed[index]);
  }

  /** Total unfiltered row count. */
  get totalRowCount(): number {
    return this.#rows.length;
  }

  /** Row count after applying the active filter. */
  get filteredRowCount(): number {
    return this.#processed.length;
  }

  /** Active sort state, or `null` if unsorted. */
  get sortState(): DataTableSortState | null {
    return this.#sortState;
  }

  /** Active case-insensitive filter query. */
  get filter(): string {
    return this.#filter;
  }

  /** Currently selected row IDs in insertion order. */
  get selectedRowIds(): readonly string[] {
    return Array.from(this.#selectedIds);
  }

  /** Subscribes to table change notifications. */
  subscribe(listener: (event: DataTableChangeEvent) => void): Unsubscribe {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Replaces the backing rows, pruning stale selections. */
  setRows(rows: readonly T[]): void {
    this.#rows = [...rows];
    const validIds = new Set(this.#rows.map((r) => this.#getRowId(r)));
    for (const id of Array.from(this.#selectedIds)) {
      if (!validIds.has(id)) this.#selectedIds.delete(id);
    }
    this.#recompute();
    this.#emit("rows");
  }

  /** Sets explicit sort column and direction, or clears sorting with `null`. */
  setSort(
    columnId: string | null,
    direction: DataTableSortDirection = "asc",
  ): void {
    if (columnId === null) {
      if (this.#sortState === null) return;
      this.#sortState = null;
    } else {
      const col = this.#columns.find((c) => c.id === columnId);
      if (!col || !col.sortable) return;
      this.#sortState = { columnId, direction };
    }
    this.#recompute();
    this.#emit("sort");
  }

  /** Cycles sort state on `columnId`: unsorted -> `asc` -> `desc` -> unsorted. */
  toggleSort(columnId: string): void {
    const col = this.#columns.find((c) => c.id === columnId);
    if (!col || !col.sortable) return;
    if (!this.#sortState || this.#sortState.columnId !== columnId) {
      this.setSort(columnId, "asc");
    } else if (this.#sortState.direction === "asc") {
      this.setSort(columnId, "desc");
    } else {
      this.setSort(null);
    }
  }

  /** Sets the case-insensitive substring filter applied across all columns. */
  setFilter(query: string): void {
    const next = query.trim().toLowerCase();
    if (this.#filter === next) return;
    this.#filter = next;
    this.#recompute();
    this.#emit("filter");
  }

  /** Resizes `columnId` clamped to its `minWidth`. */
  resizeColumn(columnId: string, width: number): void {
    const col = this.#columns.find((c) => c.id === columnId);
    if (!col) return;
    const clamped = Math.max(
      col.minWidth,
      requireFinite("DataTableWidget", "width", width),
    );
    if (clamped === col.width) return;
    col.width = clamped;
    this.#emit("columns");
  }

  /** Returns the current filtered and sorted rows. */
  getProcessedRows(): readonly T[] {
    return this.#processed;
  }

  /** Computes the virtualized window of rows visible in `[scrollTop, scrollTop + viewportHeight]`. */
  getVisibleRows(
    scrollTop: number,
    viewportHeight: number,
  ): DataTableVisibleSlice<T> {
    const totalHeight = this.#processed.length * this.#rowHeight;
    if (this.#processed.length === 0) {
      return { startIndex: 0, endIndex: 0, totalHeight: 0, rows: [] };
    }
    const clampedTop = Math.max(0, scrollTop);
    const startIndex = Math.min(
      this.#processed.length - 1,
      Math.floor(clampedTop / this.#rowHeight),
    );
    const count = Math.max(1, Math.ceil(viewportHeight / this.#rowHeight) + 1);
    const endIndex = Math.min(this.#processed.length, startIndex + count);
    return {
      startIndex,
      endIndex,
      totalHeight,
      rows: this.#processed.slice(startIndex, endIndex),
    };
  }

  /** Selects a single row (or toggles membership when `additive` is true). */
  selectRow(rowId: string, additive = false): void {
    const exists = this.#rows.some((r) => this.#getRowId(r) === rowId);
    if (!exists) return;
    this.#focusedRowId = rowId;
    if (additive) {
      if (this.#selectedIds.has(rowId)) {
        this.#selectedIds.delete(rowId);
      } else {
        this.#selectedIds.add(rowId);
      }
    } else {
      this.#selectedIds.clear();
      this.#selectedIds.add(rowId);
    }
    this.#emit("selection");
  }

  /** Selects all processed rows inclusively between `fromRowId` and `toRowId`. */
  selectRange(fromRowId: string, toRowId: string): void {
    const a = this.#processed.findIndex((r) => this.#getRowId(r) === fromRowId);
    const b = this.#processed.findIndex((r) => this.#getRowId(r) === toRowId);
    if (a === -1 || b === -1) return;
    this.#focusedRowId = toRowId;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    this.#selectedIds.clear();
    for (let i = lo; i <= hi; i++) {
      this.#selectedIds.add(this.#getRowId(this.#processed[i]));
    }
    this.#emit("selection");
  }

  /** Selects all currently filtered rows. */
  selectAll(): void {
    this.#selectedIds.clear();
    for (const row of this.#processed) {
      this.#selectedIds.add(this.#getRowId(row));
    }
    this.#emit("selection");
  }

  /** Clears all row selections. */
  clearSelection(): void {
    if (this.#selectedIds.size === 0) return;
    this.#selectedIds.clear();
    this.#emit("selection");
  }

  public override measureIntrinsic(out: Vector2): void {
    const width = this.#columns.reduce((acc, c) => acc + c.width, 0);
    const height = this.#rowHeight * (Math.min(10, this.#processed.length) + 1);
    out.set(Math.max(160, width), Math.max(64, height));
  }

  #recompute(): void {
    let list = [...this.#rows];
    if (this.#filter.length > 0) {
      const q = this.#filter;
      list = list.filter((row) =>
        this.#columns.some((col) =>
          String(this.#getCellValue(row, col.id)).toLowerCase().includes(q),
        ),
      );
    }
    if (this.#sortState) {
      const { columnId, direction } = this.#sortState;
      const sign = direction === "asc" ? 1 : -1;
      list.sort(
        (a, b) =>
          compareCells(
            this.#getCellValue(a, columnId),
            this.#getCellValue(b, columnId),
          ) * sign,
      );
    }
    this.#processed = list;
  }

  #emit(reason: DataTableChangeReason): void {
    this.notifyContentChange();
    const event: DataTableChangeEvent = {
      reason,
      totalRowCount: this.#rows.length,
      filteredRowCount: this.#processed.length,
      selectedRowIds: this.selectedRowIds,
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
