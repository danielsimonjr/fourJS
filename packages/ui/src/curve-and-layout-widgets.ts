import type { SceneKeyEvent } from "@fourjs/input";
import { requireFinite } from "./numbers.js";
import {
  UIWidget,
  type UIWidgetOptions,
  type WidgetAccessibilityValue,
} from "./widget.js";

/** RGBA color tuple with channels clamped to `[0, 1]`. */
export type RgbaColor = readonly [number, number, number, number];

/** Interpolation mode used between stops of a {@link ColorRampEditor}. */
export type ColorRampInterpolation = "linear" | "smooth" | "step";

/** Single stop inside a {@link ColorRampEditor}. */
export interface ColorRampStop {
  /** Unique stop identifier. */
  readonly id: string;
  /** Normalized stop position in `[0, 1]`. */
  position: number;
  /** RGBA color tuple in `[0, 1]`. */
  color: [number, number, number, number];
}

/** Initializer for a {@link ColorRampStop}. */
export interface ColorRampStopInit {
  /** Optional explicit stop identifier (auto-generated when omitted). */
  readonly id?: string;
  /** Normalized stop position in `[0, 1]`. */
  readonly position: number;
  /** RGBA color tuple in `[0, 1]`. */
  readonly color: RgbaColor;
}

/** Event payload emitted when stops or interpolation change on a {@link ColorRampEditor}. */
export interface ColorRampChangeEvent {
  /** Sorted snapshot of stops after the edit. */
  readonly stops: readonly ColorRampStop[];
  /** Currently selected stop identifier, if any. */
  readonly selectedStopId: string | null;
  /** Active gradient interpolation mode. */
  readonly interpolation: ColorRampInterpolation;
}

/** Configuration options for {@link ColorRampEditor}. */
export interface ColorRampEditorOptions extends UIWidgetOptions {
  /** Initial gradient stops (defaults to a 2-stop black-to-white ramp). */
  readonly stops?: readonly ColorRampStopInit[];
  /** Interpolation mode (`"linear"`, `"smooth"`, or `"step"`). Default `"linear"`. */
  readonly interpolation?: ColorRampInterpolation;
  /** Coarse keyboard position nudge step. Default `0.05`. */
  readonly step?: number;
  /** Fine (`Shift`) keyboard position nudge step. Default `0.01`. */
  readonly fineStep?: number;
  /** Optional callback invoked whenever stops or interpolation change. */
  readonly onChange?: (event: ColorRampChangeEvent) => void;
}

function clampUnit(value: number, field: string): number {
  return Math.min(
    1,
    Math.max(0, requireFinite("ColorRampEditor", field, value)),
  );
}

function cloneColor(color: RgbaColor): [number, number, number, number] {
  return [
    clampUnit(color[0], "red"),
    clampUnit(color[1], "green"),
    clampUnit(color[2], "blue"),
    clampUnit(color[3], "alpha"),
  ];
}

class EditorEntryIds {
  readonly #used = new Set<string>();
  #next = 1;

  constructor(
    private readonly prefix: string,
    initial: readonly { readonly id?: string }[],
  ) {
    for (const { id } of initial) {
      if (id !== undefined) this.add(id);
    }
  }

  add(id?: string): string {
    if (id === undefined) {
      do {
        id = `${this.prefix}-${this.#next++}`;
      } while (this.#used.has(id));
    } else if (this.#used.has(id)) {
      throw new RangeError(`Duplicate editor entry id "${id}".`);
    }
    this.#used.add(id);
    return id;
  }

  remove(id: string): void {
    this.#used.delete(id);
  }
}

function canHandleKey(widget: UIWidget, event: SceneKeyEvent): boolean {
  return (
    event.target === widget &&
    !event.defaultPrevented &&
    !event.modifiers.ctrl &&
    !event.modifiers.meta &&
    widget.enabled &&
    !widget.disabled &&
    !widget.disposed
  );
}

function snapshotStop(stop: ColorRampStop): ColorRampStop {
  return { ...stop, color: [...stop.color] };
}

/** Multi-stop RGBA color gradient editor widget with linear, smoothstep, and step sampling. */
export class ColorRampEditor extends UIWidget {
  readonly #stops: ColorRampStop[] = [];
  #interpolation: ColorRampInterpolation;
  #selectedStopId: string | null = null;
  readonly #ids: EditorEntryIds;
  readonly #step: number;
  readonly #fineStep: number;
  readonly #onChange?: (event: ColorRampChangeEvent) => void;

