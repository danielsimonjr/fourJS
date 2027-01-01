/**
 * Application chrome widgets for `@fourjs/ui`:
 * - {@link MenuBar}: top-level application menu bar with dropdown keyboard traversal and WAI-ARIA `menubar` semantics
 * - {@link StatusBar}: left/center/right aligned status slot bar with tone levels and clickable actions
 * - {@link BreadcrumbBar}: scene/asset path breadcrumb bar with smart middle-ellipsis collapsing and keyboard navigation
 */

import type { SceneKeyEvent } from "@fourjs/input";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Item inside a top-level {@link MenuBar} dropdown menu. */
export interface MenuBarItem {
  /** Unique item identifier within its parent menu. */
  readonly id: string;
  /** Visible item label. */
  label: string;
  /** Optional keyboard shortcut hint (e.g. `"Ctrl+S"`). */
  shortcut?: string;
  /** Whether the item is disabled and skipped during keyboard navigation. */
  disabled: boolean;
  /** Whether this entry is a visual separator rather than an actionable item. */
  separator: boolean;
}

/** Input descriptor for creating a {@link MenuBarItem}. */
export interface MenuBarItemInit {
  /** Unique item identifier within its parent menu. */
  readonly id: string;
  /** Visible item label. */
  readonly label: string;
  /** Optional keyboard shortcut hint. */
  readonly shortcut?: string;
  /** Initial disabled flag. Default `false`. */
  readonly disabled?: boolean;
  /** Whether this entry is a separator. Default `false`. */
  readonly separator?: boolean;
}

/** Top-level menu definition managed by {@link MenuBar}. */
export interface MenuBarMenu {
  /** Unique menu identifier. */
  readonly id: string;
  /** Visible menu trigger label. */
  label: string;
  /** Whether this top-level menu is disabled. */
  disabled: boolean;
  /** Ordered dropdown items inside this menu. */
  readonly items: MenuBarItem[];
}

/** Input descriptor for creating a {@link MenuBarMenu}. */
export interface MenuBarMenuInit {
  /** Unique menu identifier. */
  readonly id: string;
  /** Visible menu trigger label. */
  readonly label: string;
  /** Whether the top-level menu is disabled. Default `false`. */
  readonly disabled?: boolean;
  /** Dropdown items inside this menu. */
  readonly items: readonly MenuBarItemInit[];
}

/** Event payload emitted when a {@link MenuBar} item is triggered. */
export interface MenuBarActionEvent {
  /** Identifier of the parent menu. */
  readonly menuId: string;
  /** Identifier of the activated item. */
  readonly itemId: string;
  /** Snapshot of the activated item. */
  readonly item: MenuBarItem;
}

/** Construction options for {@link MenuBar}. */
export interface MenuBarOptions extends UIWidgetOptions {
  /** Initial top-level menus. */
  readonly menus?: readonly MenuBarMenuInit[];
  /** Optional callback invoked when a dropdown item is triggered. */
  readonly onAction?: (event: MenuBarActionEvent) => void;
}

/**
 * Retained-mode application menu bar supporting top-level menu focus, dropdown
 * open/close state, disabled/separator skipping, and WAI-ARIA `menubar` navigation.
 */
export class MenuBar extends UIWidget {
  readonly #menus: MenuBarMenu[] = [];
  readonly #onAction?: (event: MenuBarActionEvent) => void;
  #focusedMenuIndex = -1;
  #openMenuId: string | null = null;
  #activeItemIndex = -1;

