import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
} from "./model/uri-events.js";

/** A named, ordered collection of immutable scene items. */
export interface SceneEditorProject<T extends { id: string }, S = unknown> {
  /** Project title shown by the host editor. */
  readonly name: string;
  /** Items in display order, each with a unique, nonblank ID. */
  readonly items: readonly T[];
  /** Optional immutable, host-defined scene settings. */
  readonly settings?: S;
}

/** History retains the selected item from its own version of the project. */
export interface SceneEditorSnapshot<
  T extends { id: string },
  S = unknown,
> extends SceneEditorProject<T, S> {
  /** Host-facing description of the change that produced this state. */
  readonly label: string;
  /** Item selected in this revision. */
  readonly selected: T | null;
}

/** Validate incoming IDs before committing any part of a change. */
function checkId(id: string): void {
  if (typeof id !== "string" || !id.trim()) {
    throw new TypeError("A scene item needs a nonblank string ID.");
  }
}

/** Take ownership of the item list while sharing immutable item values. */
function openProject<T extends { id: string }, S>(
  project: SceneEditorProject<T, S>,
  label: string,
  selectedId?: string | null,
): SceneEditorSnapshot<T, S> {
  const items = Object.freeze([...project.items]);
  const ids = new Set<string>();
  for (const { id } of items) {
    checkId(id);
    if (ids.has(id)) throw new Error(`Duplicate scene item ID: ${id}`);
    ids.add(id);
  }
  const selected =
    selectedId === undefined
      ? (items[0] ?? null)
      : selectedId === null
        ? null
        : items.find((item) => item.id === selectedId);
  if (selected === undefined) throw new Error("Unknown scene selection");
  return {
    name: project.name,
    items,
    selected,
    label,
    settings: project.settings,
  };
}

/**
 * Scene project state for a host's viewport, outliner and inspector.
 *
 * Supply immutable items and pass replacements to update(). Undo and redo
 * share unchanged item values, including their nested data. Selecting an item
 * changes the current snapshot without adding a step or erasing redo history.
 */
export class SceneEditorSession<
  T extends { id: string },
  S = unknown,
