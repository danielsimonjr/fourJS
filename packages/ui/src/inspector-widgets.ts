/**
 * Reusable inspector and scene-authoring controls for `@fourjs/ui`:
 * - {@link NumberInput}: numeric spin/scrub field with keyboard multipliers and unit formatting
 * - {@link ColorPicker}: HSV/RGB/Hex color widget backed by `@fourjs/math`
 * - {@link TreeView}: hierarchical collapsible outliner with ancestor-preserving filtering and WAI-ARIA keyboard navigation
 */

import type { SceneKeyEvent } from "@fourjs/input";
import {
  hsvToRGB,
  parseColorRGB,
  rgbToHSV,
  srgbToLinearRGB,
  type ColorHSV,
  type ColorRGB,
} from "@fourjs/math";

import { isActivationKey } from "./button.js";
import { requireFinite, requireNonNegative, resolveValue } from "./numbers.js";
import {
  UIWidget,
  type UIWidgetOptions,
  type WidgetAccessibilityItem,
  type WidgetAccessibilityValue,
} from "./widget.js";

/** Construction options for {@link NumberInput}. */
export interface NumberInputOptions extends UIWidgetOptions {
  /** Initial numeric value. Default `0`. */
  value?: number;
  /** Minimum allowed value. Default `-Infinity`. */
  min?: number;
  /** Maximum allowed value. Default `+Infinity`. */
  max?: number;
  /** Step increment (`0` for continuous). Default `0`. */
  step?: number;
  /** Fixed decimal places used by {@link NumberInput.formattedValue}. Default `2`. */
  precision?: number;
  /** Optional unit suffix appended to {@link NumberInput.formattedValue}. Default `""`. */
  unit?: string;
  /** Multiplier applied to pointer-scrub deltas. Default `1`. */
  scrubSensitivity?: number;
}

/**
 * Numeric spin/scrub input widget for scene transforms, material scalars, and
 * engineering parameters.
 */
export class NumberInput extends UIWidget {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly precision: number;
  readonly unit: string;
  readonly scrubSensitivity: number;
  #value: number;
  /** The unsnapped drag position, and the value that it resolved to. */
  #scrub = { target: 0, value: Number.NaN };

  constructor(options: NumberInputOptions = {}) {
    super({
      focusable: true,
      role: options.accessibility?.role ?? "spinbutton",
      ...options,
    });
    const min = options.min ?? Number.NEGATIVE_INFINITY;
    const max = options.max ?? Number.POSITIVE_INFINITY;
    if (
      Number.isNaN(min) ||
      Number.isNaN(max) ||
      min === Number.POSITIVE_INFINITY ||
      max === Number.NEGATIVE_INFINITY ||
      min > max
    ) {
      throw new RangeError(
        `NumberInput: min (${String(min)}) must be < +Infinity, max (${String(max)}) must be > -Infinity, and min <= max.`,
      );
    }
    const step = requireNonNegative("NumberInput", "step", options.step ?? 0);
    const precision = options.precision ?? 2;
    if (!Number.isInteger(precision) || precision < 0 || precision > 12) {
      throw new RangeError(
        `NumberInput: precision must be an integer in [0, 12]; got ${String(precision)}.`,
      );
    }
    const scrubSensitivity = requireFinite(
      "NumberInput",
      "scrubSensitivity",
      options.scrubSensitivity ?? 1,
    );
    if (scrubSensitivity <= 0) {
      throw new RangeError(
        `NumberInput: scrubSensitivity must be positive; got ${String(scrubSensitivity)}.`,
      );
    }
    this.min = min;
    this.max = max;
    this.step = step;
    this.precision = precision;
    this.unit = options.unit ?? "";
    this.scrubSensitivity = scrubSensitivity;
    const initial = requireFinite("NumberInput", "value", options.value ?? 0);
    this.#value = resolveValue(initial, min, max, step);

    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Current numeric value. */
  get value(): number {
    return this.#value;
  }

  set value(next: number) {
    requireFinite("NumberInput", "value", next);
    this.#resolve(next, this.step);
  }

  #resolve(next: number, step: number): void {
    this.#scrub.value = Number.NaN;
    this.#commit(resolveValue(next, this.min, this.max, step));
  }

