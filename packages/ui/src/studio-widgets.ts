/**
 * Studio workbench widgets for `@fourjs/ui`:
 * - {@link Toolbar}: horizontal or vertical tool palette (`role="toolbar"`) with action buttons, stateful toggles, exclusive tool groups, and roving keyboard navigation
 * - {@link ToastHost}: deterministic timed notification queue (`role="status"`, `aria-live="polite"`) with FIFO eviction, pause control, and action callbacks
 * - {@link AssetGrid}: virtualized 2D thumbnail/asset browser (`role="grid"`) with category/query filtering, multi-selection, and 2D arrow-key navigation
 */

import type { SceneKeyEvent } from "@fourjs/input";
import { isActivationKey } from "./button.js";
import { requireFinite } from "./numbers.js";
import {
  UIWidget,
  type UIWidgetOptions,
  type WidgetActivationSource,
  type WidgetAccessibilityItem,
} from "./widget.js";

/** Orientation of a {@link Toolbar}. */
export type ToolbarOrientation = "horizontal" | "vertical";

/** Item state inside a {@link Toolbar}. */
export interface ToolbarItem {
  /** Unique item identifier. */
  readonly id: string;
  /** Visible item label or accessible name. */
  label: string;
  /** Optional keyboard shortcut hint (e.g. `"W"`). */
  shortcut?: string;
  /** Optional exclusive radio group name (e.g. `"gizmo"`). */
  group?: string;
  /** Whether this item toggles its `pressed` state on activation. */
  toggle: boolean;
  /** Whether this toggle/group item is currently pressed/active. */
  pressed: boolean;
  /** Whether this item is disabled and skipped during keyboard traversal. */
  disabled: boolean;
  /** Whether this entry is a visual separator rather than an actionable item. */
  separator: boolean;
}

/** Input descriptor for creating a {@link ToolbarItem}. */
export interface ToolbarItemInit {
  /** Unique item identifier. */
  readonly id: string;
  /** Visible item label. */
  readonly label: string;
  /** Optional keyboard shortcut hint. */
  readonly shortcut?: string;
  /** Optional exclusive tool group name. */
  readonly group?: string;
  /** Whether this item behaves as a stateful toggle button. Default `false`. */
  readonly toggle?: boolean;
  /** Initial pressed state. Default `false`. */
  readonly pressed?: boolean;
  /** Initial disabled flag. Default `false`. */
  readonly disabled?: boolean;
  /** Whether this entry is a visual separator. Default `false`. */
  readonly separator?: boolean;
}

/** Event payload emitted when a {@link Toolbar} item is activated. */
export interface ToolbarActivateEvent {
  /** Identifier of the activated item. */
  readonly itemId: string;
  /** Snapshot of the activated item after any toggle/group state update. */
  readonly item: ToolbarItem;
  /** Current pressed state of the activated item. */
  readonly pressed: boolean;
}

/** Configuration options for {@link Toolbar}. */
export interface ToolbarOptions extends UIWidgetOptions {
  /** Axis orientation (`"horizontal"` or `"vertical"`). Default `"horizontal"`. */
  readonly orientation?: ToolbarOrientation;
  /** Initial toolbar items. */
  readonly items?: readonly ToolbarItemInit[];
  /** Optional callback invoked when an item is activated. */
  readonly onActivate?: (event: ToolbarActivateEvent) => void;
}

function normalizeToolbarItem(init: ToolbarItemInit): ToolbarItem {
  return {
    id: init.id,
    label: init.label,
    ...(init.shortcut !== undefined && { shortcut: init.shortcut }),
    ...(init.group !== undefined && { group: init.group }),
    toggle: Boolean(init.toggle),
    pressed: Boolean(init.pressed),
    disabled: Boolean(init.disabled),
    separator: Boolean(init.separator),
  };
}

/**
 * Roving-focus tool palette supporting action buttons, stateful toggles, and
 * mutually exclusive tool groups (such as scene gizmo modes).
 */
export class Toolbar extends UIWidget {
  readonly orientation: ToolbarOrientation;
  readonly #onActivate?: (event: ToolbarActivateEvent) => void;
  #items: ToolbarItem[] = [];
  #focusedIndex = -1;

