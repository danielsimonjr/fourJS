/**
 * Interactive PBR material swatch and channel editor widget for `@fourjs/ui`.
 * Manages standard physical material parameters, studio presets, dirty-key
 * tracking, and validated JSON serialization.
 */

import { parseUntrustedJson, type Unsubscribe } from "@fourjs/core";
import type { Vector2 } from "@fourjs/math";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Alpha compositing mode for {@link MaterialSwatchParameters}. */
export type MaterialAlphaMode = "opaque" | "mask" | "blend";

/** Linear RGB triple `[r, g, b]`. */
export type MaterialRgbTuple = readonly [number, number, number];

/** Physical material parameter snapshot managed by {@link MaterialSwatchWidget}. */
export interface MaterialSwatchParameters {
  readonly baseColor: MaterialRgbTuple;
  readonly metalness: number;
  readonly roughness: number;
  readonly emissive: MaterialRgbTuple;
  readonly emissiveIntensity: number;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
  readonly transmission: number;
  readonly ior: number;
  readonly opacity: number;
  readonly alphaMode: MaterialAlphaMode;
  readonly alphaCutoff: number;
  readonly doubleSided: boolean;
}

/** Named studio material preset key. */
export type MaterialSwatchPresetName =
  "matte" | "metal" | "plastic" | "glass" | "clearcoatPaint" | "emissive";

/** Built-in studio PBR presets for {@link MaterialSwatchWidget.applyPreset}. */
export const MATERIAL_SWATCH_PRESETS: Readonly<
  Record<MaterialSwatchPresetName, MaterialSwatchParameters>
> = Object.freeze({
  matte: {
    baseColor: [0.72, 0.72, 0.74],
    metalness: 0,
    roughness: 0.9,
    emissive: [0, 0, 0],
    emissiveIntensity: 0,
    clearcoat: 0,
    clearcoatRoughness: 0.1,
    transmission: 0,
    ior: 1.5,
    opacity: 1,
    alphaMode: "opaque",
    alphaCutoff: 0.5,
    doubleSided: false,
  },
  metal: {
    baseColor: [0.85, 0.86, 0.88],
    metalness: 1,
    roughness: 0.22,
    emissive: [0, 0, 0],
    emissiveIntensity: 0,
    clearcoat: 0,
    clearcoatRoughness: 0.1,
    transmission: 0,
    ior: 1.5,
    opacity: 1,
    alphaMode: "opaque",
    alphaCutoff: 0.5,
    doubleSided: false,
  },
  plastic: {
    baseColor: [0.2, 0.48, 0.86],
    metalness: 0,
    roughness: 0.35,
    emissive: [0, 0, 0],
    emissiveIntensity: 0,
    clearcoat: 0.25,
    clearcoatRoughness: 0.15,
    transmission: 0,
    ior: 1.49,
    opacity: 1,
    alphaMode: "opaque",
    alphaCutoff: 0.5,
    doubleSided: false,
  },
  glass: {
    baseColor: [0.96, 0.99, 1],
    metalness: 0,
    roughness: 0.04,
    emissive: [0, 0, 0],
    emissiveIntensity: 0,
    clearcoat: 0.2,
    clearcoatRoughness: 0.05,
    transmission: 0.95,
    ior: 1.5,
    opacity: 1,
    alphaMode: "blend",
    alphaCutoff: 0.5,
    doubleSided: true,
  },
  clearcoatPaint: {
    baseColor: [0.76, 0.08, 0.09],
    metalness: 0.35,
    roughness: 0.28,
    emissive: [0, 0, 0],
    emissiveIntensity: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    transmission: 0,
    ior: 1.5,
    opacity: 1,
    alphaMode: "opaque",
    alphaCutoff: 0.5,
    doubleSided: false,
  },
  emissive: {
    baseColor: [0.1, 0.1, 0.12],
    metalness: 0,
    roughness: 0.5,
    emissive: [0.25, 0.85, 1],
    emissiveIntensity: 2,
    clearcoat: 0,
    clearcoatRoughness: 0.1,
    transmission: 0,
    ior: 1.5,
    opacity: 1,
    alphaMode: "opaque",
    alphaCutoff: 0.5,
    doubleSided: false,
  },
});

for (const preset of Object.values(MATERIAL_SWATCH_PRESETS)) {
  Object.freeze(preset.baseColor);
  Object.freeze(preset.emissive);
  Object.freeze(preset);
}

/** Change reason emitted by {@link MaterialSwatchWidget}. */
export type MaterialSwatchChangeReason =
  "parameter" | "preset" | "import" | "reset";

/** Event payload emitted when {@link MaterialSwatchWidget} parameters change. */
export interface MaterialSwatchChangeEvent {
  readonly reason: MaterialSwatchChangeReason;
  readonly dirty: boolean;
}

