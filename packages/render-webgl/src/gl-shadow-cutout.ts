import type { RenderItem } from "@fourjs/render";
import { GlCutoutUniforms } from "./gl-cutout.js";
import type { GeometryRecord } from "./gl-geometry.js";
import { GL, type WebglContext, type GlProgramHandle } from "./gl-program.js";
import type { RenderTargetCache } from "./gl-render-target.js";
import type { TextureCache } from "./gl-texture.js";
import { resolveTexture, type TextureDrawTarget } from "./resolve-texture.js";

/** Mask binding belongs to the registered caster, so shadowless bundles omit it. */
export class GlShadowCutout extends GlCutoutUniforms {
  readonly #context: WebglContext;
  constructor(gl: WebglContext, program: GlProgramHandle, label: string) {
    super(gl, program, label);
    this.#context = gl;
  }
  /** Reports whether to skip the draw or restore the texture binding after the pass. */
  apply(
    item: RenderItem,
    geometry: GeometryRecord,
    textures: TextureCache | null,
    renderTargets: RenderTargetCache,
    target: TextureDrawTarget,
  ): "skip" | "mapped" | "plain" {
    const material =
      item.kind === "node" || item.kind === "particles" ? null : item.material;
    const cutoff =
      item.shadowCutout === undefined
        ? (material?.alphaCutoff ?? null)
        : (item.shadowCutout?.cutoff ?? null);
    const texture =
      material?.kind === "sprite" ? material.texture : material?.map;
    const vertexColors =
      cutoff !== null &&
      (((material?.kind === "standard" || material?.kind === "unlit") &&
        material.vertexColors === true) ||
        item.geometry.instanceTinted === true) &&
      geometry.colorBuffer !== null;
    let mapped = false;
    if (cutoff !== null && texture != null && geometry.uvBuffer !== null) {
      const map =
        textures && resolveTexture(textures, renderTargets, target, texture);
      if (map === null) return "skip";
      this.#context.activeTexture(GL.TEXTURE0);
      this.#context.bindTexture(GL.TEXTURE_2D, map);
      mapped = true;
    }
    // r187 clones a depth material with opacity 1 regardless of surface tint.
    if (!mapped && !vertexColors && cutoff !== null && cutoff > 1)
      return "skip";
    this.set(
      1,
      mapped || vertexColors ? cutoff : null,
      material?.kind === "standard" ? material.textureTransformRows : null,
      mapped,
      vertexColors,
    );
    return mapped ? "mapped" : "plain";
  }
}