> implements EditorDisposable {
  readonly #changes = new EventSignal<void>();
  readonly #historyLimit: number;
  readonly #history: SceneEditorSnapshot<T, S>[];
  #cursor = 0;

  /** Subscribe to completed edits, selection changes, undos and redos. */
  readonly onDidChange: IEvent<void> = this.#changes.event;

  /**
   * Open a project with its first item selected. The history limit counts
   * undo steps in addition to the current state. Zero disables history.
   */
  constructor(project: SceneEditorProject<T, S>, historyLimit = 100) {
    if (!Number.isSafeInteger(historyLimit) || historyLimit < 0) {
      throw new RangeError("historyLimit must be a nonnegative safe integer.");
    }
    this.#historyLimit = historyLimit;
    this.#history = [openProject(project, "Initial state")];
  }

  /** The current project name. */
  get name(): string {
    return this.#current.name;
  }

  /** A stable, read-only list of the current immutable items. */
  get items(): readonly T[] {
    return this.#current.items;
  }

  /** The current selection, or null when nothing is selected. */
  get selected(): T | null {
    return this.#current.selected;
  }

  /** Host settings in the current revision, shared until replaced. */
  get settings(): S | undefined {
    return this.#current.settings;
  }

  /** Current zero-based revision index within the retained history. */
  get historyIndex(): number {
    return this.#cursor;
  }

  /** Detached list of revisions for a history panel or storage adapter. */
  get history(): readonly SceneEditorSnapshot<T, S>[] {
    return this.#history.map((state) => ({ ...state }));
  }

  /** Jump directly to a retained revision and emit one change. */
  goTo(index: number): void {
    if (!Number.isInteger(index) || !this.#history[index])
      throw new RangeError("Unknown scene revision");
    if (index === this.#cursor) return;
    this.#cursor = index;
    this.#changes.fire();
  }

  /** Discard undo and redo steps, keeping current settings and selection. */
  clearHistory(): void {
    const current = this.#current;
    this.#history.length = 1;
    this.#history[0] = { ...current, label: "Initial state" };
    this.#cursor = 0;
    this.#changes.fire();
  }

  /** Restore validated revisions atomically. The host validates item payloads. */
  restoreHistory(
    revisions: readonly SceneEditorSnapshot<T, S>[],
    index: number,
  ): void {
    if (!this.#history.length)
      throw new Error("Scene editor session is disposed.");
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= revisions.length ||
      revisions.length > this.#historyLimit + 1
    )
      throw new RangeError("Invalid scene history");
    const states = Array.from(revisions, (state) =>
      openProject(state, state.label, state.selected?.id ?? null),
    );
    this.#history.length = 0;
    for (const state of states) this.#history.push(state);
    this.#cursor = index;
    this.#changes.fire();
  }

  /** Replace settings without changing the current selection. */
  configure(settings: S, label = "Scene settings"): void {
    if (settings !== this.settings)
      this.#commit({ ...this.#current, settings, label });
  }

  /** Whether an earlier project snapshot is available. */
  get canUndo(): boolean {
    return this.#cursor > 0;
  }

  /** Whether a later project snapshot is available. */
  get canRedo(): boolean {
    return this.#cursor + 1 < this.#history.length;
  }

  /** Select a known item or clear the selection with null. */
  select(id: string | null): void {
    const selected = id === null ? null : this.items[this.#indexOf(id)];
    if (selected === this.selected) return;
    this.#history[this.#cursor] = { ...this.#current, selected };
    this.#changes.fire();
  }

  /** Change the project name, keeping the current item list and selection. */
  rename(name: string): void {
    if (name !== this.name)
      this.#commit({ ...this.#current, name, label: "Rename project" });
  }

  /** Append an item with a new ID and select it. */
  add(item: T, label = "Add object"): void {
    checkId(item.id);
    if (this.items.some(({ id }) => id === item.id)) {
      throw new Error(`Duplicate scene item ID: ${item.id}`);
    }
    this.#commit({
      name: this.name,
      settings: this.settings,
      label,
      items: Object.freeze([...this.items, item]),
      selected: item,
    });
  }

  /** Replace one complete item by ID, keeping its position in the list. */
  update(item: T, label = "Edit object"): void {
    const index = this.#indexOf(item.id);
    const previous = this.items[index];
    if (item === previous) return;
    const items = this.items.slice();
    items[index] = item;
    this.#commit({
      name: this.name,
      settings: this.settings,
      label,
      items: Object.freeze(items),
      selected: this.selected === previous ? item : this.selected,
    });
  }

  /** Removing the selection selects its next neighbor, then its previous one if last. */
  remove(id: string, label = "Remove object"): void {
    const index = this.#indexOf(id);
    const items = this.items.slice();
    const [removed] = items.splice(index, 1);
    this.#commit({
      name: this.name,
      settings: this.settings,
      label,
      items: Object.freeze(items),
      selected:
        this.selected === removed
          ? (items[index] ?? items[index - 1] ?? null)
          : this.selected,
    });
  }

  /** Open another project as one undoable edit, selecting its first item. */
  replace(
    project: SceneEditorProject<T, S>,
    selectedId?: string | null,
    label = "Open project",
  ): void {
    this.#commit(openProject(project, label, selectedId));
  }

  /** Restore the preceding project and selection when available. */
  undo(): void {
    if (!this.canUndo) return;
    this.#cursor--;
    this.#changes.fire();
  }

  /** Restore the next project and selection when available. */
  redo(): void {
    if (!this.canRedo) return;
    this.#cursor++;
    this.#changes.fire();
  }

  /** Release all snapshots and subscriptions. The host owns item resources. */
  dispose(): void {
    this.#changes.dispose();
    this.#history.length = 0;
    this.#cursor = 0;
  }

  /** Reject access after releasing the project. */
  get #current(): SceneEditorSnapshot<T, S> {
    const current = this.#history[this.#cursor];
    if (!current) throw new Error("Scene editor session is disposed.");
    return current;
  }

  /** Locate an existing item before editing or selecting it. */
  #indexOf(id: string): number {
    const index = this.items.findIndex((item) => item.id === id);
    if (index < 0) throw new Error(`Unknown scene item ID: ${id}`);
    return index;
  }

  /** Drop any redo branch and retain at most the requested number of undo steps. */
  #commit(next: SceneEditorSnapshot<T, S>): void {
    if (!this.#history.length)
      throw new Error("Scene editor session is disposed.");
    this.#history.length = this.#cursor + 1;
    this.#history.push(next);
    if (this.#cursor === this.#historyLimit) this.#history.shift();
    else this.#cursor++;
    this.#changes.fire();
  }
}
