import { isRenderTargetTexture, type Renderer } from "@fourjs/render";
import type { GlTexture } from "./gl-program.js";
import type { RenderTargetCache } from "./gl-render-target.js";
import type { TextureCache, CacheableTexture } from "./gl-texture.js";
/** Framebuffer destination of an ordinary renderer draw. */
export type TextureDrawTarget = NonNullable<Parameters<Renderer["render"]>[3]>;
/**
 * Turns a texture a material points at into the GL texture to bind, whichever
 * kind it is (R-4, 2026-08-07) — the one place in the draw path that knows
 * there are two.
 *
 * An ordinary `Texture` is uploaded from its CPU-side texels by
 * {@link TextureCache}. A {@link @fourjs/render!RenderTargetTexture | render-target
 * texture} has none — it *is* a framebuffer's colour attachment — so it resolves
 * through {@link RenderTargetCache} instead, which allocates the framebuffer if
 * this is the first the backend has heard of it. That is what makes sampling a
 * target that has never been rendered into read as transparent black rather
 * than fail.
 *
 * `null` means "do not bind this": a disposed resource, an allocation GL
 * refused, or — the case only this function can see — a **feedback loop**, a
 * material sampling the very target this frame is drawing into. Reading and
 * writing one surface in a single pass is undefined behaviour on every backend,
 * and undefined content is worse than a missing draw, so the draw is dropped
 * exactly as a disposed texture's is (§83). Ping-pong between two targets to
 * express what that draw was reaching for.
 *
 * The non-target path is one `isRenderTargetTexture` marker read away from what
 * it was before, and issues the identical GL call — which is what keeps a scene
 * that never renders to texture byte-identical at the GL boundary.
 */
export function resolveTexture(
  textures: TextureCache,
  renderTargets: RenderTargetCache,
  activeTarget: TextureDrawTarget | null,
  texture: CacheableTexture | null,
): GlTexture | null {
  if (texture === null) return null;
  if (!isRenderTargetTexture(texture)) {
    return textures.acquire(texture)?.texture ?? null;
  }
  const source = texture.renderTarget;
  if (source === activeTarget) {
    return null;
  }
  return renderTargets.acquire(source, true)?.texture ?? null;
}