  #commit(resolved: number): void {
    if (resolved === this.#value) return;
    const previous = this.#value;
    this.#value = resolved;
    this.notifyContentChange();
    if (this.listenerCount("uivaluechange") > 0) {
      this.emit("uivaluechange", {
        widget: this,
        previous,
        current: resolved,
      });
    }
  }

  /** Human-readable fixed-precision string with optional unit suffix. */
  get formattedValue(): string {
    return `${this.#value.toFixed(this.precision)}${this.unit}`;
  }

  /** The value, its finite bounds and {@link NumberInput.formattedValue}. */
  override get accessibilityValue(): WidgetAccessibilityValue {
    return {
      min: Number.isFinite(this.min) ? this.min : undefined,
      max: Number.isFinite(this.max) ? this.max : undefined,
      now: this.#value,
      text: this.formattedValue,
    };
  }

  /**
   * Adjusts the value by a pointer drag delta in logical pixels. Deltas smaller
   * than one step add up over successive calls.
   */
  scrubBy(deltaPixels: number): void {
    requireFinite("NumberInput", "deltaPixels", deltaPixels);
    if (this.disabled || !this.enabled || this.disposed) return;
    const unitStep = this.step > 0 ? this.step : 0.1;
    const scrub = this.#scrub;
    const start = scrub.value === this.#value ? scrub.target : this.#value;
    const target = start + deltaPixels * unitStep * this.scrubSensitivity;
    scrub.target = requireFinite(
      "NumberInput",
      "value",
      Math.min(this.max, Math.max(this.min, target)),
    );
    scrub.value = resolveValue(scrub.target, this.min, this.max, this.step);
    this.#commit(scrub.value);
  }

  /** Parses committed user text (ignoring a trailing unit suffix) and updates value. */
  commitText(text: string): boolean {
    if (this.disabled || !this.enabled || this.disposed) return false;
    const trimmed = text.trim();
    const cleaned =
      this.unit && trimmed.endsWith(this.unit)
        ? trimmed.slice(0, -this.unit.length).trim()
        : trimmed;
    if (cleaned.length === 0) return false;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return false;
    this.value = parsed;
    return true;
  }

  #handleKey(event: SceneKeyEvent): void {
    if (event.target !== this || this.disabled || !this.enabled) return;
    const { alt, ctrl, meta, shift } = event.modifiers;
    if (ctrl || meta) return;
    const baseStep = this.step > 0 ? this.step : 1;
    const scale = shift ? 10 : alt ? 0.1 : 1;
    // Alt moves on a grid that is ten times finer.
    const step = alt && !shift ? this.step * 0.1 : this.step;
    const key = event.key;
    if (key === "ArrowUp") {
      this.#resolve(this.#value + baseStep * scale, step);
    } else if (key === "ArrowDown") {
      this.#resolve(this.#value - baseStep * scale, step);
    } else if (key === "Home") {
      if (Number.isFinite(this.min)) this.value = this.min;
    } else if (key === "End") {
      if (Number.isFinite(this.max)) this.value = this.max;
    } else {
      return;
    }
    event.preventDefault();
  }
}

/** The full color state of a {@link ColorPicker}. */
export interface ColorPickerState {
  /** Hue angle in degrees `[0, 360)`. */
  readonly hue: number;
  readonly saturation: number;
  readonly value: number;
  readonly alpha: number;
}

