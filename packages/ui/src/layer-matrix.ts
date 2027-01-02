/**
 * Named 32-bit layer mask and symmetric N x N collision-matrix widget for
 * `@fourjs/ui`, supporting visibility/render layer bitmasks and physics
 * collision-group matrices with keyboard grid navigation.
 */

import type { Unsubscribe } from "@fourjs/core";
import type { SceneKeyEvent } from "@fourjs/input";
import type { Vector2 } from "@fourjs/math";
import { requireFinite } from "./numbers.js";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Named bit layer definition (indices `0..31`). */
export interface LayerDefinition {
  readonly index: number;
  readonly name: string;
  readonly description?: string;
  readonly locked?: boolean;
}

/** Focused row/column cell inside the collision matrix grid. */
export interface LayerMatrixCell {
  readonly row: number;
  readonly col: number;
}

/** Serializable snapshot of {@link LayerMatrixWidget} state. */
export interface LayerMatrixSnapshot {
  readonly mask: number;
  readonly collisionMasks: readonly number[];
}

/** Event payload emitted when a mask, collision pair, or focused cell changes. */
export interface LayerMatrixChangeEvent {
  readonly widget: LayerMatrixWidget;
  readonly kind: "mask" | "matrix" | "all";
  readonly snapshot: LayerMatrixSnapshot;
}

/** Configuration options for {@link LayerMatrixWidget}. */
export interface LayerMatrixWidgetOptions extends UIWidgetOptions {
  readonly layers: readonly LayerDefinition[];
  readonly initialMask?: number;
  readonly defaultCollideAll?: boolean;
  readonly onChange?: (event: LayerMatrixChangeEvent) => void;
}

const MAX_LAYERS = 32;

function requireLayerIndex(index: number): number {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_LAYERS) {
    throw new RangeError(
      `LayerMatrixWidget layer index must be an integer in 0..31 (got ${index})`,
    );
  }
  return index;
}

function bitOf(index: number): number {
  return (1 << index) >>> 0;
}

/**
 * Retained-mode layer bitmask and symmetric collision-matrix editor widget.
 */
export class LayerMatrixWidget extends UIWidget {
  readonly #layers: readonly LayerDefinition[];
  readonly #layerByIndex = new Map<number, LayerDefinition>();
  #mask: number;
  readonly #collisionMasks: Uint32Array;
  #focusedRow = 0;
  #focusedCol = 0;
  readonly #listeners = new Set<(event: LayerMatrixChangeEvent) => void>();

