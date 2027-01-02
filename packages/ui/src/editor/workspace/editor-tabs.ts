/**
 * Multi-tab editor group and split workbench layout models for
 * `@fourjs/ui/editor`: preview/permanent/pinned tab lifecycle, MRU activation
 * history, per-tab view-state preservation (`ICodeEditorViewState`), closed-tab
 * reopen stack, bulk close operations, and multi-group split layouts.
 */

import type { ICodeEditorViewState } from "../code-editor-types.js";
import {
  EventSignal,
  Uri,
  type EditorDisposable,
  type IEvent,
} from "../model/uri-events.js";

/** Maximum closed-tab history entries retained for {@link EditorTabGroupModel.reopenClosedTab}. */
const MAX_CLOSED_TAB_HISTORY = 32;

/** Input descriptor accepted by {@link EditorTabGroupModel.openTab}. */
export interface OpenEditorTabInput {
  readonly uri: Uri;
  /** Optional display title; defaults to the last path segment of `uri`. */
  readonly title?: string;
  /** Optional language identifier hint for UI badges/icons. */
  readonly languageId?: string;
  /** Open as a transient preview tab (replaced by the next preview open). */
  readonly preview?: boolean;
  /** Open immediately pinned to the left group. */
  readonly pinned?: boolean;
  /** Initial dirty state. */
  readonly dirty?: boolean;
  /** Optional saved editor view state to restore on activation. */
  readonly viewState?: ICodeEditorViewState;
  /** Activate immediately after opening; defaults to `true`. */
  readonly activate?: boolean;
}

/** Read-only snapshot of an open tab inside {@link EditorTabGroupModel}. */
export interface EditorTabEntry {
  readonly uri: Uri;
  readonly title: string;
  readonly languageId?: string;
  readonly dirty: boolean;
  readonly pinned: boolean;
  readonly preview: boolean;
  readonly viewState?: ICodeEditorViewState;
}

/** Change reason emitted by {@link EditorTabGroupModel.onDidChange}. */
export type EditorTabGroupChangeReason =
  | "open"
  | "activate"
  | "close"
  | "move"
  | "pin"
  | "dirty"
  | "title"
  | "view-state"
  | "reopen";

/** Event payload emitted by {@link EditorTabGroupModel.onDidChange}. */
export interface EditorTabGroupChangeEvent {
  readonly groupId: string;
  readonly reason: EditorTabGroupChangeReason;
  readonly activeUri: Uri | null;
}

/** Options accepted by {@link EditorTabGroupModel.closeAllTabs}. */
export interface CloseAllTabsOptions {
  /** Whether to also close pinned tabs; defaults to `false`. */
  readonly includePinned?: boolean;
}

/** Change event emitted by {@link EditorWorkbenchLayout.onDidChange}. */
export interface EditorWorkbenchChangeEvent {
  readonly reason:
    "split" | "create" | "remove" | "focus" | "move-tab" | "group";
  readonly activeGroupId: string;
}

interface MutableTabEntry {
  readonly uri: Uri;
  readonly key: string;
  title: string;
  languageId?: string;
  dirty: boolean;
  pinned: boolean;
  preview: boolean;
  viewState?: ICodeEditorViewState;
}

function defaultTitleForUri(uri: Uri): string {
  const path = uri.path || uri.toString();
  const slash = path.lastIndexOf("/");
  const base = slash >= 0 ? path.slice(slash + 1) : path;
  return base.length > 0 ? base : uri.toString();
}

function toKey(uri: Uri | string): string {
  return typeof uri === "string" ? Uri.parse(uri).toString() : uri.toString();
}

function snapshotTab(tab: MutableTabEntry): EditorTabEntry {
  return {
    uri: tab.uri,
    title: tab.title,
    languageId: tab.languageId,
    dirty: tab.dirty,
    pinned: tab.pinned,
    preview: tab.preview,
    viewState: tab.viewState,
  };
}

