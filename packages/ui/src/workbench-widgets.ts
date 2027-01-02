/**
 * Workbench authoring widgets for `@fourjs/ui`:
 * - {@link DockTabs}: closable, pinnable, reorderable workspace tab strip with keyboard navigation
 * - {@link ContextMenu}: hierarchical popup menu with checkboxes, radio groups, submenus, and viewport clamping
 * - {@link PropertyGrid}: grouped, filterable typed scene/material inspector with modified-state tracking and reset
 */

import type { SceneKeyEvent } from "@fourjs/input";
import { isActivationKey } from "./button.js";
import { addDecimalStep } from "./numbers.js";
import {
  UIWidget,
  focusedWidget,
  scopeRootOf,
  type UIWidgetOptions,
  type WidgetActivationSource,
  type WidgetAccessibilityItem,
} from "./widget.js";

/** Read-only snapshot of a tab managed by {@link DockTabs}. */
export interface DockTabItem {
  /** Unique tab identifier. */
  readonly id: string;
  /** Visible tab label. */
  readonly label: string;
  /** Whether the tab can be closed by the user. Default `false`. */
  readonly closable: boolean;
  /** Whether the tab has unsaved edits. Default `false`. */
  readonly dirty: boolean;
  /** Pinned tabs stay grouped on the left and cannot be closed. Default `false`. */
  readonly pinned: boolean;
}

/** Input descriptor for creating or adding a {@link DockTabItem}. */
export interface DockTabInit {
  /** Unique tab identifier. */
  readonly id: string;
  /** Visible tab label. */
  readonly label: string;
  /** Whether the tab can be closed. Default `false`. */
  readonly closable?: boolean;
  /** Initial dirty flag. Default `false`. */
  readonly dirty?: boolean;
  /** Whether the tab is pinned. Default `false`. */
  readonly pinned?: boolean;
}

/** Construction options for {@link DockTabs}. */
export interface DockTabsOptions extends UIWidgetOptions {
  /** Initial tabs in display order. */
  readonly tabs?: readonly DockTabInit[];
  /** Initially active tab identifier. */
  readonly activeId?: string;
  /** Optional callback invoked whenever the active tab changes. */
  readonly onChange?: (activeId: string | null) => void;
}

/**
 * Retained-mode workspace dock tab bar supporting pinned tabs, dirty markers,
 * closable tabs, keyboard reordering, and WAI-ARIA `tablist` navigation.
 */
export class DockTabs extends UIWidget {
  readonly #tabs: DockTabItem[] = [];
  readonly #onChange?: (activeId: string | null) => void;
  #activeId: string | null = null;

