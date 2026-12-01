import { mountGradeWheel } from "./inspector-grade-wheel.js";
import {
  DEFAULT_MAXIMUM_BYTES,
  parseCubeLut,
  sampleCubeLut,
  type CubeLut,
} from "@fourjs/assets";
import { hsvToRGB, rgbToHSV, type ColorRGB } from "@fourjs/math";
import {
  gradeCube,
  gradePng,
  saveGradeFile,
} from "./inspector-grade-export.js";
import { ColorLutEffect } from "@fourjs/render";
import {
  ParameterInspector,
  type ParameterElement,
} from "./inspector-parameters.js";

import {
  addGradeCurveControls,
  copyGradeCurves,
  gradeCurveTransform,
  type EditableGradeCurves,
  type InspectorCurveChannel,
  type InspectorGradeCurves,
} from "./inspector-grade-curves.js";

import {
  INSPECTOR_GRADE_PRESETS,
  presetStages,
  type InspectorGradePreset,
} from "./inspector-grade-presets.js";

function field(
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  initial = 0,
) {
  return { key, label, min, max, step, initial };
}
const wheel = ["red", "green", "blue", "master"].map((k) =>
  field(k, k[0].toUpperCase() + k.slice(1), -1, 1, 0.01),
);
const definitions = {
  whiteBalance: {
    label: "White balance",
    fields: [
      field("temperature", "Temperature", -100, 100, 1),
      field("tint", "Tint", -100, 100, 1),
    ],
  },
  exposure: {
    label: "Exposure",
    fields: [field("exposure", "Exposure", -3, 3, 0.05)],
  },
  brightness: {
    label: "Brightness",
    fields: [field("brightness", "Brightness", -1, 1, 0.02)],
  },
  hue: { label: "Hue", fields: [field("hue", "Hue shift", -180, 180, 1)] },
  contrast: {
    label: "Contrast",
    fields: [
      field("contrast", "Contrast", 0.2, 2, 0.01, 1),
      field("pivot", "Pivot", 0.1, 0.9, 0.01, 0.5),
    ],
  },
  saturation: {
    label: "Saturation",
    fields: [field("saturation", "Saturation", 0, 2, 0.01, 1)],
  },
  vibrance: {
    label: "Vibrance",
    fields: [field("vibrance", "Vibrance", -1, 1, 0.01)],
  },
  cube: {
    label: "Imported LUT",
    fields: [field("weight", "Mix weight", 0, 1, 0.01, 1)],
  },
  lift: { label: "Lift", fields: wheel },
  gamma: { label: "Gamma", fields: wheel },
  gain: { label: "Gain", fields: wheel },
  offset: { label: "Offset", fields: wheel },
  curves: { label: "Curves", fields: [] },
};
/** An editable operation in the color grading pipeline. */
export type InspectorGradeOperation = keyof typeof definitions;

/** One enabled or bypassed grading stage. Field names correspond to its controls. */
export interface InspectorGradeStage {
  readonly kind: InspectorGradeOperation;
  /** Original CUBE file contents for an imported table. */
  readonly cube?: string;
  readonly enabled?: boolean;
  readonly params?: Readonly<Record<string, number>>;
  /** Only a curves stage accepts channel control points. */
  readonly curves?: InspectorGradeCurves;
}