/** Construction options for {@link ColorPicker}. */
export interface ColorPickerOptions extends UIWidgetOptions {
  /** Initial sRGB color as `#rrggbb`, CSS string, or packed 24-bit integer. Default `"#ffffff"`. */
  hex?: string | number;
  /** Initial opacity in `[0, 1]`. Default `1`. */
  alpha?: number;
  /**
   * Called after each change of hue, saturation, value or opacity. The
   * `uivaluechange` event reports only changes of the packed 24-bit color.
   */
  onColorChange?: (
    current: ColorPickerState,
    previous: ColorPickerState,
  ) => void;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function wrapDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function formatHex(packed: number): string {
  return `#${(packed & 0xffffff).toString(16).padStart(6, "0")}`;
}

function packSrgbHex(rgb: readonly [number, number, number]): number {
  const r = Math.round(clamp01(rgb[0]) * 255);
  const g = Math.round(clamp01(rgb[1]) * 255);
  const b = Math.round(clamp01(rgb[2]) * 255);
  return (r << 16) | (g << 8) | b;
}

function unpackSrgbHex(hex: number, out: ColorRGB): void {
  const v = Math.floor(hex) & 0xffffff;
  out[0] = ((v >>> 16) & 255) / 255;
  out[1] = ((v >>> 8) & 255) / 255;
  out[2] = (v & 255) / 255;
}

/**
 * HSV/RGB/Hex color picker widget backed by `@fourjs/math` color conversion
 * routines, with polar wheel and SV square local-coordinate seams.
 */
export class ColorPicker extends UIWidget {
  readonly #hsv: ColorHSV = [0, 0, 1];
  readonly #rgb: ColorRGB = [1, 1, 1];
  #alpha = 1;
  readonly #onColorChange?: ColorPickerOptions["onColorChange"];

