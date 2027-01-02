/**
 * Studio lighting rig editor widget for `@fourjs/ui` with Kelvin color
 * temperature conversion, solo isolation, studio presets, and validated JSON
 * serialization.
 */

import { parseUntrustedJson, type Unsubscribe } from "@fourjs/core";
import type { Vector2 } from "@fourjs/math";
import {
  registerTrackedLayoutPrototype,
  UIWidget,
  type UIWidgetOptions,
} from "./widget.js";

/** Supported light types in {@link LightRigWidget}. */
export type LightRigKind =
  "directional" | "point" | "spot" | "hemisphere" | "area";

/** Initial descriptor for a light entry in {@link LightRigWidget}. */
export interface LightRigEntryInit {
  readonly id: string;
  readonly name: string;
  readonly kind: LightRigKind;
  readonly enabled?: boolean;
  readonly intensity?: number;
  readonly color?: readonly [number, number, number];
  readonly kelvin?: number;
  readonly castShadow?: boolean;
  readonly position?: readonly [number, number, number];
}

/** Normalized immutable light record stored by {@link LightRigWidget}. */
export interface LightRigEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: LightRigKind;
  readonly enabled: boolean;
  readonly intensity: number;
  readonly color: readonly [number, number, number];
  readonly castShadow: boolean;
  readonly position: readonly [number, number, number];
}

/** Partial update payload for {@link LightRigWidget.updateLight}. */
export interface LightRigEntryPatch {
  readonly name?: string;
  readonly enabled?: boolean;
  readonly intensity?: number;
  readonly color?: readonly [number, number, number];
  readonly kelvin?: number;
  readonly castShadow?: boolean;
  readonly position?: readonly [number, number, number];
}

/** Built-in studio lighting preset names. */
export type LightRigPresetName = "threePoint" | "studioSoft" | "outdoorSun";

/** Change reason emitted by {@link LightRigWidget}. */
export type LightRigChangeReason =
  "add" | "remove" | "update" | "solo" | "preset" | "import";

/** Event payload emitted when {@link LightRigWidget} changes. */
export interface LightRigChangeEvent {
  readonly reason: LightRigChangeReason;
  readonly lightCount: number;
  readonly soloLightId: string | null;
}

