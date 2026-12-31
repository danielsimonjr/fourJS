import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import {
  shaderRenderOutput,
  COPY_EFFECT,
  OUTPUT_TRANSFORM_EFFECT,
  type ShaderToneMappingOperator,
  type ScreenEffect,
} from "@fourjs/render";
import {
  NoToneMapping,
  LinearToneMapping,
  ReinhardToneMapping,
  CineonToneMapping,
  ACESFilmicToneMapping,
  AgXToneMapping,
  NeutralToneMapping,
} from "./constants.js";

const modes = new Map<number, ShaderToneMappingOperator>([
  [NoToneMapping, "none"],
  [LinearToneMapping, "linear"],
  [ReinhardToneMapping, "reinhard"],
  [CineonToneMapping, "cineon"],
  [ACESFilmicToneMapping, "aces-filmic"],
  [AgXToneMapping, "agx"],
  [NeutralToneMapping, "neutral"],
]);
const linearGraphs = new Map<ShaderToneMappingOperator, ShaderGraph>();

/** The only transfer to sRGB occurs at presentation. Offscreen output stays in linear light. */
export function outputEffect(
  mode: number,
  exposure: number,
  srgb: boolean,
): ScreenEffect {
  const toneMapping = modes.get(mode);
  if (!toneMapping)
    throw new RangeError("Unknown or custom tone mapping is unsupported.");
  if (!Number.isFinite(Math.fround(exposure)) || exposure < 0)
    throw new RangeError("Expected finite nonnegative tone mapping exposure.");
  if (toneMapping === "none")
    return srgb ? OUTPUT_TRANSFORM_EFFECT : COPY_EFFECT;
  if (srgb) return { kind: "output-transform", toneMapping, exposure };
  let graph = linearGraphs.get(toneMapping);
  if (!graph) {
    const b = new ShaderGraphBuilder("screen");
    b.output.color = shaderRenderOutput(b, b.sampler("source"), {
      toneMapping,
      premultipliedAlpha: false,
      exposure: b.uniform("exposure", "float"),
    });
    graph = b.graph();
    linearGraphs.set(toneMapping, graph);
  }
  return { kind: "graph", graph, uniforms: { exposure } };
}