  constructor(options: ColorPickerOptions = {}) {
    super({
      focusable: true,
      role: options.accessibility?.role ?? "slider",
      ...options,
    });
    this.#onColorChange = options.onColorChange;
    const alpha = requireFinite("ColorPicker", "alpha", options.alpha ?? 1);
    this.#alpha = clamp01(alpha);
    if (options.hex !== undefined) {
      this.#applyHex(options.hex);
    }
    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Hue angle in degrees `[0, 360)`. */
  get hue(): number {
    return this.#hsv[0] * 360;
  }

  /** Saturation in `[0, 1]`. */
  get saturation(): number {
    return this.#hsv[1];
  }

  /** Value (brightness) in `[0, 1]`. */
  get value(): number {
    return this.#hsv[2];
  }

  /** Alpha opacity in `[0, 1]`. */
  get alpha(): number {
    return this.#alpha;
  }

  /** Current normalized sRGB channels `[r, g, b]` in `[0, 1]`. */
  get rgb(): readonly [number, number, number] {
    return [this.#rgb[0], this.#rgb[1], this.#rgb[2]];
  }

  /** Current linear-light RGB channels `[r, g, b]` (§60a) for materials and lights. */
  get linearRgb(): readonly [number, number, number] {
    const out: ColorRGB = [0, 0, 0];
    srgbToLinearRGB(this.#rgb, out);
    return out;
  }

  /** Packed 24-bit sRGB integer color (`0xrrggbb`). */
  get packedHex(): number {
    return packSrgbHex(this.#rgb);
  }

  /** Lowercase `#rrggbb` hex string. */
  get hex(): string {
    return formatHex(this.packedHex);
  }

  /** Hue, saturation, value and opacity as one snapshot. */
  get colorState(): ColorPickerState {
    return {
      hue: this.hue,
      saturation: this.saturation,
      value: this.value,
      alpha: this.#alpha,
    };
  }

  /** The hue, which the left and right arrow keys change, and the full color as text. */
  override get accessibilityValue(): WidgetAccessibilityValue {
    const percent = (part: number) => `${String(Math.round(part * 100))}%`;
    return {
      min: 0,
      max: 360,
      now: Math.round(this.hue),
      text: `${this.hex}, hue ${String(Math.round(this.hue))} degrees, saturation ${percent(this.saturation)}, value ${percent(this.value)}, opacity ${percent(this.#alpha)}`,
    };
  }

  /** Updates the color from HSV (`hue` in degrees, `saturation` and `value` in `[0, 1]`). */
  setHsv(
    hue: number,
    saturation: number,
    value: number,
    alpha = this.#alpha,
  ): void {
    requireFinite("ColorPicker", "hue", hue);
    requireFinite("ColorPicker", "saturation", saturation);
    requireFinite("ColorPicker", "value", value);
    requireFinite("ColorPicker", "alpha", alpha);
    const nextH = wrapDegrees(hue) / 360;
    const nextS = clamp01(saturation);
    const nextV = clamp01(value);
    const nextA = clamp01(alpha);
    const prevHex = this.packedHex;
    const previous = this.colorState;
    const changed =
      nextH !== this.#hsv[0] ||
      nextS !== this.#hsv[1] ||
      nextV !== this.#hsv[2] ||
      nextA !== this.#alpha;
    if (!changed) return;
    this.#hsv[0] = nextH;
    this.#hsv[1] = nextS;
    this.#hsv[2] = nextV;
    this.#alpha = nextA;
    hsvToRGB(this.#hsv, this.#rgb);
    this.#commitChange(prevHex, previous);
  }

  /** Updates the color from normalized RGB channels in `[0, 1]`. */
  setRgb(r: number, g: number, b: number, alpha = this.#alpha): void {
    requireFinite("ColorPicker", "r", r);
    requireFinite("ColorPicker", "g", g);
    requireFinite("ColorPicker", "b", b);
    requireFinite("ColorPicker", "alpha", alpha);
    const prevHex = this.packedHex;
    const previous = this.colorState;
    const nextR = clamp01(r);
    const nextG = clamp01(g);
    const nextB = clamp01(b);
    const nextA = clamp01(alpha);
    const changed =
      nextR !== this.#rgb[0] ||
      nextG !== this.#rgb[1] ||
      nextB !== this.#rgb[2] ||
      nextA !== this.#alpha;
    if (!changed) return;
    this.#rgb[0] = nextR;
    this.#rgb[1] = nextG;
    this.#rgb[2] = nextB;
    this.#alpha = nextA;
    rgbToHSV(this.#rgb, this.#hsv);
    this.#commitChange(prevHex, previous);
  }

  /** Updates the color from a `#rrggbb` / CSS string or packed 24-bit hex integer. */
  setHex(hex: string | number): void {
    const prevHex = this.packedHex;
    const previous = this.colorState;
    if (this.#applyHex(hex)) this.#commitChange(prevHex, previous);
  }

  /**
   * Maps a widget-local point (`x ∈ [0, width]`, `y ∈ [-height, 0]`) onto a
   * polar hue/saturation wheel inscribed in this widget's measured box.
   */
  setFromWheelPoint(x: number, y: number): void {
    if (this.disabled || !this.enabled || this.disposed) return;
    const radius = Math.min(this.measuredWidth, this.measuredHeight) / 2;
    if (radius <= 0) return;
    const dx = x - this.measuredWidth / 2;
    const dy = y + this.measuredHeight / 2;
    const dist = Math.hypot(dx, dy);
    const sat = clamp01(dist / radius);
    const hueDeg = wrapDegrees((Math.atan2(dy, dx) * 180) / Math.PI);
    this.setHsv(hueDeg, sat, this.#hsv[2]);
  }

  /**
   * Maps a widget-local point (`x ∈ [0, width]`, `y ∈ [-height, 0]`) onto a
   * saturation (horizontal) × value (vertical, top=1) square.
   */
  setFromSquarePoint(x: number, y: number): void {
    if (this.disabled || !this.enabled || this.disposed) return;
    if (this.measuredWidth <= 0 || this.measuredHeight <= 0) return;
    const sat = clamp01(x / this.measuredWidth);
    const val = clamp01(1 + y / this.measuredHeight);
    this.setHsv(this.hue, sat, val);
  }

  #applyHex(hex: string | number): boolean {
    const [r, g, b] = this.#rgb;
    if (typeof hex === "number") {
      if (!Number.isInteger(hex) || hex < 0 || hex > 0xffffff) {
        throw new RangeError(
          `ColorPicker: hex must be an integer in [0x000000, 0xffffff]; got ${String(hex)}.`,
        );
      }
      unpackSrgbHex(hex, this.#rgb);
    } else {
      const parsed = parseColorRGB(hex);
      this.#rgb[0] = parsed[0];
      this.#rgb[1] = parsed[1];
      this.#rgb[2] = parsed[2];
    }
    if (r === this.#rgb[0] && g === this.#rgb[1] && b === this.#rgb[2])
      return false;
    rgbToHSV(this.#rgb, this.#hsv);
    return true;
  }

  #commitChange(previousHex: number, previous: ColorPickerState): void {
    const current = this.packedHex;
    const currentState = this.colorState;
    this.publishChangeInOrder(() => {
      this.notifyContentChange();
      if (current !== previousHex && this.listenerCount("uivaluechange") > 0) {
        this.emit("uivaluechange", {
          widget: this,
          previous: previousHex,
          current,
        });
      }
      if (!this.disposed) this.#onColorChange?.(currentState, previous);
    });
  }

  #handleKey(event: SceneKeyEvent): void {
    if (event.target !== this || this.disabled || !this.enabled) return;
    const { ctrl, meta, shift } = event.modifiers;
    if (ctrl || meta) return;
    const key = event.key;
    if (key === "ArrowRight") {
      if (shift) this.setHsv(this.hue, this.saturation + 0.05, this.value);
      else this.setHsv(this.hue + 5, this.saturation, this.value);
    } else if (key === "ArrowLeft") {
      if (shift) this.setHsv(this.hue, this.saturation - 0.05, this.value);
      else this.setHsv(this.hue - 5, this.saturation, this.value);
    } else if (key === "ArrowUp") {
      this.setHsv(this.hue, this.saturation, this.value + 0.05);
    } else if (key === "ArrowDown") {
      this.setHsv(this.hue, this.saturation, this.value - 0.05);
    } else {
      return;
    }
    event.preventDefault();
  }
}

/** A single hierarchical node item displayed by {@link TreeView}. */
export interface TreeNodeItem<T = unknown> {
  readonly id: string;
  readonly label: string;
  readonly children?: readonly TreeNodeItem<T>[];
  readonly expanded?: boolean;
  readonly disabled?: boolean;
  readonly data?: T;
}

/** Flattened visible row entry produced by {@link TreeView.visibleRows}. */
export interface TreeVisibleRow<T = unknown> {
  readonly index: number;
  readonly depth: number;
  readonly item: TreeNodeItem<T>;
  readonly parentId: string | null;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
}

/** Construction options for {@link TreeView}. */
export interface TreeViewOptions<T = unknown> extends UIWidgetOptions {
  readonly items: readonly TreeNodeItem<T>[];
  readonly onSelect?: (item: TreeNodeItem<T> | null) => void;
  readonly onActivate?: (item: TreeNodeItem<T>) => void;
}

/**
 * Hierarchical collapsible outliner widget with ancestor-preserving search
 * filtering and WAI-ARIA TreeView keyboard navigation.
 */
export class TreeView<T = unknown> extends UIWidget {
  #items: readonly TreeNodeItem<T>[] = [];
  readonly #byId = new Map<string, TreeNodeItem<T>>();
  readonly #parentById = new Map<string, string | null>();
  readonly #expanded = new Set<string>();
  #selectedId: string | null = null;
  #filterText = "";
  #visibleRows: TreeVisibleRow<T>[] = [];
  readonly #onSelect?: (item: TreeNodeItem<T> | null) => void;
  readonly #onActivate?: (item: TreeNodeItem<T>) => void;

  constructor(options: TreeViewOptions<T>) {
    super({
      focusable: true,
      role: options.accessibility?.role ?? "tree",
      ...options,
    });
    this.#onSelect = options.onSelect;
    this.#onActivate = options.onActivate;
    this.setItems(options.items);
    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKey(event);
      }),
    );
  }

  /** Current visible flattened rows respecting expand state and search filter. */
  get visibleRows(): readonly TreeVisibleRow<T>[] {
    return this.#visibleRows;
  }

  /** One `treeitem` for each visible row. */
  override get accessibilityItems(): readonly WidgetAccessibilityItem[] {
    return this.#visibleRows.map(({ item, depth, hasChildren, expanded }) => ({
      key: item.id,
      role: "treeitem",
      label: item.label,
      level: depth + 1,
      expanded: hasChildren ? expanded : undefined,
      selected: item.id === this.#selectedId,
      disabled: item.disabled,
    }));
  }

  /** Currently selected node ID, or `null`. */
  get selectedId(): string | null {
    return this.#selectedId;
  }

  /** Currently selected node item, or `null`. */
  get selectedItem(): TreeNodeItem<T> | null {
    return this.#selectedId ? (this.#byId.get(this.#selectedId) ?? null) : null;
  }

  /** Current case-insensitive substring filter query. */
  get filterText(): string {
    return this.#filterText;
  }

  /** Replaces the entire tree model, validating unique nonblank IDs. */
  setItems(items: readonly TreeNodeItem<T>[]): void {
    const nextById = new Map<string, TreeNodeItem<T>>();
    const nextParent = new Map<string, string | null>();
    const nextExpanded = new Set<string>();

    const walk = (
      list: readonly TreeNodeItem<T>[],
      parentId: string | null,
    ): void => {
      for (const item of list) {
        if (typeof item.id !== "string" || item.id.trim().length === 0) {
          throw new TypeError(
            "TreeView: each item requires a nonblank string ID.",
          );
        }
        if (nextById.has(item.id)) {
          throw new Error(`TreeView: duplicate item ID "${item.id}".`);
        }
        nextById.set(item.id, item);
        nextParent.set(item.id, parentId);
        const hasChildren = Boolean(item.children && item.children.length > 0);
        if (hasChildren && (item.expanded || this.#expanded.has(item.id))) {
          nextExpanded.add(item.id);
        }
        if (hasChildren && item.children) {
          walk(item.children, item.id);
        }
      }
    };

    walk(items, null);
    this.#items = items;
    this.#byId.clear();
    for (const [k, v] of nextById) this.#byId.set(k, v);
    this.#parentById.clear();
    for (const [k, v] of nextParent) this.#parentById.set(k, v);
    this.#expanded.clear();
    for (const id of nextExpanded) this.#expanded.add(id);
    const selectedItem =
      this.#selectedId !== null ? this.#byId.get(this.#selectedId) : undefined;
    const deselected =
      this.#selectedId !== null &&
      (!selectedItem || Boolean(selectedItem.disabled));
    if (deselected) this.#selectedId = null;
    this.#rebuildRows();
    this.notifyContentChange();
    if (deselected) this.#onSelect?.(null);
  }

  /** Returns true when `id` is currently expanded. */
  isExpanded(id: string): boolean {
    return this.#expanded.has(id);
  }

  /** Expands a branch node by ID. */
  expand(id: string): void {
    const item = this.#byId.get(id);
    if (
      !item ||
      !item.children ||
      item.children.length === 0 ||
      this.#expanded.has(id)
    ) {
      return;
    }
    this.#expanded.add(id);
    this.#rebuildRows();
    this.notifyContentChange();
  }

  /** Collapses a branch node by ID. */
  collapse(id: string): void {
    if (!this.#expanded.delete(id)) return;
    this.#rebuildRows();
    this.notifyContentChange();
  }

  /** Toggles the expanded state of a branch node. */
  toggle(id: string): void {
    if (this.#expanded.has(id)) this.collapse(id);
    else this.expand(id);
  }

  /** Expands every node that has children. */
  expandAll(): void {
    for (const [id, item] of this.#byId) {
      if (item.children && item.children.length > 0) this.#expanded.add(id);
    }
    this.#rebuildRows();
    this.notifyContentChange();
  }

  /** Collapses every node. */
  collapseAll(): void {
    this.#expanded.clear();
    this.#rebuildRows();
    this.notifyContentChange();
  }

  /** Applies a case-insensitive substring filter while keeping ancestor chains visible. */
  setFilter(query: string): void {
    const next = query.trim();
    if (next === this.#filterText) return;
    this.#filterText = next;
    this.#rebuildRows();
    this.notifyContentChange();
  }

  /** Selects an enabled node ID, or clears selection when `null`. */
  select(id: string | null): void {
    if (id === null) {
      if (this.#selectedId === null) return;
      this.#selectedId = null;
      this.#onSelect?.(null);
      this.notifyContentChange();
      return;
    }
    const item = this.#byId.get(id);
    if (!item || item.disabled) return;
    if (this.#selectedId === id) return;
    this.#selectedId = id;
    this.#onSelect?.(item);
    this.notifyContentChange();
  }

  /** Activates an enabled node item by ID. */
  activate(id: string): void {
    this.#activate(id, "programmatic");
  }

  #activate(id: string, source: "keyboard" | "programmatic"): void {
    if (this.disabled || !this.enabled || this.disposed) return;
    const item = this.#byId.get(id);
    if (!item || item.disabled) return;
    this.select(id);
    if (this.disabled || !this.enabled || this.disposed) return;
    this.#onActivate?.(item);
    if (this.listenerCount("uiactivate") > 0) {
      this.emit("uiactivate", {
        widget: this,
        source,
        pointerEvent: null,
      });
    }
  }

  #rebuildRows(): void {
    const rows: TreeVisibleRow<T>[] = [];
    const needle = this.#filterText.toLowerCase();

    // Each item is tested once, before the walk below asks about its ancestors.
    const matched = new Set<TreeNodeItem<T>>();
    const match = (item: TreeNodeItem<T>): boolean => {
      let found = item.label.toLowerCase().includes(needle);
      for (const child of item.children ?? []) found = match(child) || found;
      if (found) matched.add(item);
      return found;
    };
    if (needle) this.#items.forEach(match);

    const visit = (
      list: readonly TreeNodeItem<T>[],
      depth: number,
      parentId: string | null,
    ): void => {
      for (const item of list) {
        if (needle && !matched.has(item)) continue;
        const hasChildren = Boolean(item.children && item.children.length > 0);
        const expanded =
          hasChildren && (needle.length > 0 || this.#expanded.has(item.id));
        rows.push({
          index: rows.length,
          depth,
          item,
          parentId,
          hasChildren,
          expanded,
        });
        if (expanded && item.children) {
          visit(item.children, depth + 1, item.id);
        }
      }
    };

    visit(this.#items, 0, null);
    this.#visibleRows = rows;

    let selection = this.#selectedId;
    while (
      selection !== null &&
      !rows.some(({ item }) => item.id === selection && !item.disabled)
    ) {
      selection = this.#parentById.get(selection) ?? null;
    }
    if (selection !== this.#selectedId) {
      this.#selectedId = selection;
      this.#onSelect?.(selection === null ? null : this.#byId.get(selection)!);
    }
  }

  #findSelectable(start: number, step: 1 | -1): TreeVisibleRow<T> | null {
    for (let i = start; i >= 0 && i < this.#visibleRows.length; i += step) {
      const row = this.#visibleRows[i];
      if (row && !row.item.disabled) return row;
    }
    return null;
  }

  #handleKey(event: SceneKeyEvent): void {
    if (event.target !== this || this.disabled || !this.enabled) return;
    if (event.modifiers.ctrl || event.modifiers.meta) return;
    const key = event.key;
    const currentIndex = this.#visibleRows.findIndex(
      (r) => r.item.id === this.#selectedId,
    );
    const current = currentIndex >= 0 ? this.#visibleRows[currentIndex] : null;

    if (key === "ArrowDown") {
      const next = this.#findSelectable(currentIndex + 1, 1);
      if (next) this.select(next.item.id);
    } else if (key === "ArrowUp") {
      const start =
        currentIndex < 0 ? this.#visibleRows.length - 1 : currentIndex - 1;
      const prev = this.#findSelectable(start, -1);
      if (prev) this.select(prev.item.id);
    } else if (key === "Home") {
      const first = this.#findSelectable(0, 1);
      if (first) this.select(first.item.id);
    } else if (key === "End") {
      const last = this.#findSelectable(this.#visibleRows.length - 1, -1);
      if (last) this.select(last.item.id);
    } else if (key === "ArrowRight" && current) {
      if (current.hasChildren && !current.expanded) {
        this.expand(current.item.id);
      } else if (current.hasChildren && current.expanded) {
        const child = this.#visibleRows.find(
          (r) => r.parentId === current.item.id && !r.item.disabled,
        );
        if (child) this.select(child.item.id);
      }
    } else if (key === "ArrowLeft" && current) {
      if (current.hasChildren && current.expanded && !this.#filterText) {
        this.collapse(current.item.id);
      } else if (current.parentId !== null) {
        this.select(current.parentId);
      }
    } else if (isActivationKey(event) && current) {
      this.#activate(current.item.id, "keyboard");
    } else {
      return;
    }
    event.preventDefault();
  }
}