let transferTab: (
  source: EditorTabGroupModel,
  destination: EditorTabGroupModel,
  uri: Uri | string,
  focusDestination: () => void,
) => boolean;

/**
 * Manages a single strip of open document tabs with preview/permanent/pinned
 * semantics, MRU navigation, per-tab view-state storage, and reopen history.
 */
export class EditorTabGroupModel implements EditorDisposable {
  readonly id: string;
  readonly #tabs: MutableTabEntry[] = [];
  readonly #mru: string[] = [];
  readonly #closedStack: { tab: EditorTabEntry; index: number }[] = [];
  readonly #onDidChange = new EventSignal<EditorTabGroupChangeEvent>();
  #activeKey: string | null = null;

  /** Fires whenever tabs, active selection, metadata, or view states change. */
  readonly onDidChange: IEvent<EditorTabGroupChangeEvent> =
    this.#onDidChange.event;

  static {
    transferTab = (source, destination, uri, focusDestination) => {
      const key = toKey(uri);
      const index = source.#tabs.findIndex((tab) => tab.key === key);
      if (index < 0) return false;

      // Commit both group changes before a listener can change the layout.
      const tab = source.#takeTab(index);
      const moved = destination.#openTab({ ...tab, preview: false });
      focusDestination();
      source.#emit("close");
      if (destination.#tabs.includes(moved)) destination.#emit("open");
      return true;
    };
  }

  constructor(id = "group-1") {
    this.id = id;
  }

  /** Ordered snapshot of open tabs (pinned tabs always precede unpinned tabs). */
  get tabs(): readonly EditorTabEntry[] {
    return this.#tabs.map(snapshotTab);
  }

  /** Currently active tab, or `null` when the group is empty. */
  get activeTab(): EditorTabEntry | null {
    if (this.#activeKey === null) return null;
    const found = this.#tabs.find((t) => t.key === this.#activeKey);
    return found ? snapshotTab(found) : null;
  }

  /** Looks up a tab by {@link Uri} or URI string. */
  getTab(uri: Uri | string): EditorTabEntry | null {
    const key = toKey(uri);
    const found = this.#tabs.find((t) => t.key === key);
    return found ? snapshotTab(found) : null;
  }

  /** Opens a tab or activates/promotes an already open tab. */
  openTab(input: OpenEditorTabInput): EditorTabEntry {
    const opened = this.#openTab(input);
    this.#emit("open");
    return snapshotTab(opened);
  }

  #openTab(input: OpenEditorTabInput): MutableTabEntry {
    const key = input.uri.toString();
    for (let i = this.#closedStack.length - 1; i >= 0; i--) {
      if (this.#closedStack[i].tab.uri.toString() === key)
        this.#closedStack.splice(i, 1);
    }
    const shouldActivate = input.activate ?? true;
    const existing = this.#tabs.find((t) => t.key === key);
    if (existing) {
      if (input.title !== undefined) existing.title = input.title;
      if (input.languageId !== undefined)
        existing.languageId = input.languageId;
      if (input.dirty !== undefined) existing.dirty = input.dirty;
      if (input.viewState !== undefined) existing.viewState = input.viewState;
      if (input.preview === false || existing.dirty) existing.preview = false;
      if (input.pinned === true && !existing.pinned) {
        this.#applyPin(existing, true);
      }
      if (shouldActivate) this.#setActiveKey(existing.key);
      return existing;
    }

    const pinned = input.pinned === true;
    const preview = !pinned && input.dirty !== true && input.preview === true;
    const entry: MutableTabEntry = {
      uri: input.uri,
      key,
      title: input.title ?? defaultTitleForUri(input.uri),
      languageId: input.languageId,
      dirty: input.dirty === true,
      pinned,
      preview,
      viewState: input.viewState,
    };

    if (preview) {
      const prevIdx = this.#tabs.findIndex((t) => t.preview && !t.pinned);
      if (prevIdx >= 0) {
        const replaced = this.#tabs[prevIdx];
        this.#removeFromMru(replaced.key);
        this.#tabs[prevIdx] = entry;
        if (this.#activeKey === replaced.key) this.#setActiveKey(entry.key);
      } else {
        this.#tabs.push(entry);
      }
    } else if (pinned) {
      const insertAt = this.#countPinned();
      this.#tabs.splice(insertAt, 0, entry);
    } else {
      this.#tabs.push(entry);
    }

    if (shouldActivate || this.#activeKey === null) {
      this.#setActiveKey(entry.key);
    }
    return entry;
  }

  /** Activates an open tab by URI. Returns `false` if not open. */
  activateTab(uri: Uri | string): boolean {
    const key = toKey(uri);
    const found = this.#tabs.find((t) => t.key === key);
    if (!found) return false;
    this.#setActiveKey(found.key);
    this.#emit("activate");
    return true;
  }

  /** Activates the tab at zero-based `index`. Returns `false` if out of range. */
  activateIndex(index: number): boolean {
    const target = this.#tabs[index];
    if (!target) return false;
    this.#setActiveKey(target.key);
    this.#emit("activate");
    return true;
  }

  /** Cycles to the next tab in visual order (wrapping around). */
  activateNext(): EditorTabEntry | null {
    if (this.#tabs.length === 0) return null;
    const idx = this.#tabs.findIndex((t) => t.key === this.#activeKey);
    const nextIdx = idx < 0 ? 0 : (idx + 1) % this.#tabs.length;
    this.#setActiveKey(this.#tabs[nextIdx].key);
    this.#emit("activate");
    return snapshotTab(this.#tabs[nextIdx]);
  }

  /** Cycles to the previous tab in visual order (wrapping around). */
  activatePrevious(): EditorTabEntry | null {
    if (this.#tabs.length === 0) return null;
    const idx = this.#tabs.findIndex((t) => t.key === this.#activeKey);
    const prevIdx =
      idx <= 0 ? this.#tabs.length - 1 : (idx - 1) % this.#tabs.length;
    this.#setActiveKey(this.#tabs[prevIdx].key);
    this.#emit("activate");
    return snapshotTab(this.#tabs[prevIdx]);
  }

  /** Activates the tab `steps` entries back in MRU history (Ctrl+Tab). */
  activateMru(steps = 1): EditorTabEntry | null {
    if (this.#mru.length === 0) return null;
    const idx =
      ((steps % this.#mru.length) + this.#mru.length) % this.#mru.length;
    const key = this.#mru[idx];
    const target = this.#tabs.find((t) => t.key === key);
    if (!target) return null;
    this.#setActiveKey(target.key);
    this.#emit("activate");
    return snapshotTab(target);
  }

  /** Pins a tab to the left pinned section and promotes it out of preview mode. */
  pinTab(uri: Uri | string): boolean {
    const key = toKey(uri);
    const tab = this.#tabs.find((t) => t.key === key);
    if (!tab) return false;
    this.#applyPin(tab, true);
    this.#emit("pin");
    return true;
  }

  /** Unpins a pinned tab, moving it to the start of the unpinned section. */
  unpinTab(uri: Uri | string): boolean {
    const key = toKey(uri);
    const tab = this.#tabs.find((t) => t.key === key);
    if (!tab || !tab.pinned) return false;
    this.#applyPin(tab, false);
    this.#emit("pin");
    return true;
  }

  /** Updates the dirty flag of an open tab. */
  setDirty(uri: Uri | string, dirty: boolean): boolean {
    const tab = this.#tabs.find((t) => t.key === toKey(uri));
    if (!tab) return false;
    tab.dirty = dirty;
    if (dirty) tab.preview = false;
    this.#emit("dirty");
    return true;
  }

  /** Updates the display title of an open tab. */
  setTitle(uri: Uri | string, title: string): boolean {
    const tab = this.#tabs.find((t) => t.key === toKey(uri));
    if (!tab) return false;
    tab.title = title;
    this.#emit("title");
    return true;
  }

  /** Saves an {@link ICodeEditorViewState} snapshot on an open tab. */
  saveViewState(uri: Uri | string, viewState: ICodeEditorViewState): boolean {
    const tab = this.#tabs.find((t) => t.key === toKey(uri));
    if (!tab) return false;
    tab.viewState = viewState;
    this.#emit("view-state");
    return true;
  }

  /** Retrieves the saved {@link ICodeEditorViewState} for a tab, or `null`. */
  getViewState(uri: Uri | string): ICodeEditorViewState | null {
    const tab = this.#tabs.find((t) => t.key === toKey(uri));
    return tab?.viewState ?? null;
  }

  /** Moves a tab to `targetIndex`, clamped inside its pinned or unpinned band. */
  moveTab(uri: Uri | string, targetIndex: number): boolean {
    if (!Number.isFinite(targetIndex)) return false;
    const key = toKey(uri);
    const currentIdx = this.#tabs.findIndex((t) => t.key === key);
    if (currentIdx < 0) return false;
    const tab = this.#tabs[currentIdx];
    const pinnedCount = this.#countPinned();
    const minIdx = tab.pinned ? 0 : pinnedCount;
    const maxIdx = tab.pinned ? pinnedCount - 1 : this.#tabs.length - 1;
    const clamped = Math.max(minIdx, Math.min(maxIdx, Math.floor(targetIndex)));
    if (clamped === currentIdx) return true;
    this.#tabs.splice(currentIdx, 1);
    this.#tabs.splice(clamped, 0, tab);
    this.#emit("move");
    return true;
  }

  /** Closes a single tab by URI, activating the next MRU remaining tab. */
  closeTab(uri: Uri | string): boolean {
    const key = toKey(uri);
    const idx = this.#tabs.findIndex((t) => t.key === key);
    if (idx < 0) return false;
    this.#recordClosed(this.#takeTab(idx), idx);
    this.#emit("close");
    return true;
  }

  /** Closes all unpinned tabs except the tab identified by `uri`. */
  closeOtherTabs(uri: Uri | string): number {
    const keepKey = toKey(uri);
    return this.#closeMatching((t) => !t.pinned && t.key !== keepKey);
  }

  /** Closes all unpinned tabs visually to the right of `uri`. */
  closeTabsToRight(uri: Uri | string): number {
    const idx = this.#tabs.findIndex((t) => t.key === toKey(uri));
    if (idx < 0) return 0;
    return this.#closeMatching((t, i) => i > idx && !t.pinned);
  }

  /** Closes all non-dirty, unpinned tabs. */
  closeSavedTabs(): number {
    return this.#closeMatching((t) => !t.pinned && !t.dirty);
  }

  /** Closes all tabs (preserving pinned tabs unless `includePinned` is `true`). */
  closeAllTabs(options: CloseAllTabsOptions = {}): number {
    const includePinned = options.includePinned === true;
    return this.#closeMatching((t) => includePinned || !t.pinned);
  }

  /** Reopens the most recently closed tab at its prior position (Ctrl+Shift+T), or returns `null`. */
  reopenClosedTab(): EditorTabEntry | null {
    const entry = this.#closedStack.pop();
    if (!entry) return null;
    const { tab: last, index } = entry;
    const opened = this.openTab({
      uri: last.uri,
      title: last.title,
      languageId: last.languageId,
      pinned: last.pinned,
      dirty: last.dirty,
      viewState: last.viewState,
      preview: false,
    });
    this.moveTab(opened.uri, index);
    this.#emit("reopen");
    return this.getTab(opened.uri);
  }

  /** Releases internal listeners and tab state. */
  dispose(): void {
    this.#onDidChange.dispose();
    this.#tabs.length = 0;
    this.#mru.length = 0;
    this.#closedStack.length = 0;
    this.#activeKey = null;
  }

  #takeTab(index: number): MutableTabEntry {
    const [tab] = this.#tabs.splice(index, 1);
    this.#removeFromMru(tab.key);
    if (this.#activeKey === tab.key) this.#selectFallbackActive(index);
    return tab;
  }

  #countPinned(): number {
    let count = 0;
    for (const tab of this.#tabs) {
      if (tab.pinned) count++;
    }
    return count;
  }

  #applyPin(tab: MutableTabEntry, pinned: boolean): void {
    const currentIdx = this.#tabs.indexOf(tab);
    if (currentIdx < 0) return;
    this.#tabs.splice(currentIdx, 1);
    tab.pinned = pinned;
    if (pinned) tab.preview = false;
    const pinnedCount = this.#countPinned();
    this.#tabs.splice(pinnedCount, 0, tab);
  }

  #setActiveKey(key: string): void {
    this.#activeKey = key;
    this.#removeFromMru(key);
    this.#mru.unshift(key);
  }

  #removeFromMru(key: string): void {
    const idx = this.#mru.indexOf(key);
    if (idx >= 0) this.#mru.splice(idx, 1);
  }

  #recordClosed(tab: MutableTabEntry, index: number): void {
    this.#closedStack.push({ tab: snapshotTab(tab), index });
    if (this.#closedStack.length > MAX_CLOSED_TAB_HISTORY) {
      this.#closedStack.shift();
    }
  }

  #selectFallbackActive(closedIndex: number): void {
    const nextMru = this.#mru[0];
    if (nextMru !== undefined && this.#tabs.some((t) => t.key === nextMru)) {
      this.#activeKey = nextMru;
      return;
    }
    const neighbor =
      this.#tabs[Math.min(closedIndex, this.#tabs.length - 1)] ?? null;
    this.#activeKey = neighbor ? neighbor.key : null;
  }

  #closeMatching(
    predicate: (tab: MutableTabEntry, index: number) => boolean,
  ): number {
    const toRemove: { tab: MutableTabEntry; index: number }[] = [];
    for (let i = 0; i < this.#tabs.length; i++) {
      if (predicate(this.#tabs[i], i)) {
        toRemove.push({ tab: this.#tabs[i], index: i });
      }
    }
    if (toRemove.length === 0) return 0;

    const removeKeys = new Set(toRemove.map((entry) => entry.tab.key));
    for (const entry of toRemove) {
      this.#recordClosed(entry.tab, entry.index);
      this.#removeFromMru(entry.tab.key);
    }
    for (let i = this.#tabs.length - 1; i >= 0; i--) {
      if (removeKeys.has(this.#tabs[i].key)) {
        this.#tabs.splice(i, 1);
      }
    }
    if (this.#activeKey !== null && removeKeys.has(this.#activeKey)) {
      this.#selectFallbackActive(0);
    }
    this.#emit("close");
    return toRemove.length;
  }

  #emit(reason: EditorTabGroupChangeReason): void {
    const active = this.activeTab;
    this.#onDidChange.fire({
      groupId: this.id,
      reason,
      activeUri: active ? active.uri : null,
    });
  }
}

/**
 * Coordinates one or more split {@link EditorTabGroupModel} panes with active
 * group focus, splitting, cross-group tab moves, and URI lookup.
 */
export class EditorWorkbenchLayout implements EditorDisposable {
  readonly #groups: EditorTabGroupModel[] = [];
  readonly #subs = new Map<string, EditorDisposable>();
  readonly #onDidChange = new EventSignal<EditorWorkbenchChangeEvent>();
  #activeGroupId: string;
  #nextId = 1;

  /** Fires whenever split groups or their tabs change. */
  readonly onDidChange: IEvent<EditorWorkbenchChangeEvent> =
    this.#onDidChange.event;

  constructor() {
    const first = this.#registerGroup();
    this.#activeGroupId = first.id;
  }

  /** Ordered list of active editor tab groups. */
  get groups(): readonly EditorTabGroupModel[] {
    return [...this.#groups];
  }

  /** Currently focused {@link EditorTabGroupModel}. */
  get activeGroup(): EditorTabGroupModel {
    const found = this.#groups.find((g) => g.id === this.#activeGroupId);
    return found ?? this.#groups[0];
  }

  /** Creates and focuses a new empty editor group. */
  createGroup(): EditorTabGroupModel {
    const group = this.#registerGroup();
    this.#activeGroupId = group.id;
    this.#onDidChange.fire({
      reason: "create",
      activeGroupId: this.#activeGroupId,
    });
    return group;
  }

  /** Splits the active group, cloning its active tab (if any) into the new group. */
  splitActiveGroup(): EditorTabGroupModel {
    const currentTab = this.activeGroup.activeTab;
    const next = this.#registerGroup();
    if (currentTab) {
      next.openTab({
        uri: currentTab.uri,
        title: currentTab.title,
        languageId: currentTab.languageId,
        dirty: currentTab.dirty,
        viewState: currentTab.viewState,
        preview: false,
      });
    }
    this.#activeGroupId = next.id;
    this.#onDidChange.fire({
      reason: "split",
      activeGroupId: this.#activeGroupId,
    });
    return next;
  }

  /** Focuses an existing group by ID. Returns `false` if not found. */
  focusGroup(groupId: string): boolean {
    if (!this.#groups.some((g) => g.id === groupId)) return false;
    this.#activeGroupId = groupId;
    this.#onDidChange.fire({
      reason: "focus",
      activeGroupId: this.#activeGroupId,
    });
    return true;
  }

