interface ElementLike {
  className: string;
  textContent: string;
  value?: string;
  setAttribute(name: string, value: string): void;
  append(...nodes: unknown[]): void;
  addEventListener?(type: string, fn: (event: unknown) => void): void;
}

interface DocumentLike {
  createElement(tag: string): ElementLike;
}

/** Serialized state snapshot for a color-grading {@link Module}. */
export interface ModuleJSON {
  id: string;
  name: string;
  enabled: boolean;
  params: Record<string, unknown>;
}

/** Base class for modular color-grading pipeline stages. */
export class Module {
  readonly id: string;
  readonly name: string;
  enabled = true;
  params: Record<string, unknown>;
  readonly defaults: Record<string, unknown>;
  onChange: (() => void) | null = null;
  readonly #sliders = new Map<string, ElementLike>();

  constructor(
    id = "module",
    name = "Module",
    defaults: Record<string, unknown> = {},
    initialParams: Record<string, unknown> = {},
  ) {
    this.id = id;
    this.name = name;
    this.defaults = { ...defaults };
    this.params = { ...defaults, ...initialParams };
  }

  /** Applies this module to an RGB triple when enabled. */
  apply(rgb: readonly [number, number, number]): [number, number, number] {
    if (!this.enabled) return [rgb[0], rgb[1], rgb[2]];
    return this.applyPixel([rgb[0], rgb[1], rgb[2]]);
  }

  /** Transforms one normalized RGB pixel. Subclasses override with stage math. */
  applyPixel(rgb: [number, number, number]): [number, number, number] {
    return [rgb[0], rgb[1], rgb[2]];
  }

  /** Creates a header element for this module card. */
  createCardHeader(title = this.name, doc?: DocumentLike): ElementLike | null {
    const targetDoc =
      doc ?? (globalThis as { document?: DocumentLike }).document ?? null;
    if (!targetDoc) return null;
    const header = targetDoc.createElement("div");
    header.className = "lut3d-card-header";
    header.textContent = title;
    return header;
  }

  /** Creates a labeled range slider bound to `this.params[key]`. */
  createSliderControl(
    label: string,
    key: string,
    min: number,
    max: number,
    step: number,
    value: number,
    doc?: DocumentLike,
  ): ElementLike | null {
    const targetDoc =
      doc ?? (globalThis as { document?: DocumentLike }).document ?? null;
    if (!targetDoc) return null;
    const row = targetDoc.createElement("label");
    row.className = "lut3d-slider-row";
    const span = targetDoc.createElement("span");
    span.textContent = label;
    const input = targetDoc.createElement("input");
    input.setAttribute("type", "range");
    input.setAttribute("min", String(min));
    input.setAttribute("max", String(max));
    input.setAttribute("step", String(step));
    input.value = String(value);
    input.addEventListener?.("input", () => {
      const next = Number(input.value);
      if (Number.isFinite(next)) {
        this.params[key] = next;
        this.onParamChange();
      }
    });
    this.#sliders.set(key, input);
    row.append(span, input);
    return row;
  }

  /** Notifies owning grading pipeline that a parameter changed. */
  onParamChange(): void {
    this.onChange?.();
  }

  /** Resets all parameters to their default values. */
  reset(): void {
    this.params = { ...this.defaults };
    this.updateUI();
    this.onParamChange();
  }

  /** Synchronizes created UI controls with current parameter values. */
  updateUI(): void {
    for (const [key, input] of this.#sliders) {
      if (key in this.params) input.value = String(this.params[key]);
    }
  }

  /** Serializes module state to a plain JSON object. */
  toJSON(): ModuleJSON {
    return {
      id: this.id,
      name: this.name,
      enabled: this.enabled,
      params: structuredClone(this.params),
    };
  }

  /** Restores module enabled flag and parameter values from JSON. */
  fromJSON(data: Partial<ModuleJSON> | null | undefined): void {
    if (!data || typeof data !== "object") return;
    if (typeof data.enabled === "boolean") this.enabled = data.enabled;
    if (data.params && typeof data.params === "object") {
      this.params = { ...this.defaults, ...structuredClone(data.params) };
    }
    this.updateUI();
  }
}
