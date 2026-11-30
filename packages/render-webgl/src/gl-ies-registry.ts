import type { SceneLights } from "@fourjs/render";
import type { GlFramebuffer, WebglContext } from "./gl-program.js";
import type { RenderTargetRecord } from "./gl-render-target.js";

/** Opt-in photometric depth-texture residency. */
export interface GlIesAtlas {
  bind(
    lights: SceneLights,
    shadow: RenderTargetRecord | null,
    surface: GlFramebuffer | null,
  ): void;
  dispose(): void;
}
/** Optional photometric shader and texture factory. */
export let glIes:
  | {
      shader: (source: string) => string;
      atlas: (gl: WebglContext) => GlIesAtlas;
    }
  | undefined;
/** Installs the native IES pipeline operations. */
export function setGlIes(value: NonNullable<typeof glIes>): void {
  glIes = value;
}
