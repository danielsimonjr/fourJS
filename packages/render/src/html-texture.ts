import {
  readDrawable,
  type HtmlReadbackContext,
} from "./html-texture-readback.js";
import { Texture, type TextureSource } from "./texture.js";
import { DEFAULT_RASTER_MAXIMUM_BYTES } from "./raster-limits.js";
type ElementSource = { readonly parentElement: object | null };
interface PaintHost {
  addEventListener(
    type: "paint",
    listener: (event: { changedElements?: readonly object[] }) => void,
  ): void;
  removeEventListener(
    type: "paint",
    listener: (event: { changedElements?: readonly object[] }) => void,
  ): void;
  requestPaint(): void;
  captureElementImage(element: object): { close(): void };
  getElementImageDefaultSize(element: object): {
    width: number;
    height: number;
  };
}
/** Sampling and image allocation limits for a drawable HTML element. */
export interface HTMLTextureOptions extends Pick<
  TextureSource,
  "colorSpace" | "filter" | "wrap" | "mipmaps" | "minFilter" | "anisotropy"
> {
  readonly maximumBytes?: number;
  /** Optional 2D context for software GPU adapters or hosts without a native upload API. Its unclipped bitmap must fit the child. */
  readonly readbackContext?: HtmlReadbackContext;
}
/** Samples a drawable child of a content="drawable" canvas. The element, canvas and existing paint handlers remain caller-owned. */
export class HTMLTexture extends Texture {
  readonly #maximumBytes: number;
  #readbackContext: HtmlReadbackContext | undefined;
  #element: ElementSource | null;
  #host: PaintHost | null = null;
  #requested = false;
  #error: Error | null = null;
  #drawable:
    | {
        image: { close(): void };
        canvas: object;
        failed: (error: unknown) => void;
        readPixels?: () => Uint8Array;
      }
    | undefined;
  /** Live DOM source for interaction and projection, released on disposal. */
  get element(): ElementSource | null {
    return this.#element;
  }
  /** The current native snapshot used by GPU texture caches. */
  get drawable() {
    return this.#drawable;
  }
  /** The most recent capture or backend upload error; a successful repaint clears it. */
  get captureError(): Error | null {
    return this.#error;
  }
  constructor(element: ElementSource, options: HTMLTextureOptions = {}) {
    const {
      maximumBytes = DEFAULT_RASTER_MAXIMUM_BYTES,
      readbackContext,
      ...sampler
    } = options;
    if (!Number.isFinite(maximumBytes) || maximumBytes < 4)
      throw new RangeError("Invalid HTMLTexture byte limit.");
    super({
      width: 1,
      height: 1,
      role: "color",
      colorSpace: "srgb",
      ...sampler,
    });
    this.#maximumBytes = maximumBytes;
    this.#readbackContext = readbackContext;
    this.#element = element;
    try {
      this.requestPaint();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  /** Requests another capture and rebinds the paint listener if the caller moved the element. */
  requestPaint(): void {
    const element = this.#element;
    if (!element)
      throw new Error("Cannot request paint on a disposed HTMLTexture.");
    const host: Partial<PaintHost> | null = element.parentElement;
    if (
      !host ||
      typeof host.requestPaint !== "function" ||
      typeof host.captureElementImage !== "function" ||
      typeof host.getElementImageDefaultSize !== "function"
    )
      throw new Error("HTMLTexture requires a paint-capable parent canvas.");
    if (this.#host !== host) {
      this.#host?.removeEventListener("paint", this.#paint);
      this.#host = host as PaintHost;
      this.#host.addEventListener("paint", this.#paint);
    }
    this.#requested = true;
    this.#host.requestPaint();
  }
  readonly #failed = (error: unknown) => {
    this.#error =
      error instanceof Error
        ? error
        : new Error(
            typeof error === "string"
              ? error
              : "HTMLTexture paint or upload failed.",
          );
  };
  readonly #paint = (event: { changedElements?: readonly object[] }) => {
    const element = this.#element,
      host = this.#host;
    if (
      !element ||
      !host ||
      element.parentElement !== host ||
      (!this.#requested &&
        event.changedElements &&
        !event.changedElements.includes(element))
    )
      return;
    this.#requested = false;
    try {
      const size = host.getElementImageDefaultSize(element);
      const width = Math.ceil(size.width),
        height = Math.ceil(size.height);
      if (width === 0 || height === 0) return;
      const bytes = width * height * 4;
      if (
        width < 0 ||
        height < 0 ||
        !Number.isSafeInteger(bytes) ||
        bytes > this.#maximumBytes
      )
        throw new RangeError("HTMLTexture exceeds its pixel budget.");
      const image = host.captureElementImage(element);
      if (width !== this.width || height !== this.height)
        this.source = { ...this.source, width, height };
      else this.markDirty();
      this.#drawable?.image.close();
      const ctx = this.#readbackContext;
      this.#drawable = {
        image,
        canvas: host,
        failed: this.#failed,
        ...(ctx && {
          readPixels: () => readDrawable(ctx, host, image, width, height),
        }),
      };
      this.#error = null;
    } catch (error) {
      this.#failed(error);
    }
  };
  /** Removes this texture's listener and closes only the snapshot it acquired. */
  override dispose(): void {
    this.#host?.removeEventListener("paint", this.#paint);
    this.#host = null;
    this.#drawable?.image.close();
    this.#drawable = undefined;
    this.#element = null;
    this.#readbackContext = undefined;
    super.dispose();
  }
}
