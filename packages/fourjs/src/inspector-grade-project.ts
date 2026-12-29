import { parseCubeLut } from "@fourjs/assets";
import { copyGradeCurves } from "./inspector-grade-curves.js";
import { presetStages } from "./inspector-grade-presets.js";
import type { InspectorGradeStage } from "./inspector-grade-stages.js";

const toneModes = [
  [0, "none", "None"],
  [1, "linear", "Linear"],
  [2, "reinhard", "Reinhard"],
  [3, "cineon", "Cineon"],
  [4, "aces-filmic", "ACES Filmic"],
  [6, "agx", "AgX"],
  [7, "neutral", "Neutral"],
] as const;
/** Tone mapping modes supported by the grading project and renderer output pass. */
export type InspectorToneMapping = (typeof toneModes)[number][1];
export const toneChoices = /* @__PURE__ */ new Map<
  string,
  InspectorToneMapping
>(toneModes.map(([, key, label]) => [label, key]));

type Params = Record<string, unknown>;
interface Card {
  type: string;
  mode?: string | null;
  enabled: boolean;
  params: Params;
}
const isObject = (value: unknown): value is Params =>
  typeof value === "object" && value !== null && !Array.isArray(value);
function invalid(): never {
  throw new RangeError("Invalid color grading project.");
}
const names = /* @__PURE__ */ new Map(
  Object.entries({
    hue: "hueShift",
    pivot: "contrastPivot",
    red: "r",
    green: "g",
    blue: "b",
    master: "y",
  }),
);
const nativeNames = /* @__PURE__ */ new Map([...names].map(([k, v]) => [v, k]));
const wheels = ["lift", "gamma", "gain", "offset"];
function card(stage: InspectorGradeStage): Card {
  const { kind, enabled = true } = stage;
  if (kind === "cube") {
    const { title, size, domainMin, domainMax, rgb } = parseCubeLut(
      stage.cube!,
    );
    const dataLines = [];
    for (let i = 0; i < rgb.length; i += 3)
      dataLines.push([rgb[i], rgb[i + 1], rgb[i + 2]]);
    return {
      type: "importedCube",
      enabled,
      params: {
        title: title ?? "Imported LUT",
        size,
        domainMin,
        domainMax,
        dataLines,
        weight: stage.params!.weight,
      },
    };
  }
  const params =
    kind === "curves"
      ? { curves: stage.curves }
      : Object.fromEntries(
          Object.entries(stage.params!).map(([k, v]) => [names.get(k) ?? k, v]),
        );
  if (wheels.includes(kind))
    return {
      type: "colorWheel",
      mode: kind === "gamma" ? "gammaBal" : kind,
      enabled,
      params,
    };
  return { type: kind, enabled, params };
}
/** Writes an r187 version-two project with native input domains on imported LUTs. */
export function writeGradeProject(
  stages: readonly InspectorGradeStage[],
  lutSize: number,
  mode: InspectorToneMapping,
  exposure: number,
) {
  const selectedToneMapping = toneModes.find(([, name]) => name === mode)![0];
  const pipelineOrder = ["renderer"];
  const modules: Record<string, Card> = {
    renderer: {
      type: "renderer",
      enabled: true,
      params: { toneMapping: selectedToneMapping, exposure },
    },
  };
  for (const [index, stage] of stages.entries()) {
    const entry = card(stage);
    const kind = entry.mode ?? entry.type;
    const id =
      entry.type === "importedCube" || Object.hasOwn(modules, kind)
        ? kind + "_" + index
        : kind;
    modules[id] = entry;
    pipelineOrder.push(id);
  }
  modules.output = { type: "output", enabled: true, params: {} };
  pipelineOrder.push("output");
  return JSON.stringify(
    { version: 2, lutSize, selectedToneMapping, pipelineOrder, modules },
    null,
    2,
  );
}
function triple(value: unknown) {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !value.every((n) => typeof n === "number" && Number.isFinite(n))
  )
    return invalid();
  return value.join(" ");
}
function cubeText(params: Params) {
  const { title, size, dataLines } = params;
  if (
    typeof size !== "number" ||
    !Number.isSafeInteger(size) ||
    size < 2 ||
    !Array.isArray(dataLines) ||
    dataLines.length !== size ** 3
  )
    return invalid();
  if (
    title !== undefined &&
    (typeof title !== "string" || /["\r\n]/.test(title))
  )
    return invalid();
  const lines = [`LUT_3D_SIZE ${size}`];
  if (title) lines.push(`TITLE "${title}"`);
  if (params.domainMin !== undefined)
    lines.push("DOMAIN_MIN " + triple(params.domainMin));
  if (params.domainMax !== undefined)
    lines.push("DOMAIN_MAX " + triple(params.domainMax));
  for (const row of dataLines) lines.push(triple(row));
  return lines.join("\n");
}
function stage(entry: Params): InspectorGradeStage {
  const { params, type, enabled = true, mode } = entry;
  if (
    !isObject(params) ||
    typeof type !== "string" ||
    typeof enabled !== "boolean"
  )
    return invalid();
  if (type === "importedCube")
    return {
      kind: "cube",
      enabled,
      cube: cubeText(params),
      params: { weight: (params.weight ?? 1) as number },
    };
  if (type === "curves") {
    if (
      !isObject(params.curves) ||
      Object.values(params.curves).some(
        (points) => !Array.isArray(points) || points.length === 0,
      )
    )
      return invalid();
    return {
      kind: "curves",
      enabled,
      curves: params.curves,
    };
  }
  const kind =
    type === "colorWheel" ? (mode === "gammaBal" ? "gamma" : mode) : type;
  if (
    typeof kind !== "string" ||
    (type === "colorWheel" && !wheels.includes(kind))
  )
    return invalid();
  return {
    kind: kind as InspectorGradeStage["kind"],
    enabled,
    params: Object.fromEntries(
      Object.entries(params).map(([k, v]) => [
        nativeNames.get(k) ?? k,
        v as number,
      ]),
    ),
  };
}
/** Earlier projects store one parameter set per operation in source application order. */
function legacyStages(params: Params): InspectorGradeStage[] {
  const stages: InspectorGradeStage[] = [];
  function scalars(
    kind: InspectorGradeStage["kind"],
    defaults: Record<string, number>,
  ) {
    const keys = Object.keys(defaults).filter((key) =>
      Object.hasOwn(params, key),
    );
    if (keys.some((key) => params[key] !== defaults[key])) {
      stages.push(
        stage({
          type: kind,
          params: Object.fromEntries(keys.map((key) => [key, params[key]])),
        }),
      );
    }
  }
  scalars("whiteBalance", { temperature: 0, tint: 0 });
  scalars("exposure", { exposure: 0 });
  scalars("brightness", { brightness: 0 });
  scalars("hue", { hueShift: 0 });
  for (const id of ["lift", "gammaBal", "gain", "offset"]) {
    const wheel = params[id];
    if (wheel === undefined) continue;
    if (!isObject(wheel)) return invalid();
    if (Object.values(wheel).some((value) => value !== 0))
      stages.push(stage({ type: "colorWheel", mode: id, params: wheel }));
  }
  if (params.curves !== undefined) {
    const entry = stage({ type: "curves", params: { curves: params.curves } });
    const curves = copyGradeCurves(entry.curves);
    if (
      Object.values(curves).some(
        (points) => points.length !== 2 || points.some((p) => p.x !== p.y),
      )
    )
      stages.push(entry);
  }
  scalars("contrast", { contrast: 1, contrastPivot: 0.5 });
  scalars("saturation", { saturation: 1 });
  scalars("vibrance", { vibrance: 0 });
  if (!stages.length) stages.push(...presetStages("Neutral (Default)"));
  if (params.importedCubes !== undefined) {
    if (!isObject(params.importedCubes)) return invalid();
    for (const cube of Object.values(params.importedCubes))
      stages.push(stage({ type: "importedCube", params: cube }));
  }
  return stages;
}

/** Reads active ordered cards or the earlier flat parameters accepted by r187. */
export function readGradeProject(
  text: string,
  current: { size: number; mode: InspectorToneMapping; exposure: number },
) {
  const project: unknown = JSON.parse(text);
  if (!isObject(project)) return invalid();
  if (project.modules === undefined) {
    const params = project.params === undefined ? project : project.params;
    if (
      !isObject(params) ||
      (project.params === undefined &&
        !["temperature", "contrast", "curves"].some((k) =>
          Object.hasOwn(project, k),
        ))
    )
      return invalid();
    const tone = params.rendererToneMapping ?? project.selectedToneMapping;
    const mode =
      tone === undefined
        ? current.mode
        : toneModes.find(([id]) => id === tone)?.[1];
    const size = project.lutSize ?? current.size;
    const exposure = params.rendererExposure ?? current.exposure;
    return {
      ...settings(size, mode, exposure),
      stages: legacyStages(params),
      applyOutput: tone !== undefined || params.rendererExposure !== undefined,
    };
  }
  if (
    project.version !== 2 ||
    !isObject(project.modules) ||
    !Array.isArray(project.pipelineOrder)
  )
    return invalid();
  const { lutSize: size, modules, pipelineOrder } = project;
  if (new Set(pipelineOrder).size !== pipelineOrder.length) return invalid();
  const stages: InspectorGradeStage[] = [];
  let tone = project.selectedToneMapping ?? 0,
    exposure: unknown = 1;
  for (const id of pipelineOrder) {
    if (typeof id !== "string" || !Object.hasOwn(modules, id)) return invalid();
    const entry = modules[id];
    if (!isObject(entry)) return invalid();
    if (id === "renderer") {
      if (!isObject(entry.params)) return invalid();
      tone = entry.params.toneMapping ?? tone;
      exposure = entry.params.exposure ?? 1;
    } else if (id !== "output") stages.push(stage(entry));
  }
  const mode = toneModes.find(([value]) => value === tone)?.[1];
  return { ...settings(size, mode, exposure), stages, applyOutput: true };
}
function settings(
  size: unknown,
  mode: InspectorToneMapping | undefined,
  exposure: unknown,
) {
  if (
    typeof size !== "number" ||
    !Number.isInteger(size) ||
    size < 2 ||
    size > 64 ||
    !mode ||
    typeof exposure !== "number" ||
    !Number.isFinite(exposure) ||
    exposure < 0.1 ||
    exposure > 5
  )
    return invalid();
  return { size, mode, exposure };
}
