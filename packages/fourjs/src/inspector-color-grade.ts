import { bindGradeGraph } from "./inspector-grade-graph.js";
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
import {
  ColorLutEffect,
  type OutputTransformEffect,
  type RenderGraph,
} from "@fourjs/render";
import {
  readGradeProject,
  writeGradeProject,
  toneChoices,
  type InspectorToneMapping,
} from "./inspector-grade-project.js";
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
    const value = input.params?.[key];
    const n = value === undefined ? initial : value;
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
  readonly #filePickers: { label: ParameterElement; dispose(): void }[];
  #selection = 0;
  #picker(label: string, extension: string, load: (text: string) => void) {
    const doc = this.#root.ownerDocument;
    const picker = doc.createElement("label");
    picker.textContent = label;
    const input = doc.createElement("input") as ParameterElement & {
      files?: ArrayLike<Blob> | null;
    };
    input.setAttribute("type", "file");
    input.setAttribute("accept", extension);
    const changed = async () => {
      const request = ++this.#selection;
      const file = input.files?.[0];
      if (!file) return;
      input.value = "";
      this.#fileStatus.textContent = "";
      try {
        if (file.size > DEFAULT_MAXIMUM_BYTES)
          throw new RangeError("Grade file exceeds the asset size limit.");
        const text = await file.text();
        if (request === this.#selection) load(text);
      } catch (error) {
        if (request === this.#selection)
          this.#fileStatus.textContent = String(error);
      }
    };
    const read = () => {
      void changed();
    };
    input.addEventListener("change", read);
    picker.append(input);
    return {
      label: picker,
      dispose: () => input.removeEventListener("change", read),
    };
  }
  readonly #panels: ParameterInspector[] = [];
  #stages: Stage[];
  readonly #curveChannels = new Map<number, InspectorCurveChannel>();
  #disposed = false;
  #preset?: InspectorGradePreset;
  #newKind: InspectorGradeOperation = "exposure";
  #size: number;
  #mode: InspectorToneMapping = "none";
  #outputEdited = false;
  #exposure = 1;
  readonly #output = {
    kind: "output-transform" as const,
    toneMapping: "none" as InspectorToneMapping,
    exposure: 1,
  };
  #binding?: {
    graph: RenderGraph;
    name: string;
    suspend: () => void;
    release: () => void;
  };
  #live = true;
  /** Enables or bypasses the grade on the connected compositor pass. */
  get sceneGradingEnabled(): boolean {
    return this.#binding !== undefined && this.#live;
  }
  set sceneGradingEnabled(value: boolean) {
    this.#live = value;
    if (!value) this.#binding?.suspend();
    this.#panels[0]?.refresh();
  }
  /** Grades the result of a named compositor effect. The original pass resumes when disconnected. */
  connect(graph: RenderGraph, name: string): void {
    if (this.#disposed) throw new Error("Color grading inspector is disposed.");
    const previous = this.#binding;
    if (previous?.graph === graph && previous.name === name) return;
    const binding = bindGradeGraph(
      graph,
      name,
      this.effect,
      (original) => (this.#outputEdited ? this.outputEffect : original),
      () => this.#live,
      () => {
        if (this.#binding?.release !== binding.release) return;
        this.#binding = undefined;
        if (!this.#disposed) this.#controls();
      },
    );
    const pass = graph.getPass(name)!.pass;
    if (
      !this.#outputEdited &&
      pass.kind === "effect" &&
      pass.effect.kind === "output-transform"
    ) {
      const mode = pass.effect.toneMapping ?? "none",
        exposure = pass.effect.exposure ?? 1;
      if (mode !== "aces" && exposure >= 0.1 && exposure <= 5) {
        this.#setOutput(mode, exposure);
        this.#outputEdited = false;
      }
    }
    this.#binding = { graph, name, ...binding };
    this.#live = true;
    previous?.release();
    this.#controls();
  }
  /** Restores the connected pass and releases any intermediate grading surface. */
  disconnect(): void {
    this.#binding?.release();
  }
  /** The current LUT resolution on each axis. */
  get size(): number {
    return this.#size;
  }
  /** Stable, live output pass for applying tone mapping and encoding the scene before grading. */
  get outputEffect(): OutputTransformEffect {
    return this.#output;
  }
  constructor(
    host: ParameterElement,
    stages: readonly InspectorGradeStage[] = [
      { kind: "exposure" },
      { kind: "contrast" },
      { kind: "saturation" },
    ],
    size = 32,
  ) {
    if (!Number.isInteger(size) || size < 2 || size > 64)
      throw new RangeError("Inspector LUT size must be from 2 to 64.");
    this.#size = size;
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
    this.#filePickers = [
      this.#picker("Import CUBE", ".cube", (text) => this.importCube(text)),
      this.#picker("Open grade project", ".json", (text) =>
        this.importProject(text),
      ),
    ];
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
  /** Saves the editable stage pipeline, LUT resolution and renderer settings as version-two JSON. */
  exportProject(): string {
    return writeGradeProject(
      this.stages,
      this.size,
      this.#mode,
      this.#exposure,
    );
  }
  /** Restores an editable grading project and updates the bound LUT and output pass. */
  importProject(text: string): void {
    if (this.#disposed) throw new Error("Color grading inspector is disposed.");
    const { stages, size, mode, exposure, applyOutput } = readGradeProject(
      text,
      { size: this.size, mode: this.#mode, exposure: this.#exposure },
    );
    const next = stages.map(prepare);
    this.#apply(next, size);
    if (applyOutput) this.#setOutput(mode, exposure);
    this.#preset = undefined;
    this.#curveChannels.clear();
    this.#controls();
  }
  #setOutput(mode: InspectorToneMapping, exposure: number) {
    this.#outputEdited = true;
    this.#mode = mode;
    this.#exposure = exposure;
    this.#output.toneMapping = mode;
    this.#output.exposure = mode === "none" ? 1 : exposure;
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
  #apply(stages: Stage[], size = this.size) {
    const resized = size !== this.size;
    const next = resized ? new Float32Array(3 * size ** 3) : this.#scratch;
    const scratch = resized ? new Float32Array(next.length) : this.#data;
    writeTable(stages, size, next);
    this.effect.setSamples(next, size);
    this.#size = size;
    this.#data = next;
    this.#scratch = scratch;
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
    for (const picker of this.#filePickers) picker.label.remove();
    this.#fileStatus.remove();
    const tools = new ParameterInspector(this.#root, "Color grading");
    this.#panels.push(tools);
    if (this.#binding)
      tools.addBoolean(
        "Grade scene",
        () => this.#live,
        (value) => {
          this.sceneGradingEnabled = value;
        },
      );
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
    tools.addAction("Save grade project", () => {
      void this.#save("json");
    });
    tools.addNumber(
      "LUT resolution",
      () => this.size,
      (value) => {
        const size = Math.round(value);
        if (size !== this.size) this.#apply(this.#stages, size);
      },
      { min: 2, max: 64, step: 1 },
    );
    tools.addChoice(
      "Tone mapping",
      toneChoices,
      () => this.#mode,
      (mode) => this.#setOutput(mode, this.#exposure),
    );
    tools.addNumber(
      "Renderer exposure",
      () => this.#exposure,
      (v) => this.#setOutput(this.#mode, v),
      { min: 0.1, max: 5, step: 0.05 },
    );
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
    this.#root.append(
      ...this.#filePickers.map((picker) => picker.label),
      this.#fileStatus,
    );
  }
  async #save(format: "cube" | "png" | "json") {
    this.#fileStatus.textContent = "";
    try {
      const file =
        format === "png"
          ? await this.exportPng()
          : format === "json"
            ? new Blob([this.exportProject()], { type: "application/json" })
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
    this.disconnect();
    this.#selection++;
    for (const picker of this.#filePickers) picker.dispose();
    for (const panel of this.#panels) panel.dispose();
    this.#panels.length = 0;
    this.effect.dispose();
    this.#root.remove();
  }
}