/** Configuration options for {@link LightRigWidget}. */
export interface LightRigOptions extends UIWidgetOptions {
  readonly lights?: readonly LightRigEntryInit[];
  readonly onChange?: (event: LightRigChangeEvent) => void;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Converts a blackbody color temperature in Kelvin (`[1000, 40000]`) to a
 * linear RGB triple `[r, g, b]` in `[0, 1]`.
 */
export function kelvinToLinearRgb(
  kelvin: number,
): readonly [number, number, number] {
  const t = clamp(kelvin, 1000, 40000) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (t <= 66) {
    r = 1;
    g = clamp((99.4708025861 * Math.log(t) - 161.1195681661) / 255, 0, 1);
    b =
      t <= 19
        ? 0
        : clamp(
            (138.5177312231 * Math.log(t - 10) - 305.0447927307) / 255,
            0,
            1,
          );
  } else {
    r = clamp((329.698727446 * Math.pow(t - 60, -0.1332047592)) / 255, 0, 1);
    g = clamp((288.1221695283 * Math.pow(t - 60, -0.0755148492)) / 255, 0, 1);
    b = 1;
  }

  return [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
}

/** Built-in studio lighting presets for {@link LightRigWidget.applyPreset}. */
export const LIGHT_RIG_PRESETS: Readonly<
  Record<LightRigPresetName, readonly LightRigEntryInit[]>
> = Object.freeze({
  threePoint: [
    {
      id: "key",
      name: "Key Light",
      kind: "directional",
      intensity: 2.5,
      kelvin: 5600,
      castShadow: true,
      position: [4, 6, 4],
    },
    {
      id: "fill",
      name: "Fill Light",
      kind: "area",
      intensity: 0.9,
      kelvin: 7000,
      castShadow: false,
      position: [-4, 3, 2],
    },
    {
      id: "rim",
      name: "Rim Light",
      kind: "spot",
      intensity: 1.4,
      kelvin: 6500,
      castShadow: false,
      position: [0, 4, -5],
    },
  ],
  studioSoft: [
    {
      id: "soft-top",
      name: "Overhead Softbox",
      kind: "area",
      intensity: 2.0,
      kelvin: 5500,
      castShadow: true,
      position: [0, 6, 0],
    },
    {
      id: "hemi",
      name: "Bounce Hemisphere",
      kind: "hemisphere",
      intensity: 0.8,
      kelvin: 6500,
      castShadow: false,
      position: [0, 1, 0],
    },
  ],
  outdoorSun: [
    {
      id: "sun",
      name: "Sun Directional",
      kind: "directional",
      intensity: 3.2,
      kelvin: 5200,
      castShadow: true,
      position: [12, 18, 8],
    },
    {
      id: "sky",
      name: "Sky Hemisphere",
      kind: "hemisphere",
      intensity: 0.7,
      kelvin: 9000,
      castShadow: false,
      position: [0, 10, 0],
    },
  ],
});

for (const preset of Object.values(LIGHT_RIG_PRESETS)) {
  for (const init of preset) {
    if (init.color) Object.freeze(init.color);
    if (init.position) Object.freeze(init.position);
    Object.freeze(init);
  }
  Object.freeze(preset);
}

const VALID_KINDS = new Set<string>([
  "directional",
  "point",
  "spot",
  "hemisphere",
  "area",
]);

function isTriple(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
  );
}

/** Reads one imported light, and throws for a field of the wrong type. */
function parseLight(item: unknown): LightRigEntry {
  if (typeof item !== "object" || item === null) {
    throw new Error("Invalid light entry in JSON payload.");
  }
  const r = item as Record<string, unknown>;
  if (
    typeof r.id !== "string" ||
    r.id.trim().length === 0 ||
    typeof r.kind !== "string" ||
    !VALID_KINDS.has(r.kind)
  ) {
    throw new Error("Malformed light entry in JSON payload.");
  }
  const { id } = r;
  function field<T>(key: string, valid: (v: unknown) => v is T): T | undefined {
    const value = r[key];
    if (value === undefined) return undefined;
    if (!valid(value)) {
      throw new TypeError(`Invalid "${key}" in light "${id}".`);
    }
    return value;
  }
  const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
  return normalizeLight({
    id,
    name: field("name", (v): v is string => typeof v === "string") ?? id,
    kind: r.kind as LightRigKind,
    enabled: field("enabled", isBoolean),
    intensity: field("intensity", (v): v is number => Number.isFinite(v)),
    color: field("color", isTriple),
    castShadow: field("castShadow", isBoolean),
    position: field("position", isTriple),
  });
}

function normalizeLight(init: LightRigEntryInit): LightRigEntry {
  const id = init.id.trim();
  if (id.length === 0) {
    throw new Error("Light entry id must be a non-empty string.");
  }
  const color: readonly [number, number, number] =
    init.kelvin !== undefined
      ? kelvinToLinearRgb(init.kelvin)
      : init.color
        ? [
            clamp(init.color[0], 0, 1),
            clamp(init.color[1], 0, 1),
            clamp(init.color[2], 0, 1),
          ]
        : [1, 1, 1];
  const pos = init.position ?? [0, 4, 0];
  if (!isTriple(pos)) {
    throw new RangeError(`Light "${id}" needs three finite position values.`);
  }
  return Object.freeze({
    id,
    name: init.name.trim() || id,
    kind: init.kind,
    enabled: init.enabled ?? true,
    intensity: clamp(init.intensity ?? 1, 0, 1000),
    color: Object.freeze(color),
    castShadow: init.castShadow ?? false,
    position: Object.freeze([pos[0], pos[1], pos[2]] as const),
  });
}

/** Retained-mode studio lighting rig editor widget. */
export class LightRigWidget extends UIWidget {
  #lights = new Map<string, LightRigEntry>();
  readonly #listeners = new Set<(event: LightRigChangeEvent) => void>();
  #soloLightId: string | null = null;