  constructor(options: ToolbarOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "toolbar",
        label: "Toolbar",
        ...options.accessibility,
      },
    });
    this.orientation = options.orientation ?? "horizontal";
    this.#onActivate = options.onActivate;
    this.setItems(options.items ?? []);
    this.addSubscription(this.on("keydown", (event) => this.#onKeyDown(event)));
  }

  /** Readonly snapshot of current toolbar items. */
  get items(): readonly ToolbarItem[] {
    return this.#items.map((item) => ({ ...item }));
  }

  /** Identifier of the currently focused interactive item, or `null` if none. */
  get focusedItemId(): string | null {
    return this.#items[this.#focusedIndex]?.id ?? null;
  }

  override get accessibilityItems(): readonly WidgetAccessibilityItem[] {
    return this.#items.map((item, index) => ({
      key: item.id,
      role: item.separator ? "separator" : "button",
      label: item.label,
      active: index === this.#focusedIndex,
      disabled: item.disabled,
      pressed:
        !item.separator && (item.toggle || item.group !== undefined)
          ? item.pressed
          : undefined,
    }));
  }

  /** Replaces all toolbar items and focuses the first enabled interactive item. */
  setItems(items: readonly ToolbarItemInit[]): void {
    const ids = new Set<string>();
    const pressedGroups = new Set<string>();
    this.#items = items.map((init) => {
      const item = normalizeToolbarItem(init);
      if (ids.has(item.id))
        throw new RangeError(`Toolbar: duplicate item ID "${item.id}".`);
      ids.add(item.id);
      if (item.pressed && item.group) {
        item.pressed = !pressedGroups.has(item.group);
        pressedGroups.add(item.group);
      }
      return item;
    });
    this.#focusedIndex = this.#findFirstInteractive();
    this.notifyContentChange();
  }

  /** Returns whether `itemId` is currently pressed. */
  isPressed(itemId: string): boolean {
    return this.#items.find((item) => item.id === itemId)?.pressed ?? false;
  }

  /** Returns the currently pressed item id within an exclusive `group`, or `null`. */
  getGroupValue(group: string): string | null {
    return (
      this.#items.find((item) => item.group === group && item.pressed)?.id ??
      null
    );
  }

  /** Sets the pressed state for `itemId` (updating sibling states when grouped). */
  setPressed(itemId: string, pressed: boolean): boolean {
    const target = this.#items.find((item) => item.id === itemId);
    if (!target || target.separator) return false;
    this.#updatePressed(target, pressed);
    this.notifyContentChange();
    return true;
  }

  #updatePressed(target: ToolbarItem, pressed: boolean): void {
    if (target.group && pressed) {
      for (const item of this.#items) {
        if (item.group === target.group) item.pressed = item.id === target.id;
      }
    } else {
      target.pressed = pressed;
    }
  }

  /** Enables or disables an individual toolbar item by id. */
  setItemDisabled(itemId: string, disabled: boolean): boolean {
    const target = this.#items.find((item) => item.id === itemId);
    if (!target) return false;
    target.disabled = disabled;
    if (!this.#isInteractive(this.#items[this.#focusedIndex])) {
      this.#focusedIndex = this.#findFirstInteractive();
    }
    this.notifyContentChange();
    return true;
  }

  /** Activates `itemId`, updating toggle/group state and notifying listeners. */
  activate(
    itemId: string,
    source: WidgetActivationSource = "programmatic",
  ): boolean {
    if (this.disabled || !this.enabled || this.disposed) return false;
    const index = this.#items.findIndex((item) => item.id === itemId);
    const target = index >= 0 ? this.#items[index] : undefined;
    if (!target || target.disabled || target.separator) return false;
    this.#focusedIndex = index;
    if (target.group) {
      this.#updatePressed(target, true);
    } else if (target.toggle) {
      target.pressed = !target.pressed;
    }
    this.notifyContentChange();
    this.#onActivate?.({
      itemId: target.id,
      item: { ...target },
      pressed: target.pressed,
    });
    if (this.disposed) return true;
    this.emit("uiactivate", { widget: this, source, pointerEvent: null });
    return true;
  }

  #isInteractive(item: ToolbarItem | undefined): boolean {
    return Boolean(item && !item.disabled && !item.separator);
  }

  #findFirstInteractive(): number {
    return this.#items.findIndex((item) => this.#isInteractive(item));
  }

  #findLastInteractive(): number {
    for (let i = this.#items.length - 1; i >= 0; i--) {
      if (this.#isInteractive(this.#items[i])) return i;
    }
    return -1;
  }

  #stepFocus(delta: 1 | -1): void {
    const len = this.#items.length;
    if (len === 0) return;
    const start = this.#focusedIndex >= 0 ? this.#focusedIndex : 0;
    for (let offset = 1; offset <= len; offset++) {
      const idx = (start + delta * offset + len) % len;
      if (this.#isInteractive(this.#items[idx])) {
        this.#focusedIndex = idx;
        return;
      }
    }
  }

  #onKeyDown(event: SceneKeyEvent): void {
    if (
      event.target !== this ||
      event.defaultPrevented ||
      this.disabled ||
      !this.enabled ||
      this.#items.length === 0
    ) {
      return;
    }
    const nextKey =
      this.orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
    const prevKey = this.orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";
    const previousIndex = this.#focusedIndex;
    if (event.key === nextKey) {
      this.#stepFocus(1);
      event.preventDefault();
    } else if (event.key === prevKey) {
      this.#stepFocus(-1);
      event.preventDefault();
    } else if (event.key === "Home") {
      this.#focusedIndex = this.#findFirstInteractive();
      event.preventDefault();
    } else if (event.key === "End") {
      this.#focusedIndex = this.#findLastInteractive();
      event.preventDefault();
    } else if (isActivationKey(event)) {
      const focused = this.focusedItemId;
      if (focused) {
        this.activate(focused, "keyboard");
        event.preventDefault();
      }
      return;
    }
    if (previousIndex !== this.#focusedIndex) this.notifyContentChange();
  }
}

