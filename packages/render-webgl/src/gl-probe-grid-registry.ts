import type { SceneLights } from "@fourjs/render";
import type { GlProgramHandle, WebglContext } from "./gl-program.js";

/** Native spatial lighting operations installed before program compilation. */
export interface GlProbeGridPipeline {
  shader(gl: WebglContext, source: string): string;
  resolve(gl: WebglContext, program: GlProgramHandle): () => void;
  update(gl: WebglContext, lights: SceneLights): void;
  release(gl: WebglContext, lost: boolean): void;
}
/** Active probe grid renderer extension. */
export let glProbeGrid: GlProbeGridPipeline | undefined;
/** Installs the spatial probe renderer operations. */
export function setGlProbeGrid(value: GlProbeGridPipeline): void {
  glProbeGrid = value;
}
