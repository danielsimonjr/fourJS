/**
 * Interactive context menu controller (`ContextMenuController`) collecting
 * context-menu actions from {@link ActionRegistry} and {@link KeybindingService}
 * grouped by `contextMenuGroupId` and ordered by `contextMenuOrder`.
 */

import type {
  ActionRegistry,
  IEditorAction,
  KeybindingService,
} from "../interaction/keybindings.js";
import { formatKeybinding } from "../interaction/keycodes.js";
import type { Position } from "../model/primitives.js";
import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
} from "../model/uri-events.js";

/**
 * Single actionable entry displayed inside the editor context menu.
 */
export interface ContextMenuItem {
  /** Action identifier executed when this menu item is chosen. */
  readonly id: string;
  /** Human-readable menu item label. */
  readonly label: string;
  /** Formatted primary keyboard shortcut hint (e.g. `"Ctrl+F"`), or `""`. */
  readonly keybindingLabel: string;
  /** Grouping bucket (e.g. `"navigation"`, `"1_modification"`, `"9_cutcopypaste"`). */
  readonly groupId: string;
  /** Numeric sort order within {@link groupId}. */
  readonly order: number;
  /** `true` when a visual separator precedes this item (start of a new group). */
  readonly separatorBefore: boolean;
  /** Whether the action is currently enabled. */
  readonly enabled: boolean;
}

/**
 * Immutable UI state snapshot for the editor context menu popup.
 */
export interface ContextMenuWidgetState {
  /** Whether the context menu is currently open. */
  readonly visible: boolean;
  /** Editor-relative horizontal anchor coordinate in logical pixels. */
  readonly x: number;
  /** Editor-relative vertical anchor coordinate in logical pixels. */
  readonly y: number;
  /** Optional document position at which the context menu was invoked. */
  readonly anchorPosition: Position | null;
  /** Ordered context menu items ready for rendering. */
  readonly items: readonly ContextMenuItem[];
  /** Zero-based index of the currently highlighted item, or `-1` when empty. */
  readonly selectedIndex: number;
}

const EMPTY_CONTEXT_MENU_STATE: ContextMenuWidgetState = {
  visible: false,
  x: 0,
  y: 0,
  anchorPosition: null,
  items: [],
  selectedIndex: -1,
};

function compareGroupIds(a: string, b: string): number {
  if (a === b) return 0;
  // Navigation actions appear first in Monaco context menus.
  if (a === "navigation") return -1;
  if (b === "navigation") return 1;
  return a < b ? -1 : 1;
}

function collectContextMenuItems(
  actions: ActionRegistry,
  keybindings: KeybindingService,
  isMac: boolean,
): ContextMenuItem[] {
  const supported = actions.getSupportedActions();
  const candidates: IEditorAction[] = [];
  for (let i = 0; i < supported.length; i++) {
    const action = supported[i];
    if (action.contextMenuGroupId && action.contextMenuGroupId.length > 0) {
      candidates.push(action);
    }
  }

  candidates.sort((a, b) => {
    const groupCmp = compareGroupIds(
      a.contextMenuGroupId!,
      b.contextMenuGroupId!,
    );
    if (groupCmp !== 0) return groupCmp;
    const orderA = a.contextMenuOrder ?? 0;
    const orderB = b.contextMenuOrder ?? 0;
    if (orderA !== orderB) return orderA - orderB;
    if (a.label === b.label) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    return a.label < b.label ? -1 : 1;
  });

  const items: ContextMenuItem[] = [];
  let prevGroup: string | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const action = candidates[i];
    const groupId = action.contextMenuGroupId!;
    const bindings = keybindings.lookupKeybindings(action.id);
    const keybindingLabel =
      bindings.length > 0 ? formatKeybinding(bindings[0], isMac) : "";
    items.push({
      id: action.id,
      label: action.label,
      keybindingLabel,
      groupId,
      order: action.contextMenuOrder ?? 0,
      separatorBefore: prevGroup !== null && prevGroup !== groupId,
      enabled: true,
    });
    prevGroup = groupId;
  }

  return items;
}

/**
 * Interactive editor context menu controller managing menu item collection,
 * keyboard/pointer navigation, and action execution.
 */
export class ContextMenuController implements EditorDisposable {
  readonly #actions: ActionRegistry;
  readonly #keybindings: KeybindingService;
  readonly #isMac: boolean;
  readonly #onDidChangeState = new EventSignal<ContextMenuWidgetState>();