  constructor(options: MenuBarOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "menubar",
        label: "Application menu",
        ...options.accessibility,
      },
    });
    this.#onAction = options.onAction;
    if (options.menus) {
      this.setMenus(options.menus);
    }
    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Ordered top-level menus in the menu bar. */
  get menus(): readonly MenuBarMenu[] {
    return this.#menus;
  }

  /** Identifier of the currently open dropdown menu, or `null` when closed. */
  get openMenuId(): string | null {
    return this.#openMenuId;
  }

  /** Index of the focused top-level menu, or `-1` when none is enabled. */
  get focusedMenuIndex(): number {
    return this.#focusedMenuIndex;
  }

  /** Index of the highlighted item inside the open dropdown, or `-1`. */
  get activeItemIndex(): number {
    return this.#activeItemIndex;
  }

  /** Currently highlighted item inside the open dropdown, or `null`. */
  get activeItem(): MenuBarItem | null {
    const menu = this.#currentOpenMenu();
    if (!menu || this.#activeItemIndex < 0) return null;
    return menu.items[this.#activeItemIndex] ?? null;
  }

  /** Replaces all top-level menus and resets open/focus state. */
  setMenus(menus: readonly MenuBarMenuInit[]): void {
    this.#menus.length = 0;
    for (const m of menus) {
      this.#menus.push({
        id: m.id,
        label: m.label,
        disabled: m.disabled ?? false,
        items: m.items.map((item) => ({
          id: item.id,
          label: item.label,
          ...(item.shortcut !== undefined ? { shortcut: item.shortcut } : {}),
          disabled: item.disabled ?? false,
          separator: item.separator ?? false,
        })),
      });
    }
    this.#openMenuId = null;
    this.#activeItemIndex = -1;
    this.#focusedMenuIndex = this.#menus.findIndex((m) => !m.disabled);
    this.notifyContentChange();
  }

  /** Opens the specified top-level menu by id. Returns `false` if missing or disabled. */
  openMenu(menuId: string): boolean {
    const idx = this.#menus.findIndex((m) => m.id === menuId);
    if (idx < 0) return false;
    const menu = this.#menus[idx];
    if (menu.disabled) return false;
    this.#focusedMenuIndex = idx;
    this.#openMenuId = menu.id;
    this.#activeItemIndex = this.#firstActionableIndex(menu);
    this.notifyContentChange();
    return true;
  }

  /** Closes any open dropdown menu. */
  closeMenu(): void {
    if (this.#openMenuId === null) return;
    this.#openMenuId = null;
    this.#activeItemIndex = -1;
    this.notifyContentChange();
  }

  /** Enables or disables a specific dropdown item. Returns `false` if not found. */
  setItemDisabled(menuId: string, itemId: string, disabled: boolean): boolean {
    const menu = this.#menus.find((m) => m.id === menuId);
    if (!menu) return false;
    const item = menu.items.find((i) => i.id === itemId);
    if (!item) return false;
    item.disabled = disabled;
    if (
      this.#openMenuId === menuId &&
      (this.#activeItemIndex < 0 || this.activeItem?.disabled)
    ) {
      this.#activeItemIndex = this.#firstActionableIndex(menu);
    }
    this.notifyContentChange();
    return true;
  }

  /** Programmatically invokes a dropdown item by menu and item id. */
  triggerItem(
    menuId: string,
    itemId: string,
    source: "keyboard" | "programmatic" = "programmatic",
  ): boolean {
    const menu = this.#menus.find((m) => m.id === menuId);
    if (!menu || menu.disabled) return false;
    const item = menu.items.find((i) => i.id === itemId);
    if (!item || item.disabled || item.separator) return false;
    const payload: MenuBarActionEvent = {
      menuId: menu.id,
      itemId: item.id,
      item: { ...item },
    };
    this.closeMenu();
    this.#onAction?.(payload);
    this.emit("uiactivate", {
      widget: this,
      source,
      pointerEvent: null,
    });
    return true;
  }

  #currentOpenMenu(): MenuBarMenu | null {
    if (this.#openMenuId === null) return null;
    return this.#menus.find((m) => m.id === this.#openMenuId) ?? null;
  }

  #firstActionableIndex(menu: MenuBarMenu): number {
    return menu.items.findIndex((item) => !item.disabled && !item.separator);
  }

  #lastActionableIndex(menu: MenuBarMenu): number {
    for (let i = menu.items.length - 1; i >= 0; i--) {
      const item = menu.items[i];
      if (!item.disabled && !item.separator) return i;
    }
    return -1;
  }

  #stepMenu(delta: 1 | -1): void {
    const count = this.#menus.length;
    if (count === 0) return;
    const start = this.#focusedMenuIndex >= 0 ? this.#focusedMenuIndex : 0;
    for (let step = 1; step <= count; step++) {
      const next = (start + delta * step + count) % count;
      const candidate = this.#menus[next];
      if (!candidate.disabled) {
        this.#focusedMenuIndex = next;
        if (this.#openMenuId !== null) {
          this.#openMenuId = candidate.id;
          this.#activeItemIndex = this.#firstActionableIndex(candidate);
        }
        this.notifyContentChange();
        return;
      }
    }
  }

  #stepItem(menu: MenuBarMenu, delta: 1 | -1): void {
    const count = menu.items.length;
    if (count === 0) return;
    const start = this.#activeItemIndex >= 0 ? this.#activeItemIndex : 0;
    for (let step = 1; step <= count; step++) {
      const next = (start + delta * step + count) % count;
      const item = menu.items[next];
      if (!item.disabled && !item.separator) {
        this.#activeItemIndex = next;
        this.notifyContentChange();
        return;
      }
    }
  }

  #handleKey(event: SceneKeyEvent): void {
    if (
      event.target !== this ||
      event.defaultPrevented ||
      this.disabled ||
      !this.enabled
    ) {
      return;
    }
    const openMenu = this.#currentOpenMenu();
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        this.#stepMenu(1);
        return;
      case "ArrowLeft":
        event.preventDefault();
        this.#stepMenu(-1);
        return;
      case "Escape":
        if (openMenu) {
          event.preventDefault();
          this.closeMenu();
        }
        return;
      case "ArrowDown":
        event.preventDefault();
        if (openMenu) {
          this.#stepItem(openMenu, 1);
        } else if (this.#focusedMenuIndex >= 0) {
          this.openMenu(this.#menus[this.#focusedMenuIndex].id);
        }
        return;
      case "ArrowUp":
        if (openMenu) {
          event.preventDefault();
          this.#stepItem(openMenu, -1);
        }
        return;
      case "Home":
        if (openMenu) {
          event.preventDefault();
          this.#activeItemIndex = this.#firstActionableIndex(openMenu);
          this.notifyContentChange();
        }
        return;
      case "End":
        if (openMenu) {
          event.preventDefault();
          this.#activeItemIndex = this.#lastActionableIndex(openMenu);
          this.notifyContentChange();
        }
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        if (openMenu) {
          const item = this.activeItem;
          if (item) this.triggerItem(openMenu.id, item.id, "keyboard");
        } else if (this.#focusedMenuIndex >= 0) {
          this.openMenu(this.#menus[this.#focusedMenuIndex].id);
        }
        return;
      default:
        return;
    }
  }
}

