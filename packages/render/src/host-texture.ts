import { FourError } from "@fourjs/core";
import { Rectangle2 } from "@fourjs/math";
import { DEFAULT_RASTER_MAXIMUM_BYTES } from "./raster-limits.js";
import {
  Texture,
  validateTextureSource,
  type TextureSource,
} from "./texture.js";

/** Minimal Canvas/OffscreenCanvas read surface; no DOM dependency in the engine. */
export interface ImageReadSurface {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    drawImage(image: object, x: number, y: number): void;
    clearRect(x: number, y: number, width: number, height: number): void;
    getImageData(
      x: number,
      y: number,
      width: number,
      height: number,
    ): { readonly data: Uint8ClampedArray | Uint8Array };
  } | null;
}

/** A supplied surface keeps DOM discovery, threading, and ownership in the host. */
export interface HostTextureOptions extends Pick<
  TextureSource,
  | "colorSpace"
  | "role"
  | "filter"
  | "wrap"
  | "mipmaps"
  | "minFilter"
  | "anisotropy"
> {
  readonly surface: ImageReadSurface;
  readonly maximumBytes?: number;
}

function checkedSource(
  width: number,
  height: number,
  options: HostTextureOptions,
): TextureSource {
  const {
    surface: _surface,
    maximumBytes = DEFAULT_RASTER_MAXIMUM_BYTES,
    ...sampler
  } = options;
  if (
    !(maximumBytes > 0) ||
    !Number.isSafeInteger(width * height * 4) ||
    width * height * 4 > maximumBytes
  ) {
    throw new RangeError(
      "Host texture exceeds maximumBytes or has an invalid byte count.",
    );
  }
  const source = { width, height, role: "color" as const, ...sampler };
  validateTextureSource(source);
  return source;
}

/** Canvas readback has straight alpha and top-first rows; texture rows are bottom-first. */
function readImage(
  image: object,
  source: TextureSource,
  surface: ImageReadSurface,
  out?: Uint8Array,
): Uint8Array {
  const { width, height } = source;
  if (surface.width !== width) surface.width = width;
  if (surface.height !== height) surface.height = height;
  const context = surface.getContext("2d");
  if (context === null)
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      "Host texture needs a readable 2D surface.",
    );
  // A caller can snapshot its painted 2D canvas using that same canvas for readback.
  if (image !== surface) {
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0);
  }
  const bytes = context.getImageData(0, 0, width, height).data;
  if (bytes.length !== width * height * 4)
    throw new RangeError(
      "Host image reader returned an invalid RGBA8 byte count.",
    );
  const data = out ?? new Uint8Array(bytes.length);
  const stride = width * 4;
  for (let row = 0; row < height; row++)
    data.set(
      bytes.subarray(row * stride, (row + 1) * stride),
      (height - 1 - row) * stride,
    );
  return data;
}

/**
 * Copies an ImageBitmap (or other width/height image) into restorable RGBA8 storage.
 * The caller owns the image and surface; closing the bitmap after construction is safe.
 * Browser use: `new ImageBitmapTexture(bitmap, { surface: new OffscreenCanvas(1, 1) })`.
 * Canvas security exceptions propagate; this does not bypass cross-origin restrictions.
 */
export class ImageBitmapTexture extends Texture {
  constructor(
    image: { readonly width: number; readonly height: number },
    options: HostTextureOptions,
  ) {
    const source = checkedSource(image.width, image.height, options);
    const data = readImage(image, source, options.surface);
    super({ ...source, data });
  }
}

function copyFrame(
  texture: Texture,
  image: object,
  width: number,
  height: number,
  options: HostTextureOptions,
): void {
  const source = checkedSource(width, height, options);
  const existing =
    width === texture.width && height === texture.height ? texture.data : null;
  const data = readImage(image, source, options.surface, existing ?? undefined);
  if (existing) texture.markDirty(new Rectangle2(0, 0, width, height));
  else texture.source = { ...source, data };
}