interface Stage {
  kind: InspectorGradeOperation;
  enabled: boolean;
  params: Record<string, number>;
  cube?: string;
  table?: CubeLut;
  curves?: EditableGradeCurves;
}
function prepare(input: InspectorGradeStage): Stage {
  if (!Object.hasOwn(definitions, input.kind))
    throw new RangeError("Unknown grade operation.");
  const fields = definitions[input.kind].fields,
    params: Record<string, number> = {};
  for (const key of Object.keys(input.params ?? {}))
    if (!fields.some((f) => f.key === key))
      throw new RangeError("Unknown grade field: " + key);
  for (const { key, min, max, initial } of fields) {
    const n = input.params?.[key] ?? initial;
    if (!Number.isFinite(n) || n < min || n > max)
      throw new RangeError("Grade field is outside its range: " + key);
    params[key] = n;
  }
  if (input.curves && input.kind !== "curves")
    throw new RangeError("Only a curves stage accepts curve points.");
  if (input.kind === "cube") {
    if (typeof input.cube !== "string")
      throw new RangeError("An imported grade needs CUBE file contents.");
    return {
      kind: input.kind,
      enabled: input.enabled ?? true,
      params,
      cube: input.cube,
      table: parseCubeLut(input.cube),
    };
  }
  if (input.cube !== undefined)
    throw new RangeError("Only an imported grade accepts CUBE contents.");
  return {
    kind: input.kind,
    enabled: input.enabled ?? true,
    params,
    ...(input.kind === "curves" && { curves: copyGradeCurves(input.curves) }),
  };
}
type Transform = (rgb: ColorRGB) => void;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
function transform({ kind, params: p, curves, table }: Stage): Transform {
  if (curves) return gradeCurveTransform(curves);
  if (table) {
    const color = new Float32Array(3);
    return (rgb) => {
      sampleCubeLut(table, rgb, color);
      for (let channel = 0; channel < 3; channel++)
        rgb[channel] += (color[channel] - rgb[channel]) * p.weight;
    };
  }
  if (kind === "whiteBalance")
    return (c) => {
      c[0] += p.temperature / 1000;
      c[1] -= p.tint / 1000;
      c[2] -= p.temperature / 1000;
    };
  if (kind === "exposure" || kind === "brightness" || kind === "contrast") {
    const factor =
      kind === "exposure"
        ? 2 ** p.exposure
        : kind === "contrast"
          ? p.contrast
          : 1;
    const bias =
      kind === "brightness"
        ? p.brightness
        : kind === "contrast"
          ? p.pivot * (1 - factor)
          : 0;
    return (c) => {
      for (let i = 0; i < 3; i++) c[i] = c[i] * factor + bias;
    };
  }
  if (kind === "hue" || kind === "saturation" || kind === "vibrance")
    return (c) => {
      for (let i = 0; i < 3; i++) c[i] = Math.max(0, c[i]);
      rgbToHSV(c, c);
      // Hue rotation preserves HDR value. Saturation and vibrance use normalized RGB.
      const v = c[2];
      if (kind === "hue") c[0] += p.hue / 360;
      else if (kind === "saturation") c[1] *= p.saturation;
      else c[1] += (p.vibrance > 0 ? 1 - c[1] : c[1]) * p.vibrance * 0.5;
      hsvToRGB(c, c);
      if (kind === "hue" && v > 1) for (let i = 0; i < 3; i++) c[i] *= v;
    };
  const weights = [p.red, p.green, p.blue].map((v) => v + p.master);
  const factors = weights.map((v) =>
    kind === "gamma" ? 2 ** -v : Math.max(0, 1 + v),
  );
  return (c) => {
    for (let i = 0; i < 3; i++) {
      if (kind === "lift") c[i] += weights[i] * (1 - clamp(c[i]));
      else if (kind === "gamma") c[i] = c[i] > 0 ? c[i] ** factors[i] : c[i];
      else if (kind === "gain") c[i] *= factors[i];
      else c[i] += weights[i];
    }
  };
}
function writeTable(
  stages: readonly Stage[],
  size: number,
  target: Float32Array,
) {
  const steps = stages
    .filter(
      (s) =>
        s.enabled &&
        (s.table
          ? s.params.weight !== 0
          : s.curves !== undefined ||
            definitions[s.kind].fields.some(
              (f) => s.params[f.key] !== f.initial,
            )),
    )
    .map(transform);
  let offset = 0;
  const c: ColorRGB = [0, 0, 0],
    scale = 1 / (size - 1);
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        c[0] = r * scale;
        c[1] = g * scale;
        c[2] = b * scale;
        for (const step of steps) step(c);
        target[offset++] = clamp(c[0]);
        target[offset++] = clamp(c[1]);
        target[offset++] = clamp(c[2]);
      }
}