  constructor(options: DockTabsOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "tablist",
        label: "Workspace tabs",
        ...options.accessibility,
      },
    });
    for (const init of options.tabs ?? []) {
      this.addTab(init);
    }
    this.#onChange = options.onChange;
    if (options.activeId !== undefined) {
      this.select(options.activeId);
    }
    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Snapshots of the tabs in display order. */
  get tabs(): readonly DockTabItem[] {
    return this.#tabs.map((tab) => ({ ...tab }));
  }

  /** Identifier of the active tab, or `null` when empty. */
  get activeId(): string | null {
    return this.#activeId;
  }

  /** Snapshot of the active tab, or `null` when empty. */
  get activeTab(): DockTabItem | null {
    const tab = this.#tabs.find((t) => t.id === this.#activeId);
    return tab ? { ...tab } : null;
  }

  override get accessibilityItems(): readonly WidgetAccessibilityItem[] {
    return this.#tabs.map((tab) => ({
      key: tab.id,
      role: "tab",
      label: tab.label,
      selected: tab.id === this.#activeId,
    }));
  }

  /** Adds a new tab (pinned tabs insert at the pinned boundary) and throws on duplicate ids. */
  addTab(init: DockTabInit): DockTabItem {
    if (this.#tabs.some((t) => t.id === init.id)) {
      throw new RangeError(`DockTabs: duplicate tab id "${init.id}".`);
    }
    const pinned = init.pinned ?? false;
    const item: DockTabItem = {
      id: init.id,
      label: init.label,
      closable: pinned ? false : (init.closable ?? false),
      dirty: init.dirty ?? false,
      pinned,
    };
    if (pinned) {
      const insertAt = this.#pinnedCount();
      this.#tabs.splice(insertAt, 0, item);
    } else {
      this.#tabs.push(item);
    }
    if (this.#activeId === null) {
      this.select(item.id);
    } else {
      this.notifyContentChange();
    }
    return { ...item };
  }

  /** Selects a tab by identifier and emits `uivaluechange` with tab indices. */
  select(id: string): boolean {
    const nextIndex = this.#tabs.findIndex((t) => t.id === id);
    if (id === this.#activeId || nextIndex === -1) {
      return false;
    }
    const previousIndex = this.#tabs.findIndex((t) => t.id === this.#activeId);
    this.#activeId = id;
    this.publishChangeInOrder(() => {
      this.notifyContentChange();
      this.#onChange?.(id);
      if (!this.disposed && this.listenerCount("uivaluechange") > 0) {
        this.emit("uivaluechange", {
          widget: this,
          previous: previousIndex,
          current: nextIndex,
        });
      }
    });
    return true;
  }

  /** Updates a tab's unsaved-dirty indicator. */
  setDirty(id: string, dirty: boolean): boolean {
    return this.#update(id, { dirty });
  }

  /** Renames a tab. */
  setLabel(id: string, label: string): boolean {
    return this.#update(id, { label });
  }

  #update(
    id: string,
    change: Partial<Pick<DockTabItem, "dirty" | "label">>,
  ): boolean {
    const index = this.#tabs.findIndex((t) => t.id === id);
    if (index === -1) return false;
    const tab = this.#tabs[index];
    const next = { ...tab, ...change };
    if (next.dirty === tab.dirty && next.label === tab.label) return false;
    this.#tabs[index] = next;
    this.notifyContentChange();
    return true;
  }

  /** Closes a closable, unpinned tab and selects a neighboring tab when active. */
  closeTab(id: string): boolean {
    const index = this.#tabs.findIndex((t) => t.id === id);
    if (index === -1) return false;
    const tab = this.#tabs[index];
    if (!tab.closable || tab.pinned) return false;
    this.#tabs.splice(index, 1);
    if (this.#activeId !== id) {
      this.notifyContentChange();
      return true;
    }
    const nextIndex = Math.min(index, this.#tabs.length - 1);
    const activeId = this.#tabs[nextIndex]?.id ?? null;
    this.#activeId = activeId;
    this.publishChangeInOrder(() => {
      this.notifyContentChange();
      this.#onChange?.(activeId);
      if (!this.disposed && this.listenerCount("uivaluechange") > 0) {
        this.emit("uivaluechange", {
          widget: this,
          previous: index,
          current: nextIndex,
        });
      }
    });
    return true;
  }

  /**
   * Reorders a tab within its pinned or unpinned partition.
   * Use Alt and the arrow keys to reorder with the keyboard.
   * DockTabs does not support pointer reordering.
   */
  moveTab(id: string, targetIndex: number): boolean {
    const from = this.#tabs.findIndex((t) => t.id === id);
    if (from === -1 || Number.isNaN(targetIndex)) return false;
    const tab = this.#tabs[from];
    const pinnedCount = this.#pinnedCount();
    const min = tab.pinned ? 0 : pinnedCount;
    const max = tab.pinned ? pinnedCount - 1 : this.#tabs.length - 1;
    const to = Math.max(min, Math.min(max, Math.floor(targetIndex)));
    if (to === from) return false;
    this.#tabs.splice(from, 1);
    this.#tabs.splice(to, 0, tab);
    this.notifyContentChange();
    return true;
  }

  #pinnedCount(): number {
    let count = 0;
    for (const tab of this.#tabs) {
      if (tab.pinned) count++;
    }
    return count;
  }

  #handleKey(event: SceneKeyEvent): void {
    if (
      event.target !== this ||
      !this.enabled ||
      this.disabled ||
      this.#activeId === null
    ) {
      return;
    }
    const index = this.#tabs.findIndex((t) => t.id === this.#activeId);
    const alt = event.modifiers.alt;
    if (event.key === "ArrowRight") {
      if (alt) {
        this.moveTab(this.#activeId, index + 1);
      } else {
        const next = this.#tabs[(index + 1) % this.#tabs.length];
        this.select(next.id);
      }
    } else if (event.key === "ArrowLeft") {
      if (alt) {
        this.moveTab(this.#activeId, index - 1);
      } else {
        const prev =
          this.#tabs[(index - 1 + this.#tabs.length) % this.#tabs.length];
        this.select(prev.id);
      }
    } else if (event.key === "Home") {
      this.select(this.#tabs[0].id);
    } else if (event.key === "End") {
      this.select(this.#tabs[this.#tabs.length - 1].id);
    } else if (event.key === "Delete") {
      this.closeTab(this.#activeId);
    } else {
      return;
    }
    event.preventDefault();
  }
}

/** Item kind supported by {@link ContextMenu}. */
export type WorkbenchContextMenuItemType =
  "action" | "checkbox" | "radio" | "separator" | "submenu";

/** Menu entry descriptor used by {@link ContextMenu}. */
export interface WorkbenchContextMenuItem {
  /** Unique item identifier. */
  readonly id: string;
  /** Visible label text. */
  readonly label: string;
  /** Item interaction kind. */
  readonly type: WorkbenchContextMenuItemType;
  /** Optional shortcut hint text (e.g. `"Ctrl+X"`). */
  readonly shortcut?: string;
  /** Whether the entry is non-interactive. */
  readonly disabled?: boolean;
  /** Checked state for `"checkbox"` and `"radio"` entries. */
  checked?: boolean;
  /** Exclusive group name for `"radio"` entries. */
  readonly group?: string;
  /** Child items for `"submenu"` entries. */
  readonly children?: readonly WorkbenchContextMenuItem[];
}

/** Selection payload passed to {@link ContextMenuOptions.onSelect}. */
export interface ContextMenuSelectEvent {
  /** Activated item identifier. */
  readonly id: string;
  /** Activated item record. */
  readonly item: WorkbenchContextMenuItem;
}

/** Viewport bounds rectangle used to clamp popup coordinates. */
export interface ContextMenuBounds {
  /** Available viewport width in logical UI units. */
  readonly width: number;
  /** Available viewport height in logical UI units. */
  readonly height: number;
}

/** Construction options for {@link ContextMenu}. */
export interface ContextMenuOptions extends UIWidgetOptions {
  /** Top-level menu items. */
  readonly items?: readonly WorkbenchContextMenuItem[];
  /** Callback invoked when an action, checkbox, or radio item activates. */
  readonly onSelect?: (event: ContextMenuSelectEvent) => void;
}

function isNavigableItem(item: WorkbenchContextMenuItem): boolean {
  return item.type !== "separator" && !item.disabled;
}

const menuItemRoles: Record<WorkbenchContextMenuItem["type"], string> = {
  action: "menuitem",
  checkbox: "menuitemcheckbox",
  radio: "menuitemradio",
  separator: "separator",
  submenu: "menuitem",
};

function cloneMenuItems(
  items: readonly WorkbenchContextMenuItem[],
): WorkbenchContextMenuItem[] {
  return items.map((item) => ({
    ...item,
    children: item.children ? cloneMenuItems(item.children) : undefined,
  }));
}

/**
 * Retained-mode hierarchical context menu with viewport clamping, nested
 * submenus, checkbox/radio items, and WAI-ARIA `menu` keyboard navigation.
 */
export class ContextMenu extends UIWidget {
  readonly #rootItems: WorkbenchContextMenuItem[];
  readonly #onSelect?: (event: ContextMenuSelectEvent) => void;
  readonly #submenuStack: WorkbenchContextMenuItem[] = [];
  #open = false;
  #previousFocus: UIWidget | null = null;
  #anchorX = 0;
  #anchorY = 0;
  #highlightedId: string | null = null;

  constructor(options: ContextMenuOptions = {}) {
    super({
      ...options,
      visible: false,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "menu",
        label: "Context menu",
        ...options.accessibility,
      },
    });
    this.#rootItems = cloneMenuItems(options.items ?? []);
    this.#onSelect = options.onSelect;
    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Whether the menu is currently open. */
  get open(): boolean {
    return this.#open;
  }

  /** Clamped horizontal anchor coordinate in viewport units. */
  get anchorX(): number {
    return this.#anchorX;
  }

  /** Clamped vertical anchor coordinate in viewport units. */
  get anchorY(): number {
    return this.#anchorY;
  }

  /** Identifier of the currently highlighted entry, or `null`. */
  get highlightedId(): string | null {
    return this.#highlightedId;
  }

  /** Number of currently open nested submenu levels. */
  get submenuDepth(): number {
    return this.#submenuStack.length;
  }

  /** Snapshot of items in the currently active menu or submenu level. */
  get visibleItems(): readonly WorkbenchContextMenuItem[] {
    return cloneMenuItems(this.#visibleItems());
  }

  override get accessibilityItems(): readonly WidgetAccessibilityItem[] {
    return this.#visibleItems().map((item) => {
      const { type } = item;
      const checkable = type === "checkbox" || type === "radio";
      return {
        key: item.id,
        role: menuItemRoles[type],
        label: item.label,
        active: item.id === this.#highlightedId,
        checked: checkable ? (item.checked ?? false) : undefined,
        disabled: item.disabled,
        hasPopup: type === "submenu" ? "menu" : undefined,
      };
    });
  }

  #visibleItems(): readonly WorkbenchContextMenuItem[] {
    if (this.#submenuStack.length === 0) return this.#rootItems;
    const top = this.#submenuStack[this.#submenuStack.length - 1];
    return top.children ?? [];
  }

  /** Finds a menu item anywhere in the menu hierarchy by identifier. */
  findItem(id: string): WorkbenchContextMenuItem | null {
    return this.#findIn(this.#rootItems, id);
  }

  /** Opens the menu at `(x, y)`, clamping against optional viewport bounds. */
  openAt(x: number, y: number, bounds?: ContextMenuBounds): void {
    if (this.disabled || !this.enabled || this.disposed) return;
    if (!this.#open) this.#previousFocus = focusedWidget(this);
    if (bounds) this.measure();
    const w = this.measuredWidth;
    const h = this.measuredHeight;
    this.#anchorX = bounds ? Math.max(0, Math.min(x, bounds.width - w)) : x;
    this.#anchorY = bounds ? Math.max(0, Math.min(y, bounds.height - h)) : y;
    this.#submenuStack.length = 0;
    this.#open = true;
    const first = this.#visibleItems().find(isNavigableItem);
    this.#highlightedId = first ? first.id : null;
    this.visible = true;
    this.focus();
    this.notifyContentChange();
  }

  /** Closes the menu and all open submenus. */
  close(): boolean {
    if (!this.#open) return false;
    this.#open = false;
    this.#submenuStack.length = 0;
    this.#highlightedId = null;
    const heldFocus = this.focused;
    const previous = this.#previousFocus;
    this.#previousFocus = null;
    this.visible = false;
    this.blur();
    if (
      heldFocus &&
      previous?.visible &&
      focusedWidget(this) === null &&
      scopeRootOf(this) === scopeRootOf(previous)
    ) {
      previous.focus();
    }
    this.notifyContentChange();
    return true;
  }

  /** Opens a submenu item by identifier if it exists and has child items. */
  openSubmenu(id: string): boolean {
    if (!this.#canInteract()) return false;
    const item = this.#visibleItems().find((entry) => entry.id === id);
    if (!item || item.type !== "submenu" || item.disabled || !item.children) {
      return false;
    }
    this.#submenuStack.push(item);
    const first = this.#visibleItems().find(isNavigableItem);
    this.#highlightedId = first ? first.id : null;
    this.notifyContentChange();
    return true;
  }

  /** Closes the innermost open submenu level and restores highlight to its parent item. */
  closeSubmenu(): boolean {
    const closed = this.#submenuStack.pop();
    if (!closed) return false;
    this.#highlightedId = closed.id;
    this.notifyContentChange();
    return true;
  }

  /** Activates a menu item in the current menu level by identifier. */
  activate(id: string): boolean {
    return this.#activate(id, "programmatic");
  }

  #activate(id: string, source: WidgetActivationSource): boolean {
    if (!this.#canInteract()) return false;
    const items = this.#visibleItems();
    const item = items.find((entry) => entry.id === id);
    if (!item || !isNavigableItem(item)) return false;
    if (item.type === "submenu") {
      return this.openSubmenu(id);
    }
    if (item.type === "checkbox") {
      item.checked = !item.checked;
    } else if (item.type === "radio") {
      for (const sibling of items) {
        if (sibling.type === "radio" && sibling.group === item.group) {
          sibling.checked = sibling.id === item.id;
        }
      }
    }
    if (item.type === "action") this.close();
    else this.notifyContentChange();
    this.#onSelect?.({ id: item.id, item });
    if (!this.disposed && this.listenerCount("uiactivate") > 0) {
      this.emit("uiactivate", {
        widget: this,
        source,
        pointerEvent: null,
      });
    }
    return true;
  }

  #findIn(
    list: readonly WorkbenchContextMenuItem[],
    id: string,
  ): WorkbenchContextMenuItem | null {
    for (const item of list) {
      if (item.id === id) return item;
      if (item.children) {
        const nested = this.#findIn(item.children, id);
        if (nested) return nested;
      }
    }
    return null;
  }

  #canInteract(): boolean {
    return (
      this.#open &&
      this.visible &&
      this.enabled &&
      !this.disabled &&
      !this.disposed
    );
  }

  #handleKey(event: SceneKeyEvent): void {
    if (event.target !== this || !this.#canInteract()) return;
    if (event.key === "Escape") {
      if (!this.closeSubmenu()) {
        this.close();
      }
      event.preventDefault();
      return;
    }
    if (event.key === "ArrowLeft") {
      this.closeSubmenu();
      event.preventDefault();
      return;
    }
    const navigable = this.#visibleItems().filter(isNavigableItem);
    if (navigable.length === 0) return;
    const currentIndex = navigable.findIndex(
      (i) => i.id === this.#highlightedId,
    );
    if (event.key === "ArrowDown") {
      const next = navigable[(currentIndex + 1) % navigable.length];
      this.#highlightedId = next.id;
      this.notifyContentChange();
    } else if (event.key === "ArrowUp") {
      const prev =
        navigable[(currentIndex - 1 + navigable.length) % navigable.length];
      this.#highlightedId = prev.id;
      this.notifyContentChange();
    } else if (event.key === "Home") {
      this.#highlightedId = navigable[0].id;
      this.notifyContentChange();
    } else if (event.key === "End") {
      this.#highlightedId = navigable[navigable.length - 1].id;
      this.notifyContentChange();
    } else if (event.key === "ArrowRight" && this.#highlightedId !== null) {
      this.openSubmenu(this.#highlightedId);
    } else if (isActivationKey(event) && this.#highlightedId !== null) {
      this.#activate(this.#highlightedId, "keyboard");
    } else {
      return;
    }
    event.preventDefault();
  }
}

/** Supported row value types in {@link PropertyGrid}. */
export type PropertyRowType =
  "number" | "string" | "boolean" | "select" | "color" | "readonly";

/** Supported scalar values stored in a {@link PropertyGrid} row. */
export type PropertyValue = number | string | boolean;

/** Descriptor defining one editable or read-only row in {@link PropertyGrid}. */
export interface PropertyDescriptor {
  /** Unique property key (e.g. `"transform.x"`). */
  readonly key: string;
  /** Visible row label. */
  readonly label: string;
  /** Collapsible section name. */
  readonly group: string;
  /** Value editing type. */
  readonly type: PropertyRowType;
  /** Initial (and default) value; the current value in a snapshot. */
  readonly value: PropertyValue;
  /** Optional lower clamp for `"number"` rows. */
  readonly min?: number;
  /** Optional upper clamp for `"number"` rows. */
  readonly max?: number;
  /** Optional keyboard step increment for `"number"` rows. Default `1`. */
  readonly step?: number;
  /** Allowed choice values for `"select"` rows. */
  readonly options?: readonly string[];
}

/** Change payload delivered to {@link PropertyGridOptions.onChange}. */
export interface PropertyGridChangeEvent {
  /** Key of the modified property. */
  readonly key: string;
  /** Previous property value. */
  readonly previous: PropertyValue;
  /** New property value. */
  readonly current: PropertyValue;
}

/** Construction options for {@link PropertyGrid}. */
export interface PropertyGridOptions extends UIWidgetOptions {
  /** Initial property descriptors. */
  readonly properties?: readonly PropertyDescriptor[];
  /** Callback invoked when any property value changes. */
  readonly onChange?: (event: PropertyGridChangeEvent) => void;
}

interface PropertyEntry {
  descriptor: PropertyDescriptor;
  readonly defaultValue: PropertyValue;
}

/** Returns the value a row stores for `value`, or `undefined` when the row type rejects it. */
function resolvePropertyValue(
  descriptor: PropertyDescriptor,
  value: PropertyValue,
): PropertyValue | undefined {
  const { type, min = -Infinity, max = Infinity } = descriptor;
  switch (type) {
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? Math.min(max, Math.max(min, value))
        : undefined;
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "select":
      return typeof value === "string" && descriptor.options?.includes(value)
        ? value
        : undefined;
    case "readonly":
      return value;
    default:
      return typeof value === "string" ? value : undefined;
  }
}

/** Copies a caller's descriptor into a normalized entry; throws when it is invalid. */
function createPropertyEntry(init: PropertyDescriptor): PropertyEntry {
  const { key, min = -Infinity, max = Infinity, step = 1 } = init;
  // Negated, so that a NaN bound or step is rejected too.
  if (!(min <= max) || !(step > 0 && step < Infinity)) {
    throw new RangeError(
      `PropertyGrid: property "${key}" needs min <= max and a finite positive step.`,
    );
  }
  if (init.type === "number" && (min === Infinity || max === -Infinity)) {
    throw new RangeError(
      `PropertyGrid: property "${key}" needs bounds that allow a finite value.`,
    );
  }
  const value = resolvePropertyValue(init, init.value);
  if (value === undefined) {
    throw new RangeError(
      `PropertyGrid: invalid initial value for ${init.type} property "${key}".`,
    );
  }
  const options = init.options && Object.freeze([...init.options]);
  return { descriptor: { ...init, options, value }, defaultValue: value };
}

/**
 * Retained-mode grouped scene/material property inspector with type-checked
 * editing, section collapsing, live filtering, modified tracking, and reset.
 */
export class PropertyGrid extends UIWidget {
  readonly #entries: PropertyEntry[] = [];
  readonly #collapsedGroups = new Set<string>();
  readonly #onChange?: (event: PropertyGridChangeEvent) => void;
  #filter = "";
  #selectedKey: string | null = null;

  constructor(options: PropertyGridOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "grid",
        label: "Property inspector",
        ...options.accessibility,
      },
    });
    this.#onChange = options.onChange;
    for (const prop of options.properties ?? []) {
      if (this.#entries.some((e) => e.descriptor.key === prop.key)) {
        throw new RangeError(
          `PropertyGrid: duplicate property key "${prop.key}".`,
        );
      }
      this.#entries.push(createPropertyEntry(prop));
    }
    this.#selectedKey = this.#entries[0]?.descriptor.key ?? null;
    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Distinct section group names in declaration order. */
  get groups(): readonly string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const entry of this.#entries) {
      if (!seen.has(entry.descriptor.group)) {
        seen.add(entry.descriptor.group);
        result.push(entry.descriptor.group);
      }
    }
    return result;
  }

  /** Current case-insensitive search filter string. */
  get filter(): string {
    return this.#filter;
  }

  /** Key of the selected row, which is always visible, or `null` when no row is visible. */
  get selectedKey(): string | null {
    return this.#selectedKey;
  }

  override get accessibilityItems(): readonly WidgetAccessibilityItem[] {
    return this.visibleProperties.map((row) => ({
      key: row.key,
      role: "row",
      label: row.label,
      selected: row.key === this.#selectedKey,
      children: [{ key: "value", role: "gridcell", label: String(row.value) }],
    }));
  }

  /** Snapshots of the visible properties, after collapsed groups and {@link filter}. */
  get visibleProperties(): readonly PropertyDescriptor[] {
    const query = this.#filter.trim().toLowerCase();
    const visible: PropertyDescriptor[] = [];
    for (const { descriptor } of this.#entries) {
      if (this.#collapsedGroups.has(descriptor.group)) continue;
      if (query.length > 0) {
        const hay =
          `${descriptor.label} ${descriptor.key} ${descriptor.group}`.toLowerCase();
        if (!hay.includes(query)) continue;
      }
      visible.push({ ...descriptor });
    }
    return visible;
  }

  /** Reads the current value of a property by key. */
  getValue(key: string): PropertyValue | undefined {
    return this.#entries.find((e) => e.descriptor.key === key)?.descriptor
      .value;
  }

  /** Updates a property value with type validation and clamping; emits `uivaluechange`. */
  setValue(key: string, nextValue: PropertyValue): boolean {
    const entry = this.#entries.find((e) => e.descriptor.key === key);
    if (!entry) return false;
    const desc = entry.descriptor;
    if (desc.type === "readonly") return false;

    const resolved = resolvePropertyValue(desc, nextValue);
    if (resolved === undefined || resolved === desc.value) return false;
    const previous = desc.value;
    entry.descriptor = { ...desc, value: resolved };
    this.publishChangeInOrder(() => {
      this.notifyContentChange();
      this.#onChange?.({ key, previous, current: resolved });
      if (
        !this.disposed &&
        typeof previous === "number" &&
        typeof resolved === "number" &&
        this.listenerCount("uivaluechange") > 0
      ) {
        this.emit("uivaluechange", {
          widget: this,
          previous,
          current: resolved,
        });
      }
    });
    return true;
  }

  /** Returns `true` when the property value differs from its initial default. */
  isModified(key: string): boolean {
    const entry = this.#entries.find((e) => e.descriptor.key === key);
    return entry ? entry.descriptor.value !== entry.defaultValue : false;
  }

  /** Resets one property back to its initial default value. */
  resetProperty(key: string): boolean {
    const entry = this.#entries.find((e) => e.descriptor.key === key);
    if (!entry || entry.descriptor.value === entry.defaultValue) return false;
    return this.setValue(key, entry.defaultValue);
  }

  /** Resets all modified properties to their defaults and returns how many changed. */
  resetAll(): number {
    let count = 0;
    for (const entry of this.#entries) {
      if (this.resetProperty(entry.descriptor.key)) count++;
    }
    return count;
  }

  /** Updates the case-insensitive search filter string. */
  setFilter(query: string): void {
    this.#filter = query;
    this.#keepSelectionVisible();
    this.notifyContentChange();
  }

  /** Returns whether a group section is currently collapsed. */
  isGroupCollapsed(group: string): boolean {
    return this.#collapsedGroups.has(group);
  }

  /** Toggles a group section's collapsed state. */
  toggleGroup(group: string): void {
    if (this.#collapsedGroups.has(group)) {
      this.#collapsedGroups.delete(group);
    } else {
      this.#collapsedGroups.add(group);
    }
    this.#keepSelectionVisible();
    this.notifyContentChange();
  }

  /** Moves the selection to the first visible row when its own row is hidden. */
  #keepSelectionVisible(): void {
    const rows = this.visibleProperties;
    if (!rows.some((row) => row.key === this.#selectedKey)) {
      this.#selectedKey = rows[0]?.key ?? null;
    }
  }

  #handleKey(event: SceneKeyEvent): void {
    if (event.target !== this || !this.enabled || this.disabled) return;
    const rows = this.visibleProperties;
    if (rows.length === 0) return;
    const index = rows.findIndex((r) => r.key === this.#selectedKey);
    const current = rows[index];
    if (event.key === "ArrowDown") {
      this.#selectedKey = rows[(index + 1) % rows.length].key;
      this.notifyContentChange();
    } else if (event.key === "ArrowUp") {
      this.#selectedKey = rows[(index - 1 + rows.length) % rows.length].key;
      this.notifyContentChange();
    } else if (event.key === "Home") {
      this.#selectedKey = rows[0].key;
      this.notifyContentChange();
    } else if (event.key === "End") {
      this.#selectedKey = rows[rows.length - 1].key;
      this.notifyContentChange();
    } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      const delta = event.key === "ArrowRight" ? 1 : -1;
      if (current.type === "number" && typeof current.value === "number") {
        this.setValue(
          current.key,
          addDecimalStep(current.value, delta * (current.step ?? 1)),
        );
      } else if (
        current.type === "select" &&
        current.options &&
        current.options.length > 0 &&
        typeof current.value === "string"
      ) {
        const optIdx = current.options.indexOf(current.value);
        const nextOpt =
          current.options[
            (optIdx + delta + current.options.length) % current.options.length
          ];
        this.setValue(current.key, nextOpt);
      }
    } else if (isActivationKey(event)) {
      if (current.type === "boolean" && typeof current.value === "boolean") {
        this.setValue(current.key, !current.value);
      } else if (
        current.type === "select" &&
        current.options &&
        current.options.length > 0 &&
        typeof current.value === "string"
      ) {
        const optIdx = current.options.indexOf(current.value);
        const nextOpt = current.options[(optIdx + 1) % current.options.length];
        this.setValue(current.key, nextOpt);
      }
    } else {
      return;
    }
    event.preventDefault();
  }
}