/** A restorable texture supplied one WebCodecs VideoFrame at a time. */
export class VideoFrameTexture extends Texture {
  readonly #options: HostTextureOptions;

  /** Creates empty storage until a decoded frame is supplied. */
  constructor(options: HostTextureOptions) {
    super(checkedSource(1, 1, options));
    this.#options = { ...options };
  }

  /** Creates another frame sink initialized to the last captured frame. A later setFrame updates only its receiver. */
  clone(): VideoFrameTexture {
    if (this.disposed)
      throw new Error("Cannot clone a disposed VideoFrameTexture.");
    const clone = new VideoFrameTexture(this.#options);
    if (this.data) clone.source = { ...this.source, data: this.data.slice() };
    return clone;
  }

  /** Copies the displayed frame, including its crop and display size. The caller may close it immediately. */
  setFrame(frame: {
    readonly displayWidth: number;
    readonly displayHeight: number;
  }): void {
    if (this.disposed)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Cannot update a disposed VideoFrameTexture.",
      );
    copyFrame(
      this,
      frame,
      frame.displayWidth,
      frame.displayHeight,
      this.#options,
    );
  }
}

/** HTMLVideoElement's frame-notification seam, also implementable in headless hosts. */
export interface VideoTextureSource {
  readonly videoWidth: number;
  readonly videoHeight: number;
  readonly readyState: number;
  readonly currentTime: number;
  requestVideoFrameCallback?(callback: () => void): number;
  cancelVideoFrameCallback?(handle: number): void;
}

/**
 * A restorable video texture. Frame callbacks only invalidate; the application calls
 * update() before rendering. Without callbacks, currentTime is the fallback signal.
 * The video and read surface remain caller-owned. New video dimensions are validated
 * against maximumBytes before any canvas or texture allocation changes.
 */
export class VideoTexture extends Texture {
  readonly #video: VideoTextureSource;
  readonly #options: HostTextureOptions;
  #dirty = true;
  #time = Number.NaN;
  #callback: number | null = null;

  constructor(video: VideoTextureSource, options: HostTextureOptions) {
    const ready = video.readyState >= 2;
    super(
      checkedSource(
        ready ? video.videoWidth : 1,
        ready ? video.videoHeight : 1,
        options,
      ),
    );
    this.#video = video;
    this.#options = { ...options };
    this.#requestFrame();
  }

  /** Subscribes independently to the same video. The captured RGBA storage and cancellation handle belong to the new texture. */
  clone(): VideoTexture {
    if (this.disposed) throw new Error("Cannot clone a disposed VideoTexture.");
    const clone = new VideoTexture(this.#video, this.#options);
    if (this.data) clone.source = { ...this.source, data: this.data.slice() };
    return clone;
  }

  /** Explicit signal for hosts without a frame callback or for a paused-frame edit. */
  invalidate(): void {
    this.#dirty = true;
  }

  update(): boolean {
    if (this.disposed)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Cannot update a disposed VideoTexture.",
      );
    const video = this.#video;
    if (video.readyState < 2) return false;
    const resized =
      video.videoWidth !== this.width || video.videoHeight !== this.height;
    if (
      !this.#dirty &&
      !resized &&
      (video.requestVideoFrameCallback !== undefined ||
        video.currentTime === this.#time)
    )
      return false;
    copyFrame(this, video, video.videoWidth, video.videoHeight, this.#options);
    this.#time = video.currentTime;
    this.#dirty = false;
    return true;
  }

  override dispose(): void {
    if (this.#callback !== null)
      this.#video.cancelVideoFrameCallback?.(this.#callback);
    this.#callback = null;
    super.dispose();
  }

  #requestFrame(): void {
    if (this.disposed || this.#video.requestVideoFrameCallback === undefined)
      return;
    this.#callback = this.#video.requestVideoFrameCallback(() => {
      this.#callback = null;
      if (this.disposed) return;
      this.#dirty = true;
      this.#requestFrame();
    });
  }
}