/** Configuration options for {@link MaterialSwatchWidget}. */
export interface MaterialSwatchOptions extends UIWidgetOptions {
  readonly name?: string;
  readonly initial?: Partial<MaterialSwatchParameters>;
  readonly onChange?: (event: MaterialSwatchChangeEvent) => void;
}

interface MutableMaterialParameters {
  baseColor: [number, number, number];
  metalness: number;
  roughness: number;
  emissive: [number, number, number];
  emissiveIntensity: number;
  clearcoat: number;
  clearcoatRoughness: number;
  transmission: number;
  ior: number;
  opacity: number;
  alphaMode: MaterialAlphaMode;
  alphaCutoff: number;
  doubleSided: boolean;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function cloneParams(src: MaterialSwatchParameters): MutableMaterialParameters {
  return {
    baseColor: [src.baseColor[0], src.baseColor[1], src.baseColor[2]],
    metalness: src.metalness,
    roughness: src.roughness,
    emissive: [src.emissive[0], src.emissive[1], src.emissive[2]],
    emissiveIntensity: src.emissiveIntensity,
    clearcoat: src.clearcoat,
    clearcoatRoughness: src.clearcoatRoughness,
    transmission: src.transmission,
    ior: src.ior,
    opacity: src.opacity,
    alphaMode: src.alphaMode,
    alphaCutoff: src.alphaCutoff,
    doubleSided: src.doubleSided,
  };
}

function normalizeParameters(
  partial: Partial<MaterialSwatchParameters>,
  base: MaterialSwatchParameters = MATERIAL_SWATCH_PRESETS.matte,
): MutableMaterialParameters {
  const bc = partial.baseColor ?? base.baseColor;
  const em = partial.emissive ?? base.emissive;
  const mode = partial.alphaMode ?? base.alphaMode;
  const alphaMode: MaterialAlphaMode =
    mode === "mask" || mode === "blend" ? mode : "opaque";
  return {
    baseColor: [clamp(bc[0], 0, 1), clamp(bc[1], 0, 1), clamp(bc[2], 0, 1)],
    metalness: clamp(partial.metalness ?? base.metalness, 0, 1),
    roughness: clamp(partial.roughness ?? base.roughness, 0, 1),
    emissive: [clamp(em[0], 0, 1), clamp(em[1], 0, 1), clamp(em[2], 0, 1)],
    emissiveIntensity: clamp(
      partial.emissiveIntensity ?? base.emissiveIntensity,
      0,
      100,
    ),
    clearcoat: clamp(partial.clearcoat ?? base.clearcoat, 0, 1),
    clearcoatRoughness: clamp(
      partial.clearcoatRoughness ?? base.clearcoatRoughness,
      0,
      1,
    ),
    transmission: clamp(partial.transmission ?? base.transmission, 0, 1),
    ior: clamp(partial.ior ?? base.ior, 1, 3),
    opacity: clamp(partial.opacity ?? base.opacity, 0, 1),
    alphaMode,
    alphaCutoff: clamp(partial.alphaCutoff ?? base.alphaCutoff, 0, 1),
    doubleSided: Boolean(partial.doubleSided ?? base.doubleSided),
  };
}

function isRgb(value: unknown): boolean {
  return (
    Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
  );
}

/** Throws when a known parameter in `raw` has the wrong type. */
function requireParameterTypes(raw: Record<string, unknown>): void {
  for (const key of Object.keys(MATERIAL_SWATCH_PRESETS.matte)) {
    if (!(key in raw)) continue;
    const value = raw[key];
    let valid: boolean;
    if (key === "baseColor" || key === "emissive") valid = isRgb(value);
    else if (key === "alphaMode")
      valid = value === "opaque" || value === "mask" || value === "blend";
    else if (key === "doubleSided") valid = typeof value === "boolean";
    else valid = Number.isFinite(value);
    if (!valid) throw new TypeError(`Invalid material parameter "${key}".`);
  }
}

function tuplesEqual(a: MaterialRgbTuple, b: MaterialRgbTuple): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/** Retained-mode studio PBR material preview and parameter editor widget. */
export class MaterialSwatchWidget extends UIWidget {
  readonly #listeners = new Set<(event: MaterialSwatchChangeEvent) => void>();
  #materialName: string;
  readonly #baseline: MutableMaterialParameters;
  #current: MutableMaterialParameters;