  constructor(options: LightRigOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: "Lighting Rig",
      },
    });
    for (const init of options.lights ?? []) {
      const normalized = normalizeLight(init);
      this.#lights.set(normalized.id, normalized);
    }
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }
    this.addSubscription(() => {
      this.#listeners.clear();
    });
  }

  /** All configured lights in insertion order. */
  get lights(): readonly LightRigEntry[] {
    return Array.from(this.#lights.values());
  }

  /** Active solo light ID, or `null` when solo mode is inactive. */
  get soloLightId(): string | null {
    return this.#soloLightId;
  }

  /** Looks up a light by ID, or returns `null`. */
  getLight(id: string): LightRigEntry | null {
    return this.#lights.get(id) ?? null;
  }

  /** Returns the lights currently contributing to the scene (respecting enabled & solo). */
  effectiveLights(): readonly LightRigEntry[] {
    if (this.#soloLightId !== null) {
      const solo = this.#lights.get(this.#soloLightId);
      return solo && solo.enabled ? [solo] : [];
    }
    return this.lights.filter((l) => l.enabled);
  }

  /** Subscribes to light additions, edits, solo toggles, and preset changes. */
  onChange(listener: (event: LightRigChangeEvent) => void): Unsubscribe {
    if (this.disposed) return () => {};
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Adds or replaces a light entry. */
  addLight(init: LightRigEntryInit): LightRigEntry {
    const entry = normalizeLight(init);
    this.#lights.set(entry.id, entry);
    this.#emit("add");
    return entry;
  }

  /** Removes a light by ID; clears solo if the removed light was soloed. */
  removeLight(id: string): boolean {
    if (!this.#lights.delete(id)) return false;
    if (this.#soloLightId === id) {
      this.#soloLightId = null;
    }
    this.#emit("remove");
    return true;
  }

  /** Applies partial property updates to an existing light; returns `false` if absent. */
  updateLight(id: string, patch: LightRigEntryPatch): boolean {
    const existing = this.#lights.get(id);
    if (!existing) return false;
    const updated = normalizeLight({
      ...existing,
      ...patch,
      id: existing.id,
      kind: existing.kind,
    });
    this.#lights.set(id, updated);
    this.#emit("update");
    return true;
  }

  /** Enables or clears solo isolation for a specific light ID. */
  setSolo(id: string | null): void {
    const next = id !== null && this.#lights.has(id) ? id : null;
    if (next === this.#soloLightId) return;
    this.#soloLightId = next;
    this.#emit("solo");
  }

  /** Replaces the rig with one of the built-in {@link LIGHT_RIG_PRESETS}. */
  applyPreset(preset: LightRigPresetName): void {
    const entries = new Map<string, LightRigEntry>();
    for (const init of LIGHT_RIG_PRESETS[preset]) {
      const entry = normalizeLight(init);
      entries.set(entry.id, entry);
    }
    this.#lights = entries;
    this.#soloLightId = null;
    this.#emit("preset");
  }

  /** Serializes all lights to formatted JSON. */
  toJson(): string {
    return JSON.stringify(this.lights, null, 2);
  }

  /**
   * Replaces the rig from JSON produced by {@link toJson}. Absent fields get
   * their defaults. A field of the wrong type or a duplicate id throws, and
   * the current rig stays unchanged.
   */
  fromJson(json: string): number {
    let parsed: unknown;
    try {
      parsed = parseUntrustedJson(json, "Light rig JSON");
    } catch (err) {
      throw new Error("Invalid light rig JSON payload.", { cause: err });
    }
    if (!Array.isArray(parsed)) {
      throw new Error("Expected a JSON array of light definitions.");
    }
    const entries = new Map<string, LightRigEntry>();
    for (const item of parsed) {
      const entry = parseLight(item);
      if (entries.has(entry.id)) {
        throw new Error(`Duplicate light id "${entry.id}" in JSON payload.`);
      }
      entries.set(entry.id, entry);
    }
    this.#lights = entries;
    this.#soloLightId = null;
    this.#emit("import");
    return entries.size;
  }

  public override measureIntrinsic(out: Vector2): void {
    const rows = Math.max(3, Math.min(12, this.#lights.size));
    out.set(300, rows * 36 + 44);
  }

  #emit(reason: LightRigChangeReason): void {
    if (this.disposed) return;
    this.notifyContentChange();
    // The number of lights sets the intrinsic height.
    this.markUiDirty(true);
    const event: LightRigChangeEvent = {
      reason,
      lightCount: this.#lights.size,
      soloLightId: this.#soloLightId,
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}

registerTrackedLayoutPrototype(LightRigWidget.prototype);
