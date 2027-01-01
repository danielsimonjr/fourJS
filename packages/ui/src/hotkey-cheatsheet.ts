/**
 * Searchable keyboard shortcut cheat sheet & live rebinding widget for
 * `@fourjs/ui` with canonical chord normalization, conflict detection,
 * category filtering, and JSON-safe user override export/import.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { Vector2 } from "@fourjs/math";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Initial descriptor for a keyboard shortcut binding. */
export interface HotkeyBindingInit {
  readonly id: string;
  readonly category: string;
  readonly label: string;
  readonly keys: string;
  readonly when?: string;
  readonly editable?: boolean;
}

/** Resolved shortcut binding record exposed by {@link HotkeyCheatsheetWidget}. */
export interface HotkeyBinding {
  readonly id: string;
  readonly category: string;
  readonly label: string;
  readonly keys: string;
  readonly defaultKeys: string;
  readonly when: string;
  readonly editable: boolean;
  readonly customized: boolean;
}

/** Detected shortcut collision between two or more bindings. */
export interface HotkeyConflict {
  readonly keys: string;
  readonly when: string;
  readonly bindingIds: readonly string[];
}

/** Change reason emitted on {@link HotkeyCheatsheetWidget}. */
export type HotkeyCheatsheetChangeReason =
  "rebind" | "reset" | "filter" | "category";

/** Event payload emitted when shortcuts or filters change. */
export interface HotkeyCheatsheetChangeEvent {
  readonly reason: HotkeyCheatsheetChangeReason;
  readonly conflictCount: number;
}

/** Configuration options for {@link HotkeyCheatsheetWidget}. */
export interface HotkeyCheatsheetOptions extends UIWidgetOptions {
  readonly bindings: readonly HotkeyBindingInit[];
  readonly onChange?: (event: HotkeyCheatsheetChangeEvent) => void;
}

const MODIFIER_ORDER: Readonly<Record<string, number>> = {
  ctrl: 0,
  control: 0,
  alt: 1,
  option: 1,
  shift: 2,
  meta: 3,
  cmd: 3,
  command: 3,
};

const MODIFIER_CANONICAL: Readonly<Record<string, string>> = {
  ctrl: "Ctrl",
  control: "Ctrl",
  alt: "Alt",
  option: "Alt",
  shift: "Shift",
  meta: "Meta",
  cmd: "Meta",
  command: "Meta",
};

/** `KeyboardEvent.key` names with inner capitals, by lowercase name. */
const KEY_NAMES: ReadonlyMap<string, string> = new Map(
  [
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "PageUp",
    "PageDown",
    "CapsLock",
    "NumLock",
    "ScrollLock",
    "PrintScreen",
    "ContextMenu",
  ].map((name) => [name.toLowerCase(), name]),
);

/**
 * Normalizes a keyboard chord string (e.g. `"shift + ctrl + s"`) into canonical
 * modifier-ordered form (`"Ctrl+Shift+S"`). Named keys use the spelling of
 * `KeyboardEvent.key`, such as `ArrowUp`. A final `+` is the plus key, as in
 * `"Ctrl++"`.
 */
export function normalizeHotkeyChord(chord: string): string {
  return parseHotkeyChord(chord).normalized;
}

function parseHotkeyChord(chord: string): {
  normalized: string;
  keyCount: number;
} {
  const trimmed = chord.trim();
  const plusKey = /(^|\+\s*)\+$/.test(trimmed);
  const parts = (plusKey ? trimmed.slice(0, -1) : trimmed)
    .split("+")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  if (plusKey) parts.push("+");
  const modifiers = new Map<number, string>();
  const keys: string[] = [];

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (Object.hasOwn(MODIFIER_ORDER, lower)) {
      modifiers.set(MODIFIER_ORDER[lower], MODIFIER_CANONICAL[lower]);
    } else if (part.length === 1) {
      keys.push(part.toUpperCase());
    } else {
      keys.push(KEY_NAMES.get(lower) ?? part[0].toUpperCase() + lower.slice(1));
    }
  }

  const orderedMods = Array.from(modifiers.entries())
    .sort((a, b) => a[0] - b[0])
    .map((entry) => entry[1]);
  return {
    normalized: [...orderedMods, ...keys].join("+"),
    keyCount: keys.length,
  };
}

