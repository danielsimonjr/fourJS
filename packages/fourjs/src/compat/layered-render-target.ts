import { RenderTarget, WebGLRenderTarget } from "./render-target.js";
import {
  ArrayColor,
  VolumeColor,
  LayerColor,
  type LayerOptions,
} from "./layer-color.js";

/** A 3D texture destination. Higher mip levels halve the addressable depth. */
export class RenderTarget3D extends RenderTarget<VolumeColor> {
  readonly isRenderTarget3D = true;
  override readonly layers: LayerColor<VolumeColor>;
  constructor(width = 1, height = 1, depth = 1, options: LayerOptions = {}) {
    const layers = new LayerColor(
      new VolumeColor(null, width, height, depth),
      options,
    );
    super(width, height, options);
    this.layers = layers;
  }
  override get texture() {
    return this.layers.texture;
  }
}
/** A WebGL target backed by a native 3D texture. */
export class WebGL3DRenderTarget extends WebGLRenderTarget<VolumeColor> {
  readonly isWebGL3DRenderTarget = true;
  override readonly layers: LayerColor<VolumeColor>;
  constructor(width = 1, height = 1, depth = 1, options: LayerOptions = {}) {
    const layers = new LayerColor(
      new VolumeColor(null, width, height, depth),
      options,
    );
    super(width, height, options);
    this.layers = layers;
  }
  override get texture() {
    return this.layers.texture;
  }
}
/** A WebGL target with independent 2D images at every mip level. */
export class WebGLArrayRenderTarget extends WebGLRenderTarget<ArrayColor> {
  readonly isWebGLArrayRenderTarget = true;
  override readonly layers: LayerColor<ArrayColor>;
  constructor(width = 1, height = 1, depth = 1, options: LayerOptions = {}) {
    const layers = new LayerColor(
      new ArrayColor(null, width, height, depth),
      options,
    );
    super(width, height, options);
    this.layers = layers;
  }
  override get texture() {
    return this.layers.texture;
  }
}