/** Severity level of a {@link ToastItem}. */
export type ToastTone = "info" | "success" | "warning" | "error";

/** Reason why a {@link ToastItem} was dismissed. */
export type ToastDismissReason = "timeout" | "manual" | "evicted" | "clear";

/** Event payload emitted when a {@link ToastItem} is dismissed. */
export interface ToastDismissEvent {
  /** Identifier of the dismissed toast. */
  readonly id: string;
  /** Dismissal cause. */
  readonly reason: ToastDismissReason;
}

/** Event payload emitted when a {@link ToastItem} inline action is triggered. */
export interface ToastActionEvent {
  /** Identifier of the toast whose action was invoked. */
  readonly id: string;
  /** Snapshot of the toast item. */
  readonly toast: ToastItem;
}

/** Active notification item managed by {@link ToastHost}. */
export interface ToastItem {
  /** Unique notification identifier. */
  readonly id: string;
  /** Human-readable toast message. */
  readonly message: string;
  /** Visual and semantic severity tone. */
  readonly tone: ToastTone;
  /** Optional inline action button label (e.g. `"Undo"`). */
  readonly actionLabel?: string;
  /** Initial lifetime in seconds (`0` means persistent until manually dismissed). */
  readonly duration: number;
  /** Remaining lifetime in seconds (`Infinity` when persistent). */
  remaining: number;
}

/** Input payload for {@link ToastHost.push}. */
export interface ToastPushOptions {
  /** Optional caller-supplied identifier; auto-generated when omitted. */
  readonly id?: string;
  /** Human-readable notification text. */
  readonly message: string;
  /** Severity tone. Default `"info"`. */
  readonly tone?: ToastTone;
  /** Optional inline action label. */
  readonly actionLabel?: string;
  /** Lifetime in seconds (`0` for persistent). Defaults to `ToastHost`'s `defaultDuration`. */
  readonly duration?: number;
}