/** Edits an ordered grade and keeps a live, reusable post-processing effect bound to its LUT. */
export class ColorGradingInspector {
  readonly effect: ColorLutEffect;
  #data: Float32Array;
  #scratch: Float32Array;
  readonly #root: ParameterElement;
  readonly #fileStatus: ParameterElement;
  readonly #filePicker: ParameterElement;
  readonly #fileInput: ParameterElement & { files?: ArrayLike<Blob> | null };
  #selection = 0;
  readonly #readFile = () => {
    void this.#loadFile();
  };
  async #loadFile() {
    const request = ++this.#selection;
    const file = this.#fileInput.files?.[0];
    if (!file) return;
    this.#fileInput.value = "";
    this.#fileStatus.textContent = "";
    try {
      if (file.size > DEFAULT_MAXIMUM_BYTES)
        throw new RangeError("CUBE file exceeds the asset size limit.");
      const text = await file.text();
      if (request === this.#selection) this.importCube(text);
    } catch (error) {
      if (request === this.#selection)
        this.#fileStatus.textContent = String(error);
    }
  }
  readonly #panels: ParameterInspector[] = [];
  #stages: Stage[];
  readonly #curveChannels = new Map<number, InspectorCurveChannel>();
  #disposed = false;
  #preset?: InspectorGradePreset;
  #newKind: InspectorGradeOperation = "exposure";
  constructor(
    host: ParameterElement,
    stages: readonly InspectorGradeStage[] = [
      { kind: "exposure" },
      { kind: "contrast" },
      { kind: "saturation" },
    ],
    readonly size = 32,
  ) {
    if (!Number.isInteger(size) || size < 2 || size > 64)
      throw new RangeError("Inspector LUT size must be from 2 to 64.");
    this.#stages = stages.map(prepare);
    this.#data = new Float32Array(3 * size ** 3);
    this.#scratch = new Float32Array(this.#data.length);
    writeTable(this.#stages, size, this.#data);
    this.effect = new ColorLutEffect({
      size,
      rgb: this.#data,
      domainMin: [0, 0, 0],
      domainMax: [1, 1, 1],
    });
    this.#root = host.ownerDocument.createElement("section");
    this.#root.setAttribute("aria-label", "Color grading");
    host.append(this.#root);
    this.#fileStatus = host.ownerDocument.createElement("output");
    this.#fileStatus.setAttribute("aria-live", "polite");
    this.#filePicker = host.ownerDocument.createElement("label");
    this.#filePicker.textContent = "Import CUBE";
    this.#fileInput = host.ownerDocument.createElement("input");
    this.#fileInput.setAttribute("type", "file");
    this.#fileInput.setAttribute("accept", ".cube");
    this.#fileInput.addEventListener("change", this.#readFile);
    this.#filePicker.append(this.#fileInput);
    this.#controls();
  }
  /** Current grading configuration in application order. */
  get stages(): readonly InspectorGradeStage[] {
    return this.#stages.map(({ kind, enabled, params, curves, cube }) => ({
      kind,
      enabled,
      params: { ...params },
      ...(curves && { curves: copyGradeCurves(curves) }),
      ...(cube !== undefined && { cube }),
    }));
  }
  /** Returns an independent red-fastest table suitable for saving or creating another effect. */
  exportLut() {
    return {
      size: this.size,
      rgb: this.#data.slice(),
      domainMin: [0, 0, 0] as const,
      domainMax: [1, 1, 1] as const,
    };
  }
  /** Appends a CUBE table, including its input domain, as a live mixable stage. */
  importCube(text: string, weight = 1): void {
    if (this.#disposed) throw new Error("Color grading inspector is disposed.");
    this.#replace([
      ...this.#stages,
      prepare({ kind: "cube", cube: text, params: { weight } }),
    ]);
  }
  /** Exports the active stages as a six-decimal Adobe CUBE table. */
  exportCube(title = "Color Grade"): string {
    return gradeCube({ size: this.size, rgb: this.#data }, title);
  }
  /** Exports a lossless horizontal PNG strip of the current 8-bit grade. */
  exportPng(): Promise<Blob> {
    return gradePng(
      { size: this.size, rgb: this.#data },
      this.#root.ownerDocument,
    );
  }
  /** Replaces all grading operations and their controls after validating the complete configuration. */
  setStages(stages: readonly InspectorGradeStage[]): void {
    this.#replace(stages.map(prepare));
  }
  /** Apply a fresh copy of a built-in look. Selecting neutral restores the default grading order. */
  applyPreset(name: InspectorGradePreset): void {
    this.#replace(presetStages(name).map(prepare), name);
  }
  /** The active built-in look, or undefined after any manual stage edit. */
  get preset(): InspectorGradePreset | undefined {
    return this.#preset;
  }
  #replace(stages: Stage[], name?: InspectorGradePreset) {
    if (this.#disposed) throw new Error("Color grading inspector is disposed.");
    this.#apply(stages);
    this.#preset = name;
    this.#curveChannels.clear();
    this.#controls();
  }
  #apply(stages: Stage[]) {
    writeTable(stages, this.size, this.#scratch);
    this.effect.setSamples(this.#scratch);
    [this.#data, this.#scratch] = [this.#scratch, this.#data];
    this.#stages = stages;
  }
  #edit(index: number, stage: Stage) {
    const next = this.#stages.slice();
    next[index] = stage;
    this.#apply(next);
    this.#preset = undefined;
    this.#panels[0].refresh();
  }
  #controls() {
    for (const panel of this.#panels) panel.dispose();
    this.#panels.length = 0;
    this.#filePicker.remove();
    this.#fileStatus.remove();
    const tools = new ParameterInspector(this.#root, "Color grading");
    this.#panels.push(tools);
    const kinds = new Map(
      Object.entries(definitions)
        .filter(([key]) => key !== "cube")
        .map(([key, def]) => [def.label, key as InspectorGradeOperation]),
    );
    tools.addChoice(
      "Operation",
      kinds,
      () => this.#newKind,
      (v) => {
        this.#newKind = v;
      },
    );
    tools.addAction("Add stage", () =>
      this.#replace([...this.#stages, prepare({ kind: this.#newKind })]),
    );
    tools.addAction("Save CUBE", () => {
      void this.#save("cube");
    });
    tools.addAction("Save PNG", () => {
      void this.#save("png");
    });
    const presets = new Map<string, InspectorGradePreset | undefined>([
      ["Custom", undefined],
    ]);
    for (const name of INSPECTOR_GRADE_PRESETS) presets.set(name, name);
    tools.addChoice(
      "Preset",
      presets,
      () => this.#preset,
      (name) => {
        if (name) this.applyPreset(name);
        else this.#preset = undefined;
      },
    );
    tools.addAction("Reset grade", () => this.applyPreset("Neutral (Default)"));
    this.#stages.forEach((stage, i) => {
      const def = definitions[stage.kind],
        panel = new ParameterInspector(
          this.#root,
          stage.table?.title || def.label,
        );
      this.#panels.push(panel);
      panel.addBoolean(
        "Enabled",
        () => this.#stages[i].enabled,
        (v) => {
          this.#edit(i, { ...this.#stages[i], enabled: v });
        },
      );
      let wheelControl: ReturnType<typeof mountGradeWheel> | undefined;
      if (def.fields === wheel) {
        const changeBalance = (balance: Record<string, number>) => {
          const current = this.#stages[i];
          this.#edit(i, {
            ...current,
            params: { ...current.params, ...balance },
          });
          panel.refresh();
        };
        panel.addCustom((host) => {
          wheelControl = mountGradeWheel(
            host,
            def.label,
            () => this.#stages[i].params,
            changeBalance,
          );
          return wheelControl.dispose;
        });
        panel.addAction("Reset color balance", () => {
          changeBalance({ red: 0, green: 0, blue: 0 });
          wheelControl?.refresh();
        });
      }
      for (const f of def.fields)
        panel.addNumber(
          f.label,
          () => this.#stages[i].params[f.key],
          (v) => {
            const current = this.#stages[i];
            this.#edit(i, {
              ...current,
              params: { ...current.params, [f.key]: v },
            });
            wheelControl?.refresh();
          },
          f,
        );
      if (stage.curves)
        addGradeCurveControls(
          panel,
          stage.curves,
          this.#curveChannels.get(i) ?? "rgb",
          (channel) => {
            this.#curveChannels.set(i, channel);
            this.#controls();
          },
          (points) => {
            const current = this.#stages[i];
            const channel = this.#curveChannels.get(i) ?? "rgb";
            this.#edit(i, {
              ...current,
              curves: { ...current.curves!, [channel]: points },
            });
          },
        );
      const move = (j: number) => {
        const next = this.#stages.slice();
        [next[i], next[j]] = [next[j], next[i]];
        this.#replace(next);
      };
      if (i > 0) panel.addAction("Move up", () => move(i - 1));
      if (i + 1 < this.#stages.length)
        panel.addAction("Move down", () => move(i + 1));
      panel.addAction("Reset stage", () =>
        this.#replace(
          this.#stages.map((s, j) =>
            j !== i
              ? s
              : s.table
                ? { ...s, params: { weight: 1 } }
                : prepare({ kind: s.kind, enabled: s.enabled }),
          ),
        ),
      );
      panel.addAction("Remove stage", () =>
        this.#replace(this.#stages.filter((_, j) => i !== j)),
      );
    });
    this.#root.append(this.#filePicker, this.#fileStatus);
  }
  async #save(format: "cube" | "png") {
    this.#fileStatus.textContent = "";
    try {
      const file =
        format === "png"
          ? await this.exportPng()
          : new Blob([this.exportCube()], { type: "text/plain" });
      saveGradeFile(
        this.#root.ownerDocument,
        file,
        `Color Grade_${this.size}x${this.size}.${format}`,
      );
    } catch (error) {
      this.#fileStatus.textContent = String(error);
    }
  }
  /** Releases the editor's LUT and removes its controls. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#selection++;
    this.#fileInput.removeEventListener("change", this.#readFile);
    for (const panel of this.#panels) panel.dispose();
    this.#panels.length = 0;
    this.effect.dispose();
    this.#root.remove();
  }
}
