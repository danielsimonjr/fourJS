import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
} from "./model/uri-events.js";

/** A named, ordered collection of immutable scene items. */
export interface SceneEditorProject<T extends { id: string }> {
  /** Project title shown by the host editor. */
  readonly name: string;
  /** Items in display order, each with a unique, nonblank ID. */
  readonly items: readonly T[];
}

/** History retains the selected item from its own version of the project. */
interface Snapshot<T extends { id: string }> extends SceneEditorProject<T> {
  readonly selected: T | null;
}

/** Validate incoming IDs before committing any part of a change. */
function checkId(id: string): void {
  if (typeof id !== "string" || !id.trim()) {
    throw new TypeError("A scene item needs a nonblank string ID.");
  }
}

/** Take ownership of the item list while sharing immutable item values. */
function openProject<T extends { id: string }>(
  project: SceneEditorProject<T>,
): Snapshot<T> {
  const items = Object.freeze([...project.items]);
  const ids = new Set<string>();
  for (const { id } of items) {
    checkId(id);
    if (ids.has(id)) throw new Error(`Duplicate scene item ID: ${id}`);
    ids.add(id);
  }
  return { name: project.name, items, selected: items[0] ?? null };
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
> implements EditorDisposable {
  readonly #changes = new EventSignal<void>();
  readonly #historyLimit: number;
  readonly #history: Snapshot<T>[];
  #cursor = 0;

  /** Subscribe to completed edits, selection changes, undos and redos. */
  readonly onDidChange: IEvent<void> = this.#changes.event;

  /**
   * Open a project with its first item selected. The history limit counts
   * undo steps in addition to the current state. Zero disables history.
   */
  constructor(project: SceneEditorProject<T>, historyLimit = 100) {
    if (!Number.isSafeInteger(historyLimit) || historyLimit < 0) {
      throw new RangeError("historyLimit must be a nonnegative safe integer.");
    }
    this.#historyLimit = historyLimit;
    this.#history = [openProject(project)];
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
    if (name !== this.name) this.#commit({ ...this.#current, name });
  }

  /** Append an item with a new ID and select it. */
  add(item: T): void {
    checkId(item.id);
    if (this.items.some(({ id }) => id === item.id)) {
      throw new Error(`Duplicate scene item ID: ${item.id}`);
    }
    this.#commit({
      name: this.name,
      items: Object.freeze([...this.items, item]),
      selected: item,
    });
  }

  /** Replace one complete item by ID, keeping its position in the list. */
  update(item: T): void {
    const index = this.#indexOf(item.id);
    const previous = this.items[index];
    if (item === previous) return;
    const items = this.items.slice();
    items[index] = item;
    this.#commit({
      name: this.name,
      items: Object.freeze(items),
      selected: this.selected === previous ? item : this.selected,
    });
  }

  /** Removing the selection selects its next neighbor, then its previous one if last. */
  remove(id: string): void {
    const index = this.#indexOf(id);
    const items = this.items.slice();
    const [removed] = items.splice(index, 1);
    this.#commit({
      name: this.name,
      items: Object.freeze(items),
      selected:
        this.selected === removed
          ? (items[index] ?? items[index - 1] ?? null)
          : this.selected,
    });
  }

  /** Open another project as one undoable edit, selecting its first item. */
  replace(project: SceneEditorProject<T>): void {
    this.#commit(openProject(project));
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
  get #current(): Snapshot<T> {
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
  #commit(next: Snapshot<T>): void {
    if (!this.#history.length)
      throw new Error("Scene editor session is disposed.");
    this.#history.length = this.#cursor + 1;
    this.#history.push(next);
    if (this.#cursor === this.#historyLimit) this.#history.shift();
    else this.#cursor++;
    this.#changes.fire();
  }
}