  constructor(options: ColorRampEditorOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "slider",
        label: "Color ramp",
        ...options.accessibility,
      },
    });
    this.#interpolation = options.interpolation ?? "linear";
    this.#step = requireFinite("ColorRampEditor", "step", options.step ?? 0.05);
    this.#fineStep = requireFinite(
      "ColorRampEditor",
      "fineStep",
      options.fineStep ?? 0.01,
    );
    this.#onChange = options.onChange;

    const initial =
      options.stops && options.stops.length >= 2
        ? options.stops
        : [
            { id: "stop-0", position: 0, color: [0, 0, 0, 1] as const },
            { id: "stop-1", position: 1, color: [1, 1, 1, 1] as const },
          ];
    this.#ids = new EditorEntryIds("stop", initial);
    for (const init of initial) {
      this.#stops.push({
        id: init.id ?? this.#ids.add(),
        position: clampUnit(init.position, "position"),
        color: cloneColor(init.color),
      });
    }
    this.#sortStops();
    this.#selectedStopId = this.#stops[0]?.id ?? null;
    this.#syncAria();
    this.addSubscription(
      this.on("keydown", (event) => this.handleKeyDown(event)),
    );
  }

  /** Read-only sorted gradient stops. */
  get stops(): readonly ColorRampStop[] {
    return this.#stops.map(snapshotStop);
  }

  /** Currently selected stop identifier. */
  get selectedStopId(): string | null {
    return this.#selectedStopId;
  }

  override get accessibilityValue(): WidgetAccessibilityValue | null {
    const stop = this.#stops.find((entry) => entry.id === this.#selectedStopId);
    return stop ? { min: 0, max: 1, now: stop.position } : null;
  }

  /** Active interpolation mode between adjacent stops. */
  get interpolation(): ColorRampInterpolation {
    return this.#interpolation;
  }

  set interpolation(value: ColorRampInterpolation) {
    if (this.#interpolation === value) return;
    this.#interpolation = value;
    this.#emitChange();
  }

  #sortStops(): void {
    this.#stops.sort((a, b) => a.position - b.position);
  }

  #syncAria(): void {
    const selected = this.#stops.find((s) => s.id === this.#selectedStopId);
    if (selected) {
      this.accessibility = {
        ...this.accessibility,
        description: `Stop ${selected.id} at ${Math.round(selected.position * 100)}%`,
      };
    }
  }

  #emitChange(): void {
    this.#syncAria();
    this.notifyContentChange();
    const payload: ColorRampChangeEvent = {
      stops: this.stops,
      selectedStopId: this.#selectedStopId,
      interpolation: this.#interpolation,
    };
    this.#onChange?.(payload);
  }

  /** Samples the gradient at normalized position `t` in `[0, 1]`. */
  sample(t: number): [number, number, number, number] {
    const pos = clampUnit(t, "sample position");
    const first = this.#stops[0];
    const last = this.#stops[this.#stops.length - 1];
    if (pos <= first.position) return cloneColor(first.color);
    if (pos >= last.position) return cloneColor(last.color);
    for (let i = 0; i < this.#stops.length - 1; i++) {
      const a = this.#stops[i];
      const b = this.#stops[i + 1];
      if (pos >= a.position && pos < b.position) {
        if (this.#interpolation === "step" || b.position === a.position) {
          return cloneColor(a.color);
        }
        let u = (pos - a.position) / (b.position - a.position);
        if (this.#interpolation === "smooth") {
          u = u * u * (3 - 2 * u);
        }
        return [
          a.color[0] + (b.color[0] - a.color[0]) * u,
          a.color[1] + (b.color[1] - a.color[1]) * u,
          a.color[2] + (b.color[2] - a.color[2]) * u,
          a.color[3] + (b.color[3] - a.color[3]) * u,
        ];
      }
    }
    return cloneColor(last.color);
  }

  /** Adds a stop at `position`. Samples the ramp if no color is given. Rejects duplicate IDs. */
  addStop(position: number, color?: RgbaColor, id?: string): ColorRampStop {
    const pos = clampUnit(position, "position");
    const nextColor = color ? cloneColor(color) : this.sample(pos);
    const stop: ColorRampStop = {
      id: this.#ids.add(id),
      position: pos,
      color: nextColor,
    };
    this.#stops.push(stop);
    this.#sortStops();
    this.#selectedStopId = stop.id;
    const snapshot = snapshotStop(stop);
    this.#emitChange();
    return snapshot;
  }

  /** Removes a stop by identifier while retaining at least two stops. */
  removeStop(id: string): boolean {
    if (this.#stops.length <= 2) return false;
    const idx = this.#stops.findIndex((s) => s.id === id);
    if (idx < 0) return false;
    this.#stops.splice(idx, 1);
    this.#ids.remove(id);
    if (this.#selectedStopId === id) {
      this.#selectedStopId = this.#stops[Math.max(0, idx - 1)].id;
    }
    this.#emitChange();
    return true;
  }

  /** Moves an existing stop to a new clamped `[0, 1]` position. */
  moveStop(id: string, position: number): boolean {
    const stop = this.#stops.find((s) => s.id === id);
    if (!stop) return false;
    const next = clampUnit(position, "position");
    if (stop.position === next) return true;
    stop.position = next;
    this.#sortStops();
    this.#emitChange();
    return true;
  }

  /** Updates the RGBA color of an existing stop. */
  setStopColor(id: string, color: RgbaColor): boolean {
    const stop = this.#stops.find((s) => s.id === id);
    if (!stop) return false;
    stop.color = cloneColor(color);
    this.#emitChange();
    return true;
  }

  /** Selects an existing stop by identifier. */
  selectStop(id: string): boolean {
    if (!this.#stops.some((s) => s.id === id)) return false;
    if (this.#selectedStopId === id) return true;
    this.#selectedStopId = id;
    this.#syncAria();
    this.notifyContentChange();
    return true;
  }

  /** Handles keyboard nudging, stop selection cycling, and deletion. */
  handleKeyDown(event: SceneKeyEvent): boolean {
    if (!canHandleKey(this, event)) return false;
    const idx = this.#stops.findIndex((s) => s.id === this.#selectedStopId);
    const current = this.#stops[idx];
    const delta = event.modifiers.shift ? this.#fineStep : this.#step;
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        return this.moveStop(current.id, current.position + delta);
      case "ArrowLeft":
        event.preventDefault();
        return this.moveStop(current.id, current.position - delta);
      case "Home":
        event.preventDefault();
        return this.moveStop(current.id, 0);
      case "End":
        event.preventDefault();
        return this.moveStop(current.id, 1);
      case "PageUp":
        event.preventDefault();
        return this.selectStop(this.#stops[(idx + 1) % this.#stops.length].id);
      case "PageDown":
        event.preventDefault();
        return this.selectStop(
          this.#stops[(idx - 1 + this.#stops.length) % this.#stops.length].id,
        );
      case "Delete":
      case "Backspace":
        event.preventDefault();
        return this.removeStop(current.id);
      default:
        return false;
    }
  }
}
