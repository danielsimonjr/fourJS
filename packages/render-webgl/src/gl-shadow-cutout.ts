import type { RenderItem } from "@fourjs/render";
import { GlCutoutUniforms, CUTOUT_FRAGMENT } from "./gl-cutout.js";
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

/**
 * The caster fragment stage: a constant.
 *
 * The pass exists for its depth writes; the colour attachment of the shadow
 * target is written and never read. A stage declaring no output at all would
 * leave that attachment's contents *undefined* per GLES 3.0 rather than merely
 * unused, so one opaque white is written instead — defined behaviour for one
 * instruction, and a debug view of the map that shows a silhouette rather than
 * whatever the driver left there.
 *
 * `applyCutout()` is §69's transparent shadow mask (#1387a): r187's
 * `WebGLShadowMap` copies the caster material's `alphaTest` onto the depth
 * material — or a **fixed 0.5** under `alphaToCoverage`
 * (`WebGLShadowMap.js` lines 447–495) — and the depth fragment discards below
 * the test, so a failed fragment writes no depth and the receiver texel under
 * it stays lit. The test and the effective alpha it applies to travel on the
 * render item's `shadowCutout` snapshot (`@fourjs/render`'s `render-list.ts`),
 * which the caster pass uploads through `GlShadowCutout` — the same
 * mask-uniform shape the picking pass carries. Skinned casters draw the
 * sibling program (`gl-skinning.ts`), using this same fragment stage.
 */
export const SHADOW_FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

${CUTOUT_FRAGMENT}
out vec4 fragColor;

void main() {
  applyCutout();
  fragColor = vec4(1.0);
}
`;
