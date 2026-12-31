import {
  HTMLTexture as NativeHtml,
  type HTMLTextureOptions,
} from "@fourjs/render";
import type { DrawableChild } from "./image-utils.js";
import { sampledSource } from "../three-texture.js";
import { filters, wraps } from "../three-texture-sampling.js";
import {
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  RepeatWrapping,
  NoColorSpace,
  RGBAFormat,
  Source,
  Texture,
  UnsignedByteType,
  UVMapping,
  type TextureMeta,
} from "./texture.js";

export type { DrawableChild };

/** Capture a live element inside a drawable canvas. Each clone owns its paint listener. */
export class HTMLTexture extends Texture {
  readonly isHTMLTexture = true;
  #capture?: NativeHtml;
  #options: HTMLTextureOptions;
  constructor(
    element: DrawableChild | null = null,
    options: HTMLTextureOptions = {},
  ) {
    super(element);
    this.#options = options;
    this.colorSpace =
      options.colorSpace === "linear"
        ? "srgb-linear"
        : (options.colorSpace ?? "srgb");
    this.generateMipmaps = options.mipmaps ?? true;
    if (options.wrap)
      this.wrapS = this.wrapT = RepeatWrapping + wraps.indexOf(options.wrap);
    this.magFilter =
      options.filter === "nearest" ? NearestFilter : LinearFilter;
    this.minFilter = options.minFilter
      ? NearestFilter + filters.indexOf(options.minFilter)
      : this.generateMipmaps
        ? LinearMipmapLinearFilter
        : this.magFilter;
    this.anisotropy = options.anisotropy ?? 1;
    if (element) this.needsUpdate = true;
  }
  override get image() {
    return super.image as DrawableChild | null;
  }
  override set image(value: DrawableChild | null) {
    if (this.#capture && this.#capture.element !== value) this.#release();
    super.image = value;
  }
  override get width() {
    return this.#capture?.width ?? super.width;
  }
  override get height() {
    return this.#capture?.height ?? super.height;
  }
  override get nativeCube() {
    return null;
  }
  override get version() {
    return super.version + (this.#capture?.version ?? 0);
  }
  override set version(value: number) {
    super.version = value - (this.#capture?.version ?? 0);
  }
  #sampler() {
    if (
      this.mapping !== UVMapping ||
      this.type !== UnsignedByteType ||
      this.format !== RGBAFormat
    )
      throw new RangeError("HTMLTexture requires RGBA bytes and UV mapping.");
    const source = sampledSource(
      { width: 1, height: 1 },
      this.textureSettings(),
    );
    return {
      filter: source.filter,
      minFilter: source.minFilter,
      mipmaps: source.mipmaps,
      colorSpace:
        this.colorSpace === NoColorSpace
          ? ("linear" as const)
          : source.colorSpace,
      anisotropy: source.anisotropy,
      wrapS: source.wrapS,
      wrapT: source.wrapT,
    };
  }
  override validate() {
    this.#sampler();
    if (!this.image)
      throw new TypeError("A drawable canvas child is required.");
  }
  override get native(): NativeHtml {
    if (this.disposed) throw new Error("Cannot bind a disposed HTMLTexture.");
    const element = this.image;
    if (!element) throw new TypeError("A drawable canvas child is required.");
    if (this.#capture?.element !== element) {
      const next = new NativeHtml(element, {
        ...this.#options,
        ...this.#sampler(),
      });
      this.#release();
      this.#capture = next;
    }
    return this.#capture;
  }
  override set needsUpdate(value: boolean) {
    if (!value || this.disposed || !this.image) return;
    const existing = this.#capture;
    const texture = this.native;
    if (existing === texture) {
      texture.source = { ...texture.source, ...this.#sampler() };
      texture.requestPaint();
    }
    this.source.needsUpdate = true;
    super.version++;
  }
  override copy(source: Texture) {
    if (!(source instanceof HTMLTexture))
      throw new TypeError("Expected an HTMLTexture.");
    this.#options = source.#options;
    return super.copy(source);
  }
  override clone() {
    return new HTMLTexture().copy(this);
  }
  override toJSON(_meta?: TextureMeta | string): Record<string, unknown> {
    throw new TypeError(
      "Recreate the HTML element on load. Object JSON cannot store live elements.",
    );
  }
  #release() {
    super.version = this.version;
    this.#capture?.dispose();
    this.#capture = undefined;
  }
  override dispose() {
    if (this.disposed) return;
    this.#release();
    this.#options = {};
    this.source = new Source(null);
    super.dispose();
  }
}
