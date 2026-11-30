import type { SceneLights, Renderer } from "@fourjs/render";
import type { WebglContext, GlProgramHandle } from "./gl-program.js";

interface GlClusterPipeline {
  shader(gl: WebglContext, source: string): string;
  bind(gl: WebglContext, program: GlProgramHandle): void;
  upload(
    gl: WebglContext,
    lights: SceneLights,
    view: Parameters<Renderer["render"]>[1][number],
  ): void;
  release(gl: WebglContext, lost?: boolean): void;
}
/** Optional Standard material cluster transport. */
export let glClusters: GlClusterPipeline | undefined;
/** Installs the cluster transport before Standard program compilation. */
export function setGlClusters(value: GlClusterPipeline): void {
  glClusters = value;
}