  #state: ContextMenuWidgetState = EMPTY_CONTEXT_MENU_STATE;
  #disposed = false;

  /** Event fired whenever the context menu opens, updates selection, or closes. */
  readonly onDidChangeState: IEvent<ContextMenuWidgetState> =
    this.#onDidChangeState.event;

  /**
   * Creates a {@link ContextMenuController} backed by `actions` and
   * `keybindings`.
   */
  constructor(
    actions: ActionRegistry,
    keybindings: KeybindingService,
    isMac = false,
  ) {
    this.#actions = actions;
    this.#keybindings = keybindings;
    this.#isMac = isMac;
  }

  /**
   * Opens the context menu at editor-relative `(x, y)` coordinates populated
   * with all currently supported context-menu actions.
   */
  open(
    x: number,
    y: number,
    anchorPosition: Position | null = null,
  ): ContextMenuWidgetState {
    if (this.#disposed) {
      return this.getState();
    }
    const items = collectContextMenuItems(
      this.#actions,
      this.#keybindings,
      this.#isMac,
    );
    if (items.length === 0) {
      this.close();
      return this.getState();
    }
    this.#state = {
      visible: true,
      x: Math.max(0, x),
      y: Math.max(0, y),
      anchorPosition,
      items,
      selectedIndex: 0,
    };
    this.#onDidChangeState.fire(this.getState());
    return this.getState();
  }

  /**
   * Closes the context menu and clears its items.
   */
  close(): void {
    if (this.#disposed || !this.#state.visible) return;
    this.#state = EMPTY_CONTEXT_MENU_STATE;
    this.#onDidChangeState.fire(this.getState());
  }

  /** Moves selection to the next menu item with wrap-around. */
  selectNext(): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.items.length === 0
    ) {
      return;
    }
    const next = (this.#state.selectedIndex + 1) % this.#state.items.length;
    this.#state = { ...this.#state, selectedIndex: next };
    this.#onDidChangeState.fire(this.getState());
  }

  /** Moves selection to the previous menu item with wrap-around. */
  selectPrev(): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.items.length === 0
    ) {
      return;
    }
    const len = this.#state.items.length;
    const prev = (this.#state.selectedIndex - 1 + len) % len;
    this.#state = { ...this.#state, selectedIndex: prev };
    this.#onDidChangeState.fire(this.getState());
  }

  /** Moves selection to the first menu item. */
  selectFirst(): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.items.length === 0
    ) {
      return;
    }
    if (this.#state.selectedIndex === 0) return;
    this.#state = { ...this.#state, selectedIndex: 0 };
    this.#onDidChangeState.fire(this.getState());
  }

  /** Moves selection to the last menu item. */
  selectLast(): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      this.#state.items.length === 0
    ) {
      return;
    }
    const last = this.#state.items.length - 1;
    if (this.#state.selectedIndex === last) return;
    this.#state = { ...this.#state, selectedIndex: last };
    this.#onDidChangeState.fire(this.getState());
  }

  /** Highlights the menu item at `index` when valid. */
  selectIndex(index: number): void {
    if (
      this.#disposed ||
      !this.#state.visible ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.#state.items.length ||
      this.#state.selectedIndex === index
    ) {
      return;
    }
    this.#state = { ...this.#state, selectedIndex: index };
    this.#onDidChangeState.fire(this.getState());
  }

  /** Closes the menu and invokes the currently highlighted action. */
  async acceptSelected(): Promise<boolean> {
    return this.acceptIndex(this.#state.selectedIndex);
  }

  /** Closes the menu and invokes the action at `index`. */
  async acceptIndex(index: number): Promise<boolean> {
    if (
      this.#disposed ||
      !this.#state.visible ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.#state.items.length
    ) {
      return false;
    }
    const item = this.#state.items[index];
    this.close();
    const action = this.#actions.getAction(item.id);
    if (!action) return false;
    await Promise.resolve(action.run());
    return true;
  }

  /** Returns a defensive snapshot of the current {@link ContextMenuWidgetState}. */
  getState(): ContextMenuWidgetState {
    return {
      ...this.#state,
      items: [...this.#state.items],
    };
  }

  /** Closes the menu and disposes internal listeners. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#state = EMPTY_CONTEXT_MENU_STATE;
    this.#onDidChangeState.dispose();
  }
}