/** Horizontal slot alignment inside a {@link StatusBar}. */
export type StatusBarAlignment = "left" | "center" | "right";

/** Semantic tone for a {@link StatusBarItem}. */
export type StatusBarTone = "neutral" | "info" | "warning" | "error";

/** Status slot entry managed by {@link StatusBar}. */
export interface StatusBarItem {
  /** Unique slot identifier. */
  readonly id: string;
  /** Visible status text. */
  text: string;
  /** Alignment section. */
  align: StatusBarAlignment;
  /** Semantic severity tone. */
  tone: StatusBarTone;
  /** Optional tooltip text. */
  tooltip?: string;
  /** Whether clicking/activating this item triggers callbacks. */
  clickable: boolean;
  /** Whether this slot is currently visible. */
  visible: boolean;
}

/** Input descriptor for creating a {@link StatusBarItem}. */
export interface StatusBarItemInit {
  /** Unique slot identifier. */
  readonly id: string;
  /** Visible status text. */
  readonly text: string;
  /** Alignment section. Default `"left"`. */
  readonly align?: StatusBarAlignment;
  /** Semantic severity tone. Default `"neutral"`. */
  readonly tone?: StatusBarTone;
  /** Optional tooltip text. */
  readonly tooltip?: string;
  /** Whether the slot can be activated. Default `false`. */
  readonly clickable?: boolean;
  /** Initial visibility. Default `true`. */
  readonly visible?: boolean;
}

/** Partial update patch for an existing {@link StatusBarItem}. */
export interface StatusBarItemPatch {
  /** Updated status text. */
  readonly text?: string;
  /** Updated alignment section. */
  readonly align?: StatusBarAlignment;
  /** Updated tone. */
  readonly tone?: StatusBarTone;
  /** Updated tooltip text. */
  readonly tooltip?: string;
  /** Updated clickable flag. */
  readonly clickable?: boolean;
  /** Updated visibility flag. */
  readonly visible?: boolean;
}

/** Construction options for {@link StatusBar}. */
export interface StatusBarOptions extends UIWidgetOptions {
  /** Initial status items. */
  readonly items?: readonly StatusBarItemInit[];
  /** Optional callback invoked when a clickable status item is activated. */
  readonly onActivate?: (itemId: string, item: StatusBarItem) => void;
}

/**
 * Retained-mode application status bar hosting left, center, and right aligned
 * diagnostic/status slots with severity tones and optional click activation.
 */
export class StatusBar extends UIWidget {
  readonly #items: StatusBarItem[] = [];
  readonly #onActivate?: (itemId: string, item: StatusBarItem) => void;