  /** Removes a split group when more than one group exists. */
  removeGroup(groupId: string): boolean {
    if (this.#groups.length <= 1) return false;
    const idx = this.#groups.findIndex((g) => g.id === groupId);
    if (idx < 0) return false;
    const [removed] = this.#groups.splice(idx, 1);
    this.#subs.get(removed.id)?.dispose();
    this.#subs.delete(removed.id);
    removed.dispose();
    if (this.#activeGroupId === removed.id) {
      this.#activeGroupId = this.#groups[Math.max(0, idx - 1)].id;
    }
    this.#onDidChange.fire({
      reason: "remove",
      activeGroupId: this.#activeGroupId,
    });
    return true;
  }

  /** Moves a tab from `fromGroupId` into `toGroupId` and focuses `toGroupId`. */
  moveTabToGroup(
    uri: Uri | string,
    fromGroupId: string,
    toGroupId: string,
  ): boolean {
    const src = this.#groups.find((g) => g.id === fromGroupId);
    const dst = this.#groups.find((g) => g.id === toGroupId);
    if (!src || !dst || src === dst) return false;
    if (
      !transferTab(src, dst, uri, () => {
        this.#activeGroupId = dst.id;
      })
    )
      return false;
    this.#onDidChange.fire({
      reason: "move-tab",
      activeGroupId: this.#activeGroupId,
    });
    return this.#groups.includes(dst) && dst.getTab(uri) !== null;
  }

  /** Finds the first group containing an open tab for `uri`. */
  findTabByUri(
    uri: Uri | string,
  ): { group: EditorTabGroupModel; tab: EditorTabEntry } | null {
    for (const group of this.#groups) {
      const tab = group.getTab(uri);
      if (tab) return { group, tab };
    }
    return null;
  }

  /** Disposes all managed groups and listeners. */
  dispose(): void {
    for (const sub of this.#subs.values()) sub.dispose();
    this.#subs.clear();
    for (const group of this.#groups) group.dispose();
    this.#groups.length = 0;
    this.#onDidChange.dispose();
  }

  #registerGroup(): EditorTabGroupModel {
    const group = new EditorTabGroupModel(`group-${this.#nextId++}`);
    this.#groups.push(group);
    const sub = group.onDidChange(() => {
      this.#onDidChange.fire({
        reason: "group",
        activeGroupId: this.#activeGroupId,
      });
    });
    this.#subs.set(group.id, sub);
    return group;
  }
}