  constructor(options: LayerMatrixWidgetOptions) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "grid",
        label: "Layer Matrix",
      },
    });

    const validated: LayerDefinition[] = [];
    for (const def of options.layers) {
      const idx = requireLayerIndex(def.index);
      if (this.#layerByIndex.has(idx)) {
        throw new RangeError(
          `LayerMatrixWidget layer index ${idx} is configured twice`,
        );
      }
      const copy: LayerDefinition = {
        index: idx,
        name: def.name,
        description: def.description,
        locked: def.locked,
      };
      this.#layerByIndex.set(idx, copy);
      validated.push(copy);
    }
    this.#layers = validated;
    this.#mask = (options.initialMask ?? 0) >>> 0;
    this.#collisionMasks = new Uint32Array(MAX_LAYERS);
    this.#initMatrix(options.defaultCollideAll ?? true);

    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }

    this.addSubscription(() => {
      this.#listeners.clear();
    });
    this.addSubscription(
      this.on("keydown", (event: SceneKeyEvent) => {
        if (event.target !== this || this.disabled || !this.enabled) return;
        if (this.#layers.length === 0) return;
        const count = this.#layers.length;
        if (event.key === "ArrowUp") {
          this.setFocusedCell(
            (this.#focusedRow - 1 + count) % count,
            this.#focusedCol,
          );
          event.preventDefault();
        } else if (event.key === "ArrowDown") {
          this.setFocusedCell((this.#focusedRow + 1) % count, this.#focusedCol);
          event.preventDefault();
        } else if (event.key === "ArrowLeft") {
          this.setFocusedCell(
            this.#focusedRow,
            (this.#focusedCol - 1 + count) % count,
          );
          event.preventDefault();
        } else if (event.key === "ArrowRight") {
          this.setFocusedCell(this.#focusedRow, (this.#focusedCol + 1) % count);
          event.preventDefault();
        } else if (event.key === " " || event.key === "Enter") {
          const a = this.#layers[this.#focusedRow].index;
          const b = this.#layers[this.#focusedCol].index;
          this.toggleCollision(a, b);
          event.preventDefault();
        }
      }),
    );
  }

  /** Configured layer definitions. */
  get layerDefinitions(): readonly LayerDefinition[] {
    return this.#layers;
  }

  /** Current 32-bit unsigned single-mask value. */
  get mask(): number {
    return this.#mask;
  }

  /** Currently focused grid cell (indices into {@link layers}). */
  get focusedCell(): LayerMatrixCell {
    return { row: this.#focusedRow, col: this.#focusedCol };
  }

  /** Subscribes to mask, collision-matrix, and focus changes. */
  subscribe(listener: (event: LayerMatrixChangeEvent) => void): Unsubscribe {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Moves keyboard grid focus to `(row, col)` clamped to valid layer indices. */
  setFocusedCell(row: number, col: number): void {
    const max = Math.max(0, this.#layers.length - 1);
    const clamp = (name: string, value: number): number =>
      Math.max(
        0,
        Math.min(
          max,
          Math.floor(requireFinite("LayerMatrixWidget", name, value)),
        ),
      );
    const nextRow = clamp("row", row);
    const nextCol = clamp("col", col);
    if (this.#focusedRow === nextRow && this.#focusedCol === nextCol) return;
    this.#focusedRow = nextRow;
    this.#focusedCol = nextCol;
    this.#emit("all");
  }

  /** Returns `true` if `layerIndex` is enabled in the single mask. */
  isLayerEnabled(layerIndex: number): boolean {
    const idx = requireLayerIndex(layerIndex);
    return (this.#mask & bitOf(idx)) !== 0;
  }

  /** Enables or disables a single unlocked layer bit. */
  setLayerEnabled(layerIndex: number, enabled: boolean): void {
    const idx = requireLayerIndex(layerIndex);
    if (this.#layerByIndex.get(idx)?.locked) return;
    const bit = bitOf(idx);
    const next = enabled ? (this.#mask | bit) >>> 0 : (this.#mask & ~bit) >>> 0;
    if (next === this.#mask) return;
    this.#mask = next;
    this.#emit("mask");
  }

  /** Toggles a single unlocked layer bit. */
  toggleLayer(layerIndex: number): void {
    this.setLayerEnabled(layerIndex, !this.isLayerEnabled(layerIndex));
  }

  /** Enables all unlocked configured layers in the single mask. */
  enableAll(): void {
    let next = this.#mask;
    for (const layer of this.#layers) {
      if (!layer.locked) next = (next | bitOf(layer.index)) >>> 0;
    }
    if (next === this.#mask) return;
    this.#mask = next;
    this.#emit("mask");
  }

  /** Disables all unlocked configured layers in the single mask. */
  disableAll(): void {
    let next = this.#mask;
    for (const layer of this.#layers) {
      if (!layer.locked) next = (next & ~bitOf(layer.index)) >>> 0;
    }
    if (next === this.#mask) return;
    this.#mask = next;
    this.#emit("mask");
  }

  /** Inverts all unlocked configured layers in the single mask. */
  invertMask(): void {
    let next = this.#mask;
    for (const layer of this.#layers) {
      if (!layer.locked) next = (next ^ bitOf(layer.index)) >>> 0;
    }
    if (next === this.#mask) return;
    this.#mask = next;
    this.#emit("mask");
  }

  /** Returns the names of all configured layers enabled in the single mask. */
  getEnabledLayerNames(): readonly string[] {
    return this.#layers
      .filter((layer) => (this.#mask & bitOf(layer.index)) !== 0)
      .map((layer) => layer.name);
  }

  /** Returns the unsigned 32-bit collision mask for `layerIndex`. */
  getCollisionMask(layerIndex: number): number {
    return this.#collisionMasks[requireLayerIndex(layerIndex)];
  }

  /** Returns `true` when layers `a` and `b` collide in the symmetric matrix. */
  canCollide(a: number, b: number): boolean {
    const ia = requireLayerIndex(a);
    const ib = requireLayerIndex(b);
    return (this.#collisionMasks[ia] & bitOf(ib)) !== 0;
  }

  /** Sets the symmetric collision flag between layers `a` and `b`. */
  setCollision(a: number, b: number, enabled: boolean): void {
    const ia = requireLayerIndex(a);
    const ib = requireLayerIndex(b);
    const before = this.canCollide(ia, ib);
    if (before === enabled) return;
    if (enabled) {
      this.#collisionMasks[ia] = (this.#collisionMasks[ia] | bitOf(ib)) >>> 0;
      this.#collisionMasks[ib] = (this.#collisionMasks[ib] | bitOf(ia)) >>> 0;
    } else {
      this.#collisionMasks[ia] = (this.#collisionMasks[ia] & ~bitOf(ib)) >>> 0;
      this.#collisionMasks[ib] = (this.#collisionMasks[ib] & ~bitOf(ia)) >>> 0;
    }
    this.#emit("matrix");
  }

  /** Toggles the symmetric collision relationship between layers `a` and `b`. */
  toggleCollision(a: number, b: number): void {
    this.setCollision(a, b, !this.canCollide(a, b));
  }

  /** Replaces `layerIndex`'s collision mask and mirrors all 32 bits symmetrically. */
  setCollisionMask(layerIndex: number, mask: number): void {
    const ia = requireLayerIndex(layerIndex);
    const nextMask = mask >>> 0;
    this.#collisionMasks[ia] = nextMask;
    for (let ib = 0; ib < MAX_LAYERS; ib++) {
      if (ib === ia) continue;
      if ((nextMask & bitOf(ib)) !== 0) {
        this.#collisionMasks[ib] = (this.#collisionMasks[ib] | bitOf(ia)) >>> 0;
      } else {
        this.#collisionMasks[ib] =
          (this.#collisionMasks[ib] & ~bitOf(ia)) >>> 0;
      }
    }
    this.#emit("matrix");
  }

  /** Resets the entire collision matrix to all-enabled or all-disabled. */
  resetMatrix(defaultCollideAll = true): void {
    this.#initMatrix(defaultCollideAll);
    this.#emit("matrix");
  }

  /** Captures an immutable snapshot of the single mask and collision matrix. */
  getSnapshot(): LayerMatrixSnapshot {
    return {
      mask: this.#mask,
      collisionMasks: Array.from(this.#collisionMasks),
    };
  }

  /**
   * Restores the single mask and collision matrix from a snapshot. Rows that
   * the snapshot omits become empty. Throws a `RangeError`, and changes nothing,
   * when the matrix is not symmetric.
   */
  loadSnapshot(snapshot: LayerMatrixSnapshot): void {
    const rows = new Uint32Array(MAX_LAYERS);
    rows.set(snapshot.collisionMasks.slice(0, MAX_LAYERS));
    for (let a = 0; a < MAX_LAYERS; a++) {
      for (let b = 0; b < a; b++) {
        if (((rows[a] >>> b) & 1) !== ((rows[b] >>> a) & 1)) {
          throw new RangeError(
            `LayerMatrixWidget snapshot is not symmetric for layers ${b} and ${a}`,
          );
        }
      }
    }
    this.#mask = snapshot.mask >>> 0;
    this.#collisionMasks.set(rows);
    this.#emit("all");
  }

  public override measureIntrinsic(out: Vector2): void {
    const n = Math.max(1, this.#layers.length);
    const cell = 24;
    out.set(120 + n * cell, 32 + n * cell);
  }

  #initMatrix(collideAll: boolean): void {
    const activeBits = collideAll
      ? this.#layers.reduce((acc, l) => (acc | bitOf(l.index)) >>> 0, 0)
      : 0;
    this.#collisionMasks.fill(0);
    if (collideAll) {
      for (const layer of this.#layers) {
        this.#collisionMasks[layer.index] = activeBits;
      }
    }
  }

  #emit(kind: "mask" | "matrix" | "all"): void {
    this.notifyContentChange();
    const event: LayerMatrixChangeEvent = {
      widget: this,
      kind,
      snapshot: this.getSnapshot(),
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
