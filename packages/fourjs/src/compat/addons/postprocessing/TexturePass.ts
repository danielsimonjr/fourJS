import {
  COPY_EFFECT,
  createTextureOverlayEffect,
  isRenderTargetTexture,
  type RenderTargetTexture,
} from "@fourjs/render";
import { HalfFloatType } from "../../constants.js";
import { checkRaster } from "../../image-utils.js";
import { WebGLRenderTarget } from "../../render-target.js";
import { Texture, VideoTexture } from "../../texture.js";
import { ClearPass } from "./ClearPass.js";
import {
  Pass,
  checkBuffers,
  destination,
  drawEffect,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

type Input = Texture | RenderTargetTexture;

function sample(map: Input) {
  if (isRenderTargetTexture(map)) {
    if (map.renderTarget.disposed)
      throw new Error("TexturePass source target is disposed.");
    return map;
  }
  if (!(map instanceof Texture) || map.disposed)
    throw new TypeError(
      "Expected a live Texture or render target color texture.",
    );
  if (map instanceof VideoTexture) map.update();
  const texture = map.native;
  if (texture.disposed || texture.dimension !== "2d")
    throw new TypeError("TexturePass requires a live 2D texture.");
  return texture;
}

/** Overlay a borrowed 2D map or saved frame. Blend premultiplied RGBA below unit opacity. */
export class TexturePass extends Pass {
  override needsSwap = false;
  #scratch?: PassTarget;
  #clear?: ClearPass;

  constructor(
    public map: Input,
    public opacity = 1,
  ) {
    super();
  }

  #surface(read: PassTarget) {
    const { width, height, native } = read;
    const half = native.format === "rgba16float";
    checkRaster(width, height, half ? 8 : 4);
    if (this.#scratch?.native.format !== native.format) {
      this.#scratch?.dispose();
      this.#scratch = new WebGLRenderTarget(width, height, {
        type: half ? HalfFloatType : undefined,
        depthBuffer: false,
      });
    } else if (
      this.#scratch.width !== width ||
      this.#scratch.height !== height
    ) {
      this.#scratch.setSize(width, height);
    }
    return this.#scratch;
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ) {
    this.assertLive(maskActive);
    const inPlace = !this.renderToScreen && !this.needsSwap;
    checkBuffers(
      renderer,
      readBuffer,
      inPlace ? null : destination(this, writeBuffer),
    );
    const texture = sample(this.map);
    if (
      !isRenderTargetTexture(texture) &&
      texture.format === "rgba32float" &&
      "nativeDevice" in renderer.native &&
      !renderer.native.nativeDevice?.features?.has("float32-filterable")
    )
      throw new Error(
        "TexturePass needs float32-filterable for float textures on WebGPU.",
      );
    const effect = createTextureOverlayEffect(texture, this.opacity);
    const clear = this.clear && this.opacity < 1;
    const target = inPlace ? readBuffer : destination(this, writeBuffer);
    if (
      isRenderTargetTexture(texture) &&
      texture.renderTarget === target?.native
    )
      throw new Error("TexturePass cannot sample its destination.");
    // Stage the background, never an unconfirmed overlay. A skipped texture
    // draw must leave the live frame intact instead of copying old scratch data.
    const source = clear || inPlace ? this.#surface(readBuffer) : readBuffer;
    if (clear) {
      const fill = (this.#clear ??= new ClearPass(null));
      fill.clearAlpha = renderer.getClearAlpha();
      fill.render(renderer, writeBuffer, source);
    } else if (inPlace) {
      drawEffect(renderer, readBuffer, source, COPY_EFFECT);
    }
    drawEffect(renderer, source, target, effect);
  }

  override dispose() {
    this.#scratch?.dispose();
    this.#clear?.dispose();
    super.dispose();
  }
}
