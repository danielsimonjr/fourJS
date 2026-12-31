import type { TextureSource } from "@fourjs/render";
import { sampledSource } from "../three-texture.js";
import { HalfFloatType } from "./constants.js";
import { checkRaster } from "./image-utils.js";
import {
  Texture,
  Source,
  UVMapping,
  NearestFilter,
  UnsignedByteType,
  RGBAFormat,
  SRGBColorSpace,
  type TextureMeta,
} from "./texture.js";

/** A blank 2D allocation populated by a framebuffer copy on its renderer. */
export class FramebufferTexture extends Texture {
  readonly isFramebufferTexture = true;
  constructor(width = 1, height = 1) {
    super({ width, height, data: null });
    checkRaster(width, height);
    this.minFilter = this.magFilter = NearestFilter;
    this.generateMipmaps = false;
    this.flipY = false;
    this.needsUpdate = true;
  }
  protected override readSource(): TextureSource {
    const half = this.type === HalfFloatType;
    if (
      this.mapping !== UVMapping ||
      this.format !== RGBAFormat ||
      (!half && this.type !== UnsignedByteType) ||
      this.colorSpace === SRGBColorSpace
    )
      throw new RangeError(
        "FramebufferTexture requires linear RGBA bytes or half floats.",
      );
    checkRaster(this.width, this.height, half ? 8 : 4);
    return sampledSource(
      {
        width: this.width,
        height: this.height,
        format: half ? "rgba16float" : "rgba8unorm",
      },
      this.textureSettings(),
    );
  }
  override get nativeCube() {
    return null;
  }
  override copy(source: Texture) {
    if (!(source instanceof FramebufferTexture))
      throw new TypeError("Expected a FramebufferTexture.");
    if (this === source) return this;
    this.setValues(source);
    this.source = new Source({
      width: source.width,
      height: source.height,
      data: null,
    });
    this.needsUpdate = true;
    return this;
  }
  override clone() {
    return new FramebufferTexture().copy(this);
  }
  override toJSON(_meta?: TextureMeta | string): Record<string, unknown> {
    throw new TypeError("Copy the framebuffer again after loading a project.");
  }
}