/** Configuration options for {@link ToastHost}. */
export interface ToastHostOptions extends UIWidgetOptions {
  /** Maximum simultaneous visible toasts before FIFO eviction. Default `5`. */
  readonly maxVisible?: number;
  /** Default auto-dismiss duration in seconds (§7a). Default `4`. */
  readonly defaultDuration?: number;
  /** Optional callback invoked whenever a toast is dismissed. */
  readonly onDismiss?: (event: ToastDismissEvent) => void;
  /** Optional callback invoked whenever a toast action button is triggered. */
  readonly onAction?: (event: ToastActionEvent) => void;
}

/**
 * Deterministic notification toast queue (`role="status"`). Time advances only
 * through explicit {@link advance} calls (seconds, §7a & §33) so simulations and
 * tests never depend on wall-clock timers.
 */
export class ToastHost extends UIWidget {
  readonly maxVisible: number;
  readonly defaultDuration: number;
  readonly #onDismiss?: (event: ToastDismissEvent) => void;
  readonly #onAction?: (event: ToastActionEvent) => void;
  #toasts: ToastItem[] = [];
  #paused = false;
  #nextId = 1;

  constructor(options: ToastHostOptions = {}) {
    super({
      ...options,
      accessibility: {
        role: "status",
        label: "Notifications",
        ...options.accessibility,
      },
    });
    this.maxVisible = Math.max(
      1,
      Math.floor(
        requireFinite("ToastHost", "maxVisible", options.maxVisible ?? 5),
      ),
    );
    this.defaultDuration = Math.max(
      0,
      requireFinite(
        "ToastHost",
        "defaultDuration",
        options.defaultDuration ?? 4,
      ),
    );
    this.#onDismiss = options.onDismiss;
    this.#onAction = options.onAction;
  }

  /** Readonly snapshot of currently visible toasts in insertion order. */
  get toasts(): readonly ToastItem[] {
    return this.#toasts.map((toast) => ({ ...toast }));
  }

  /** Whether automatic countdown timers are currently paused. */
  get paused(): boolean {
    return this.#paused;
  }