  constructor(options: StatusBarOptions = {}) {
    super({
      ...options,
      accessibility: {
        role: "status",
        label: "Status bar",
        ...options.accessibility,
      },
    });
    this.#onActivate = options.onActivate;
    for (const init of options.items ?? []) {
      this.setItem(init);
    }
  }

  /** All registered status items in insertion order. */
  get items(): readonly StatusBarItem[] {
    return this.#items;
  }

  /** Returns visible items assigned to the given alignment region. */
  itemsByAlignment(align: StatusBarAlignment): readonly StatusBarItem[] {
    return this.#items.filter((item) => item.visible && item.align === align);
  }

  /** Looks up a status item by id. */
  getItem(id: string): StatusBarItem | undefined {
    return this.#items.find((item) => item.id === id);
  }

  /** Inserts or replaces a status item by id. */
  setItem(init: StatusBarItemInit): StatusBarItem {
    const entry: StatusBarItem = {
      id: init.id,
      text: init.text,
      align: init.align ?? "left",
      tone: init.tone ?? "neutral",
      ...(init.tooltip !== undefined ? { tooltip: init.tooltip } : {}),
      clickable: init.clickable ?? false,
      visible: init.visible ?? true,
    };
    const existingIndex = this.#items.findIndex((item) => item.id === init.id);
    if (existingIndex >= 0) {
      this.#items[existingIndex] = entry;
    } else {
      this.#items.push(entry);
    }
    this.notifyContentChange();
    return entry;
  }

  /** Updates fields on an existing status item. Returns `false` if not found. */
  updateItem(id: string, patch: StatusBarItemPatch): boolean {
    const item = this.getItem(id);
    if (!item) return false;
    if (patch.text !== undefined) item.text = patch.text;
    if (patch.align !== undefined) item.align = patch.align;
    if (patch.tone !== undefined) item.tone = patch.tone;
    if (patch.tooltip !== undefined) item.tooltip = patch.tooltip;
    if (patch.clickable !== undefined) item.clickable = patch.clickable;
    if (patch.visible !== undefined) item.visible = patch.visible;
    this.notifyContentChange();
    return true;
  }

  /** Removes a status item by id. Returns `false` if not found. */
  removeItem(id: string): boolean {
    const idx = this.#items.findIndex((item) => item.id === id);
    if (idx < 0) return false;
    this.#items.splice(idx, 1);
    this.notifyContentChange();
    return true;
  }

  /** Removes all status items. */
  clear(): void {
    this.#items.length = 0;
    this.notifyContentChange();
  }

  /** Activates a clickable, visible status item by id. */
  activateItem(id: string): boolean {
    const item = this.getItem(id);
    if (!item || !item.visible || !item.clickable) return false;
    this.#onActivate?.(item.id, item);
    this.emit("uiactivate", {
      widget: this,
      source: "programmatic",
      pointerEvent: null,
    });
    return true;
  }
}

/** Single segment inside a {@link BreadcrumbBar}. */
export interface BreadcrumbSegment {
  /** Unique segment identifier (e.g. node UUID or folder path). */
  readonly id: string;
  /** Display label for this segment. */
  readonly label: string;
}

/** Display entry produced by {@link BreadcrumbBar.visibleSegments}. */
export type BreadcrumbDisplayEntry =
  | {
      readonly kind: "segment";
      readonly segment: BreadcrumbSegment;
      readonly index: number;
    }
  | {
      readonly kind: "ellipsis";
      readonly hiddenCount: number;
    };

/** Construction options for {@link BreadcrumbBar}. */
export interface BreadcrumbBarOptions extends UIWidgetOptions {
  /** Initial ordered path segments. */
  readonly segments?: readonly BreadcrumbSegment[];
  /** Maximum visible display entries before collapsing middle segments (`0` = unlimited). */
  readonly maxVisible?: number;
  /** Optional callback invoked when a segment is selected. */
  readonly onSelect?: (segment: BreadcrumbSegment, index: number) => void;
}

/**
 * Retained-mode hierarchical path breadcrumb bar supporting keyboard traversal,
 * segment push/pop/truncation, and middle-ellipsis collapsing for deep hierarchies.
 */
export class BreadcrumbBar extends UIWidget {
  readonly #segments: BreadcrumbSegment[] = [];
  readonly #onSelect?: (segment: BreadcrumbSegment, index: number) => void;
  #maxVisible: number;
  #activeIndex = -1;