interface MutableBinding {
  readonly id: string;
  readonly category: string;
  readonly label: string;
  keys: string;
  readonly defaultKeys: string;
  readonly when: string;
  readonly editable: boolean;
}

/**
 * Retained-mode keyboard shortcut cheat sheet and live rebinding editor widget.
 */
export class HotkeyCheatsheetWidget extends UIWidget {
  readonly #bindings: MutableBinding[];
  readonly #byId = new Map<string, MutableBinding>();
  readonly #listeners = new Set<(event: HotkeyCheatsheetChangeEvent) => void>();
  #filter = "";
  #activeCategory: string | null = null;

  constructor(options: HotkeyCheatsheetOptions) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: "Keyboard Shortcuts",
      },
    });
    this.#bindings = options.bindings.map((b) => {
      const normalized = normalizeHotkeyChord(b.keys);
      const entry: MutableBinding = {
        id: b.id,
        category: b.category,
        label: b.label,
        keys: normalized,
        defaultKeys: normalized,
        when: b.when?.trim() ?? "",
        editable: b.editable ?? true,
      };
      this.#byId.set(entry.id, entry);
      return entry;
    });
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }
    this.addSubscription(() => {
      this.#listeners.clear();
    });
  }

  /** Sorted distinct shortcut category names. */
  get categories(): readonly string[] {
    return Array.from(new Set(this.#bindings.map((b) => b.category))).sort();
  }

  /** Active case-insensitive search query. */
  get filter(): string {
    return this.#filter;
  }

  /** Active category filter, or `null` when all categories are shown. */
  get activeCategory(): string | null {
    return this.#activeCategory;
  }

  /** Subscribes to shortcut rebinding and filter changes. */
  subscribe(
    listener: (event: HotkeyCheatsheetChangeEvent) => void,
  ): Unsubscribe {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Returns the resolved binding for `id`, or `null` if unknown. */
  getBinding(id: string): HotkeyBinding | null {
    const b = this.#byId.get(id);
    return b ? this.#snapshot(b) : null;
  }

  /** Rebinds an editable shortcut to `newKeys` (normalized). Returns `true` if updated. */
  rebind(id: string, newKeys: string): boolean {
    const b = this.#byId.get(id);
    if (!b || !b.editable) return false;
    if (typeof newKeys !== "string") return false;
    const { normalized, keyCount } = parseHotkeyChord(newKeys);
    if (keyCount !== 1 || normalized === b.keys) return false;
    b.keys = normalized;
    this.#emit("rebind");
    return true;
  }

  /** Restores a single shortcut to its default chord. */
  resetBinding(id: string): boolean {
    const b = this.#byId.get(id);
    if (!b || b.keys === b.defaultKeys) return false;
    b.keys = b.defaultKeys;
    this.#emit("reset");
    return true;
  }

  /** Restores all shortcuts to their default chords. */
  resetAllBindings(): void {
    let changed = false;
    for (const b of this.#bindings) {
      if (b.keys !== b.defaultKeys) {
        b.keys = b.defaultKeys;
        changed = true;
      }
    }
    if (changed) this.#emit("reset");
  }

  /**
   * Detects conflicting shortcuts sharing the same normalized chord within the
   * same `when` context (or overlapping with a global empty `when` context).
   */
  detectConflicts(): readonly HotkeyConflict[] {
    const byChord = new Map<string, MutableBinding[]>();
    for (const b of this.#bindings) {
      const list = byChord.get(b.keys) ?? [];
      list.push(b);
      byChord.set(b.keys, list);
    }

    const conflicts: HotkeyConflict[] = [];
    for (const [keys, group] of byChord.entries()) {
      if (group.length < 2) continue;
      const byContext = new Map<string, MutableBinding[]>();
      const globals: MutableBinding[] = [];
      for (const b of group) {
        if (b.when === "") {
          globals.push(b);
        } else {
          const list = byContext.get(b.when) ?? [];
          list.push(b);
          byContext.set(b.when, list);
        }
      }
      if (globals.length >= 2) {
        conflicts.push({
          keys,
          when: "",
          bindingIds: globals.map((b) => b.id),
        });
      }
      for (const [when, ctxGroup] of byContext.entries()) {
        const combined = [...globals, ...ctxGroup];
        if (combined.length >= 2) {
          conflicts.push({
            keys,
            when,
            bindingIds: combined.map((b) => b.id),
          });
        }
      }
    }
    return conflicts;
  }

  /** Sets the case-insensitive filter matching label, category, ID, or keys. */
  setFilter(query: string): void {
    const next = query.trim().toLowerCase();
    if (this.#filter === next) return;
    this.#filter = next;
    this.#emit("filter");
  }

  /** Restricts visible bindings to `category` (or clears with `null`). */
  setCategory(category: string | null): void {
    if (this.#activeCategory === category) return;
    this.#activeCategory = category;
    this.#emit("category");
  }

  /** Returns visible bindings matching the active category and search query. */
  getFilteredBindings(): readonly HotkeyBinding[] {
    return this.#bindings
      .filter((b) => {
        if (
          this.#activeCategory !== null &&
          b.category !== this.#activeCategory
        ) {
          return false;
        }
        if (this.#filter.length > 0) {
          const hay =
            `${b.label} ${b.category} ${b.id} ${b.keys}`.toLowerCase();
          return hay.includes(this.#filter);
        }
        return true;
      })
      .map((b) => this.#snapshot(b));
  }

  /** Exports only customized shortcut overrides as a plain JSON-safe record. */
  exportOverrides(): Record<string, string> {
    const overrides: [string, string][] = [];
    for (const b of this.#bindings) {
      if (b.keys !== b.defaultKeys) overrides.push([b.id, b.keys]);
    }
    return Object.fromEntries(overrides);
  }

  /** Applies validated user shortcut overrides to editable bindings as a single update. */
  importOverrides(overrides: Readonly<Record<string, string>>): void {
    if (
      overrides === null ||
      typeof overrides !== "object" ||
      Array.isArray(overrides)
    ) {
      throw new TypeError(
        "Shortcut overrides must be an object containing chord strings",
      );
    }
    const updates: Array<readonly [MutableBinding, string]> = [];
    for (const [id, keys] of Object.entries(overrides)) {
      if (typeof keys !== "string")
        throw new TypeError(`Shortcut "${id}" must have a string chord`);
      const binding = this.#byId.get(id);
      if (!binding || !binding.editable) continue;
      const { normalized, keyCount } = parseHotkeyChord(keys);
      if (keyCount !== 1)
        throw new RangeError(`Shortcut "${id}" requires one non-modifier key`);
      if (normalized !== binding.keys) updates.push([binding, normalized]);
    }
    for (const [binding, keys] of updates) binding.keys = keys;
    if (updates.length > 0) this.#emit("rebind");
  }

  public override measureIntrinsic(out: Vector2): void {
    const rows = Math.max(4, Math.min(16, this.#bindings.length));
    out.set(360, rows * 28 + 40);
  }

  #snapshot(b: MutableBinding): HotkeyBinding {
    return {
      id: b.id,
      category: b.category,
      label: b.label,
      keys: b.keys,
      defaultKeys: b.defaultKeys,
      when: b.when,
      editable: b.editable,
      customized: b.keys !== b.defaultKeys,
    };
  }

  #emit(reason: HotkeyCheatsheetChangeReason): void {
    this.notifyContentChange();
    const event: HotkeyCheatsheetChangeEvent = {
      reason,
      conflictCount: this.detectConflicts().length,
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