  /** Pauses or resumes toast countdown timers (e.g. on pointer hover). */
  setPaused(paused: boolean): void {
    const next = Boolean(paused);
    if (this.#paused === next) return;
    this.#paused = next;
    this.notifyContentChange();
  }

  /** Enqueues a toast, evicts the oldest if full, and rejects duplicate IDs. */
  push(options: ToastPushOptions): string {
    const duration = Math.max(
      0,
      requireFinite(
        "ToastHost",
        "duration",
        options.duration ?? this.defaultDuration,
      ),
    );
    let id = options.id;
    if (id !== undefined && this.#toasts.some((toast) => toast.id === id)) {
      throw new RangeError(`ToastHost: duplicate toast id "${id}".`);
    }
    if (id === undefined) {
      do {
        id = `toast-${this.#nextId++}`;
      } while (this.#toasts.some((toast) => toast.id === id));
    }
    const toast: ToastItem = {
      id,
      message: options.message,
      tone: options.tone ?? "info",
      ...(options.actionLabel !== undefined && {
        actionLabel: options.actionLabel,
      }),
      duration,
      remaining: duration === 0 ? Infinity : duration,
    };
    this.#toasts.push(toast);
    const evicted = this.#toasts.splice(
      0,
      this.#toasts.length - this.maxVisible,
    );
    this.notifyContentChange();
    for (const removed of evicted) {
      this.#onDismiss?.({ id: removed.id, reason: "evicted" });
    }
    return id;
  }

  /** Advances toast countdowns by `deltaSeconds` and dismisses expired entries. */
  advance(deltaSeconds: number): void {
    if (this.#paused || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
      return;
    }
    const kept: ToastItem[] = [];
    const expired: ToastItem[] = [];
    let advanced = false;
    for (const toast of this.#toasts) {
      if (!Number.isFinite(toast.remaining)) {
        kept.push(toast);
        continue;
      }
      advanced = true;
      toast.remaining -= deltaSeconds;
      if (toast.remaining <= 0) {
        expired.push(toast);
      } else {
        kept.push(toast);
      }
    }
    if (!advanced) return;
    this.#toasts = kept;
    this.notifyContentChange();
    for (const toast of expired) {
      this.#onDismiss?.({ id: toast.id, reason: "timeout" });
    }
  }

  /** Triggers the inline action on toast `id` and notifies listeners. */
  triggerAction(
    id: string,
    source: WidgetActivationSource = "programmatic",
  ): boolean {
    if (this.disabled || !this.enabled || this.disposed) return false;
    const toast = this.#toasts.find((t) => t.id === id);
    if (!toast || !toast.actionLabel) return false;
    this.#onAction?.({ id: toast.id, toast: { ...toast } });
    if (this.disposed) return true;
    this.emit("uiactivate", { widget: this, source, pointerEvent: null });
    return true;
  }

  /** Manually dismisses toast `id`. Returns `true` if found and removed. */
  dismiss(id: string): boolean {
    const index = this.#toasts.findIndex((t) => t.id === id);
    if (index < 0) return false;
    const [removed] = this.#toasts.splice(index, 1);
    this.notifyContentChange();
    if (removed) {
      this.#onDismiss?.({ id: removed.id, reason: "manual" });
    }
    return true;
  }

  /** Clears all active toasts and returns how many were dismissed. */
  clear(): number {
    const count = this.#toasts.length;
    if (count === 0) return 0;
    const removed = this.#toasts;
    this.#toasts = [];
    this.notifyContentChange();
    for (const toast of removed) {
      this.#onDismiss?.({ id: toast.id, reason: "clear" });
    }
    return count;
  }
}

/** Asset entry displayed in an {@link AssetGrid}. */
export interface AssetGridItem {
  /** Unique asset identifier. */
  readonly id: string;
  /** Display filename or title. */
  readonly name: string;
  /** Category bucket (e.g. `"model"`, `"texture"`, `"material"`, `"script"`). */
  readonly category: string;
  /** Optional searchable tags. */
  readonly tags?: readonly string[];
}

/** Visible virtualized slice returned by {@link AssetGrid.visibleRange}. */
export interface AssetGridVisibleRange {
  /** First visible row index (inclusive). */
  readonly startRow: number;
  /** Last visible row index (inclusive, or `-1` when empty). */
  readonly endRow: number;
  /** Total row count across all filtered items. */
  readonly totalRows: number;
  /** Filtered items occupying `[startRow, endRow]`. */
  readonly items: readonly AssetGridItem[];
}

/** Event payload emitted when an {@link AssetGrid} item is activated. */
export interface AssetGridActivateEvent {
  /** Activated asset item. */
  readonly item: AssetGridItem;
  /** Filtered index of the activated item. */
  readonly index: number;
}

/** Configuration options for {@link AssetGrid}. */
export interface AssetGridOptions extends UIWidgetOptions {
  /** Initial asset catalog. */
  readonly items?: readonly AssetGridItem[];
  /** Number of columns in the grid. Default `4`. */
  readonly columns?: number;
  /** Height of one grid row in UI units. Default `96`. */
  readonly rowHeight?: number;
  /** Viewport height in UI units for virtualization windowing. Default `320`. */
  readonly viewportHeight?: number;
  /** Whether multiple items may be selected simultaneously. Default `false`. */
  readonly multiSelect?: boolean;
  /** Optional callback invoked when a focused asset is activated. */
  readonly onActivate?: (event: AssetGridActivateEvent) => void;
}

/**
 * Virtualized 2D asset browser grid (`role="grid"`) with category/text filtering,
 * single or multi-selection, and 2D keyboard navigation.
 */
export class AssetGrid extends UIWidget {
  readonly rowHeight: number;
  readonly viewportHeight: number;
  readonly multiSelect: boolean;
  readonly #onActivate?: (event: AssetGridActivateEvent) => void;
  #columns: number;
  #scrollTop = 0;
  #allItems: AssetGridItem[] = [];
  #filtered: AssetGridItem[] = [];
  #category: string | null = null;
  #query = "";
  #focusedIndex = -1;
  #selection = new Set<string>();