  constructor(options: BreadcrumbBarOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "navigation",
        label: "Breadcrumb",
        ...options.accessibility,
      },
    });
    this.#maxVisible = Math.max(0, Math.floor(options.maxVisible ?? 0));
    this.#onSelect = options.onSelect;
    if (options.segments) {
      this.setSegments(options.segments);
    }
    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Ordered path segments from root to current leaf. */
  get segments(): readonly BreadcrumbSegment[] {
    return this.#segments;
  }

  /** Index of the keyboard-focused segment, or `-1` when empty. */
  get activeIndex(): number {
    return this.#activeIndex;
  }

  /** Replaces all path segments and focuses the trailing segment. */
  setSegments(segments: readonly BreadcrumbSegment[]): void {
    this.#segments.length = 0;
    for (const seg of segments) {
      this.#segments.push({ id: seg.id, label: seg.label });
    }
    this.#activeIndex = this.#segments.length - 1;
    this.notifyContentChange();
  }

  /** Appends a segment onto the breadcrumb path. */
  push(segment: BreadcrumbSegment): void {
    this.#segments.push({ id: segment.id, label: segment.label });
    this.#activeIndex = this.#segments.length - 1;
    this.notifyContentChange();
  }

  /** Removes and returns the trailing segment, or `undefined` when empty. */
  pop(): BreadcrumbSegment | undefined {
    const removed = this.#segments.pop();
    if (!removed) return undefined;
    this.#activeIndex = this.#segments.length - 1;
    this.notifyContentChange();
    return removed;
  }

  /** Truncates the path so the matching segment becomes the trailing leaf. */
  truncateTo(segmentId: string): boolean {
    const idx = this.#segments.findIndex((s) => s.id === segmentId);
    if (idx < 0) return false;
    this.#segments.length = idx + 1;
    this.#activeIndex = idx;
    this.notifyContentChange();
    return true;
  }

  /** Updates the maximum visible display entry count (`0` disables collapsing). */
  setMaxVisible(maxVisible: number): void {
    this.#maxVisible = Math.max(0, Math.floor(maxVisible));
    this.notifyContentChange();
  }

  /** Returns visible segments, collapsing interior items into an ellipsis when needed. */
  visibleSegments(): readonly BreadcrumbDisplayEntry[] {
    const total = this.#segments.length;
    if (this.#maxVisible < 3 || total <= this.#maxVisible) {
      return this.#segments.map((segment, index) => ({
        kind: "segment",
        segment,
        index,
      }));
    }
    const tailCount = this.#maxVisible - 2;
    const tailStart = total - tailCount;
    const entries: BreadcrumbDisplayEntry[] = [
      { kind: "segment", segment: this.#segments[0], index: 0 },
      { kind: "ellipsis", hiddenCount: tailStart - 1 },
    ];
    for (let i = tailStart; i < total; i++) {
      entries.push({ kind: "segment", segment: this.#segments[i], index: i });
    }
    return entries;
  }

  /** Selects a segment by id, updating active focus and notifying listeners. */
  select(
    segmentId: string,
    source: "keyboard" | "programmatic" = "programmatic",
  ): boolean {
    const idx = this.#segments.findIndex((s) => s.id === segmentId);
    if (idx < 0) return false;
    this.#activeIndex = idx;
    const segment = this.#segments[idx];
    this.notifyContentChange();
    this.#onSelect?.(segment, idx);
    this.emit("uiactivate", {
      widget: this,
      source,
      pointerEvent: null,
    });
    return true;
  }

  #handleKey(event: SceneKeyEvent): void {
    if (
      event.target !== this ||
      event.defaultPrevented ||
      this.disabled ||
      !this.enabled
    ) {
      return;
    }
    const count = this.#segments.length;
    if (count === 0) return;
    switch (event.key) {
      case "ArrowLeft":
        event.preventDefault();
        this.#activeIndex = Math.max(0, this.#activeIndex - 1);
        this.notifyContentChange();
        return;
      case "ArrowRight":
        event.preventDefault();
        this.#activeIndex = Math.min(count - 1, this.#activeIndex + 1);
        this.notifyContentChange();
        return;
      case "Home":
        event.preventDefault();
        this.#activeIndex = 0;
        this.notifyContentChange();
        return;
      case "End":
        event.preventDefault();
        this.#activeIndex = count - 1;
        this.notifyContentChange();
        return;
      case "Enter":
      case " ": {
        event.preventDefault();
        const seg = this.#segments[this.#activeIndex];
        if (seg) this.select(seg.id, "keyboard");
        return;
      }
      default:
        return;
    }
  }
}