  constructor(options: MaterialSwatchOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: options.accessibility ?? {
        role: "region",
        label: options.name ? `Material ${options.name}` : "Material Swatch",
      },
    });
    this.#materialName = options.name?.trim() || "Material";
    this.#baseline = normalizeParameters(options.initial ?? {});
    this.#current = cloneParams(this.#baseline);
    if (options.onChange) {
      this.#listeners.add(options.onChange);
    }
    this.addSubscription(() => {
      this.#listeners.clear();
    });
  }

  /** Display name of the edited material. */
  get materialName(): string {
    return this.#materialName;
  }

  /** Immutable snapshot of current PBR parameters. */
  get parameters(): MaterialSwatchParameters {
    return cloneParams(this.#current);
  }

  /** Whether any parameter currently differs from the initial baseline. */
  get isDirty(): boolean {
    return this.modifiedKeys().length > 0;
  }

  /** Returns the parameter keys whose current value differs from baseline. */
  modifiedKeys(): (keyof MaterialSwatchParameters)[] {
    const keys: (keyof MaterialSwatchParameters)[] = [];
    const cur = this.#current;
    const base = this.#baseline;
    if (!tuplesEqual(cur.baseColor, base.baseColor)) keys.push("baseColor");
    if (cur.metalness !== base.metalness) keys.push("metalness");
    if (cur.roughness !== base.roughness) keys.push("roughness");
    if (!tuplesEqual(cur.emissive, base.emissive)) keys.push("emissive");
    if (cur.emissiveIntensity !== base.emissiveIntensity) {
      keys.push("emissiveIntensity");
    }
    if (cur.clearcoat !== base.clearcoat) keys.push("clearcoat");
    if (cur.clearcoatRoughness !== base.clearcoatRoughness) {
      keys.push("clearcoatRoughness");
    }
    if (cur.transmission !== base.transmission) keys.push("transmission");
    if (cur.ior !== base.ior) keys.push("ior");
    if (cur.opacity !== base.opacity) keys.push("opacity");
    if (cur.alphaMode !== base.alphaMode) keys.push("alphaMode");
    if (cur.alphaCutoff !== base.alphaCutoff) keys.push("alphaCutoff");
    if (cur.doubleSided !== base.doubleSided) keys.push("doubleSided");
    return keys;
  }

  /** Subscribes to material parameter and preset updates. */
  onChange(listener: (event: MaterialSwatchChangeEvent) => void): Unsubscribe {
    if (this.disposed) return () => {};
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Updates baseColor RGB channels clamped to `[0, 1]`. */
  setBaseColor(r: number, g: number, b: number): void {
    this.#current.baseColor = [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
    this.#emit("parameter");
  }

  /** Updates emissive RGB channels clamped to `[0, 1]`. */
  setEmissive(r: number, g: number, b: number): void {
    this.#current.emissive = [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
    this.#emit("parameter");
  }

  /** Updates a single scalar, boolean, or enum material parameter with bounds clamping. */
  setParameter<K extends keyof MaterialSwatchParameters>(
    key: K,
    value: MaterialSwatchParameters[K],
  ): void {
    this.#current = normalizeParameters({ [key]: value }, this.#current);
    this.#emit("parameter");
  }

  /** Applies one of the built-in {@link MATERIAL_SWATCH_PRESETS}. */
  applyPreset(preset: MaterialSwatchPresetName): void {
    this.#current = cloneParams(MATERIAL_SWATCH_PRESETS[preset]);
    this.#emit("preset");
  }

  /** Restores all parameters back to the initial baseline snapshot. */
  reset(): void {
    this.#current = cloneParams(this.#baseline);
    this.#emit("reset");
  }

  /** Serializes material name and parameters to formatted JSON. */
  toJson(): string {
    return JSON.stringify(
      {
        name: this.#materialName,
        parameters: this.#current,
      },
      null,
      2,
    );
  }

  /**
   * Imports parameters from JSON produced by {@link toJson}, or from an object
   * that holds the parameters directly. Numbers are clamped to their range. A
   * name, `parameters` object or parameter of the wrong type throws, and the
   * current material stays unchanged.
   */
  fromJson(json: string): void {
    let parsed: unknown;
    try {
      parsed = parseUntrustedJson(json, "Material swatch JSON");
    } catch (err) {
      throw new Error("Invalid material swatch JSON payload.", { cause: err });
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      throw new Error("Expected a JSON object for material swatch.");
    }
    const obj = parsed as Record<string, unknown>;
    const wrapper = obj.parameters;
    if (
      wrapper !== undefined &&
      (typeof wrapper !== "object" ||
        wrapper === null ||
        Array.isArray(wrapper))
    ) {
      throw new TypeError('Invalid "parameters" in material swatch JSON.');
    }
    if (obj.name !== undefined && typeof obj.name !== "string") {
      throw new TypeError('Invalid "name" in material swatch JSON.');
    }
    const rawParams = (wrapper ?? obj) as Record<string, unknown>;
    requireParameterTypes(rawParams);
    this.#materialName = obj.name?.trim() || this.#materialName;
    this.#current = normalizeParameters(rawParams, this.#current);
    this.#emit("import");
  }

  public override measureIntrinsic(out: Vector2): void {
    out.set(280, 320);
  }

  #emit(reason: MaterialSwatchChangeReason): void {
    if (this.disposed) return;
    this.notifyContentChange();
    const event: MaterialSwatchChangeEvent = {
      reason,
      dirty: this.isDirty,
    };
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}