  constructor(options: AssetGridOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "grid",
        label: "Assets",
        ...options.accessibility,
      },
    });
    this.#columns = Math.max(
      1,
      Math.floor(requireFinite("AssetGrid", "columns", options.columns ?? 4)),
    );
    this.rowHeight = Math.max(
      1,
      requireFinite("AssetGrid", "rowHeight", options.rowHeight ?? 96),
    );
    this.viewportHeight = Math.max(
      1,
      requireFinite(
        "AssetGrid",
        "viewportHeight",
        options.viewportHeight ?? 320,
      ),
    );
    this.multiSelect = Boolean(options.multiSelect);
    this.#onActivate = options.onActivate;
    this.setItems(options.items ?? []);
    this.addSubscription(this.on("keydown", (event) => this.#onKeyDown(event)));
  }

  /** Number of columns per grid row. */
  get columns(): number {
    return this.#columns;
  }

  /** Current filtered asset list. */
  get filteredItems(): readonly AssetGridItem[] {
    return this.#filtered;
  }

  /** Currently focused index inside {@link filteredItems}, or `-1` when empty. */
  get focusedIndex(): number {
    return this.#focusedIndex;
  }

  /** Selected asset identifiers in filtered catalog order. */
  get selectedIds(): string[] {
    return this.#filtered
      .filter((item) => this.#selection.has(item.id))
      .map((item) => item.id);
  }

  override get accessibilityItems(): readonly WidgetAccessibilityItem[] {
    const { startRow, endRow, items } = this.visibleRange();
    const rows: WidgetAccessibilityItem[] = [];
    for (let row = startRow; row <= endRow; row++) {
      const start = (row - startRow) * this.#columns;
      const children = items
        .slice(start, start + this.#columns)
        .map((item, column) => ({
          key: item.id,
          role: "gridcell",
          label: item.name,
          active: row * this.#columns + column === this.#focusedIndex,
          selected: this.#selection.has(item.id),
          columnIndex: column + 1,
        }));
      rows.push({
        key: String(row),
        role: "row",
        label: "",
        rowIndex: row + 1,
        children,
      });
    }
    return rows;
  }

  /** Updates column count (minimum 1). */
  setColumns(columns: number): void {
    this.#columns = Math.max(
      1,
      Math.floor(requireFinite("AssetGrid", "columns", columns)),
    );
    this.#clampScrollToRows();
    this.notifyContentChange();
  }

  /** Sets the vertical scroll offset in UI units (clamped to `>= 0`). */
  setScrollTop(scrollTop: number): void {
    const next = Math.max(
      0,
      requireFinite("AssetGrid", "scrollTop", scrollTop),
    );
    if (next === this.#scrollTop) return;
    this.#scrollTop = next;
    this.notifyContentChange();
  }

  /** Replaces the backing asset list and reapplies active filters. */
  setItems(items: readonly AssetGridItem[]): void {
    this.#allItems = items.map((item) => ({
      ...item,
      ...(item.tags && { tags: [...item.tags] }),
    }));
    if (this.#selection.size > 0) {
      const catalogIds = new Set(items.map((item) => item.id));
      for (const id of this.#selection) {
        if (!catalogIds.has(id)) this.#selection.delete(id);
      }
    }
    this.#applyFilters();
  }

  /** Filters items by exact category (or clears category filter when `null`). */
  setCategory(category: string | null): void {
    this.#category = category;
    this.#applyFilters();
  }

  /** Filters items by case-insensitive substring match against `name` or `tags`. */
  setQuery(query: string): void {
    this.#query = query.trim().toLowerCase();
    this.#applyFilters();
  }

  /** Replaces selection with a single item id. */
  select(id: string): void {
    this.#selection.clear();
    if (this.#filtered.some((item) => item.id === id)) {
      this.#selection.add(id);
    }
    this.notifyContentChange();
  }

  /** Toggles selection of `id` (behaves like {@link select} when `multiSelect` is false). */
  toggleSelect(id: string): void {
    if (!this.multiSelect) {
      this.select(id);
      return;
    }
    if (this.#selection.has(id)) this.#selection.delete(id);
    else if (this.#filtered.some((item) => item.id === id)) {
      this.#selection.add(id);
    }
    this.notifyContentChange();
  }

  /** Clears all selected items. */
  clearSelection(): void {
    if (this.#selection.size === 0) return;
    this.#selection.clear();
    this.notifyContentChange();
  }

  /** Computes the visible virtualized row range and slice of filtered items. */
  visibleRange(): AssetGridVisibleRange {
    const count = this.#filtered.length;
    if (count === 0) {
      return { startRow: 0, endRow: -1, totalRows: 0, items: [] };
    }
    const totalRows = Math.ceil(count / this.#columns);
    const startRow = Math.min(
      totalRows - 1,
      Math.floor(this.#scrollTop / this.rowHeight),
    );
    const visibleRows = Math.ceil(this.viewportHeight / this.rowHeight) + 1;
    const endRow = Math.min(totalRows - 1, startRow + visibleRows - 1);
    const startIdx = startRow * this.#columns;
    const endIdx = Math.min(count, (endRow + 1) * this.#columns);
    return {
      startRow,
      endRow,
      totalRows,
      items: this.#filtered.slice(startIdx, endIdx),
    };
  }

  /** Activates the currently focused item and notifies listeners. */
  activateFocused(source: WidgetActivationSource = "programmatic"): boolean {
    const item = this.#filtered[this.#focusedIndex];
    if (!item || this.disabled || !this.enabled || this.disposed) return false;
    this.#onActivate?.({ item, index: this.#focusedIndex });
    if (this.disposed) return true;
    this.emit("uiactivate", { widget: this, source, pointerEvent: null });
    return true;
  }

  #applyFilters(): void {
    const focusedId = this.#filtered[this.#focusedIndex]?.id;
    this.#filtered = this.#allItems.filter((item) => {
      if (this.#category !== null && item.category !== this.#category) {
        return false;
      }
      if (this.#query.length > 0) {
        const inName = item.name.toLowerCase().includes(this.#query);
        const inTags = Boolean(
          item.tags?.some((tag) => tag.toLowerCase().includes(this.#query)),
        );
        if (!inName && !inTags) return false;
      }
      return true;
    });
    const focusedIndex = this.#filtered.findIndex(
      (item) => item.id === focusedId,
    );
    this.#focusedIndex =
      this.#filtered.length === 0 ? -1 : Math.max(0, focusedIndex);
    this.#clampScrollToRows();
    this.notifyContentChange();
  }

  #clampScrollToRows(): void {
    const rows = Math.ceil(this.#filtered.length / this.#columns);
    const maxScroll = Math.max(0, rows * this.rowHeight - this.viewportHeight);
    this.#scrollTop = Math.min(this.#scrollTop, maxScroll);
  }

  #onKeyDown(event: SceneKeyEvent): void {
    if (
      event.target !== this ||
      event.defaultPrevented ||
      this.disabled ||
      !this.enabled ||
      this.#filtered.length === 0
    ) {
      return;
    }
    const last = this.#filtered.length - 1;
    let next = this.#focusedIndex;
    if (event.key === "ArrowRight") next = Math.min(last, next + 1);
    else if (event.key === "ArrowLeft") next = Math.max(0, next - 1);
    else if (event.key === "ArrowDown") {
      next = Math.min(last, next + this.#columns);
    } else if (event.key === "ArrowUp") {
      if (next >= this.#columns) next -= this.#columns;
    } else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else if (event.key === "Enter" && isActivationKey(event)) {
      this.activateFocused("keyboard");
      event.preventDefault();
      return;
    } else {
      return;
    }
    this.#focusedIndex = next;
    const item = this.#filtered[next];
    if (item && event.modifiers?.shift && this.multiSelect) {
      this.#selection.add(item.id);
    }
    const rowTop = Math.floor(next / this.#columns) * this.rowHeight;
    const rowBottom = rowTop + this.rowHeight;
    if (rowTop < this.#scrollTop) {
      this.#scrollTop = rowTop;
    } else if (rowBottom > this.#scrollTop + this.viewportHeight) {
      this.#scrollTop = Math.min(rowTop, rowBottom - this.viewportHeight);
    }
    this.notifyContentChange();
    event.preventDefault();
  }
}
