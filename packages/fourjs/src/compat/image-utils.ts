import type { RgbaPixelBuffer } from "@fourjs/math";
import {
  DEFAULT_RASTER_MAXIMUM_BYTES,
  ImageBitmapTexture,
  type ImageReadSurface,
  type VideoTextureSource,
} from "@fourjs/render";
import {
  drawLinearImage,
  imageDataUrl,
  linearizeImageData,
  type CanvasImageSourceData,
  type PackedImage,
} from "@fourjs/render-canvas";

/** Browser image, canvas, bitmap or ImageData. No DOM constructors are needed at import. */
export interface BrowserImage extends CanvasImageSourceData {
  readonly naturalWidth?: number;
  readonly naturalHeight?: number;
  readonly complete?: boolean;
}

/** The displayed dimensions of a WebCodecs frame, including its crop. */
export interface FrameImage {
  readonly displayWidth: number;
  readonly displayHeight: number;
}

/** Packed byte samples and their pixel dimensions. */
export interface ByteImage {
  width: number;
  height: number;
  data: Uint8Array | null;
}

/** Numeric texels. Uint16Array stores binary16 words for half-float images. */
export interface DataImage {
  width: number;
  height: number;
  data: Uint8Array | Uint16Array | Float32Array | null;
}

/** Child of a drawable canvas. No DOM globals are required at module load. */
export interface DrawableChild {
  readonly parentElement: object | null;
  readonly offsetWidth: number;
  readonly offsetHeight: number;
}

/** CPU bytes or a host image supplied to the compatibility texture API. */
export type TextureImage =
  DataImage | BrowserImage | VideoTextureSource | FrameImage | DrawableChild;

/** Resolve intrinsic dimensions independently of CSS layout and video element sizing. */
export function imageSize(image: TextureImage | null) {
  if (!image) return { width: 0, height: 0 };
  if ("videoWidth" in image)
    return { width: image.videoWidth, height: image.videoHeight };
  if ("displayWidth" in image)
    return { width: image.displayWidth, height: image.displayHeight };
  if ("naturalWidth" in image)
    return {
      width: image.naturalWidth ?? image.width,
      height: image.naturalHeight ?? image.height,
    };
  if ("width" in image) return { width: image.width, height: image.height };
  return { width: image.offsetWidth, height: image.offsetHeight };
}

/** Validate decoded memory before asking a browser to resize or read a canvas. */
export function checkRaster(width: number, height: number, stride = 4) {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height * stride > DEFAULT_RASTER_MAXIMUM_BYTES
  )
    throw new RangeError(
      "Invalid raster dimensions or decoded size over 64 MiB.",
    );
}

/** Allocate a host-owned read surface only when the first pixels are requested. */
export function imageSurface(): ImageReadSurface {
  const host = globalThis as {
    document?: { createElement(kind: "canvas"): ImageReadSurface };
    OffscreenCanvas?: new (width: number, height: number) => ImageReadSurface;
  };
  if (host.OffscreenCanvas) return new host.OffscreenCanvas(1, 1);
  if (host.document) return host.document.createElement("canvas");
  throw new Error("Image readback requires a canvas host.");
}

/** Attach frame callbacks immediately, while deferring browser access until a ready frame. */
export function videoSurface(): ImageReadSurface {
  let surface: ImageReadSurface | undefined;
  return {
    width: 0,
    height: 0,
    getContext(kind) {
      surface ??= imageSurface();
      if (surface.width !== this.width) surface.width = this.width;
      if (surface.height !== this.height) surface.height = this.height;
      return surface.getContext(kind);
    },
  };
}

/** Pixel snapshots from native image and video adapters already have bottom-first rows. */
export interface Pixels extends DataImage {
  bottomFirst?: boolean;
}

/** Convert host input to a restorable snapshot without retaining a browser surface. */
export function imagePixels(image: TextureImage | null): Pixels | null {
  if (!image) return null;
  if ("data" in image && image.data !== undefined) {
    const { data, width, height } = image;
    if (data instanceof Uint8ClampedArray) {
      checkRaster(width, height);
      return {
        data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        width,
        height,
      };
    }
    return { data, width, height };
  }
  const { width, height } = imageSize(image);
  if (
    ("complete" in image && !image.complete) ||
    ("readyState" in image && image.readyState < 2) ||
    !width ||
    !height
  )
    return null;
  checkRaster(width, height);
  const surface = imageSurface();
  let drawable;
  if ("width" in image && image.width === width && image.height === height)
    drawable = image;
  else {
    surface.width = width;
    surface.height = height;
    const ctx = surface.getContext("2d");
    if (!ctx) throw new Error("Image readback requires a 2D canvas context.");
    ctx.drawImage(image, 0, 0);
    drawable = surface;
  }
  const copy = new ImageBitmapTexture(drawable, { surface });
  try {
    return { width, height, data: copy.data, bottomFirst: true };
  } finally {
    copy.dispose();
  }
}

/** Browser encoding and the r187 all-channel sRGB transfer, backed by fourJS Canvas. */
export class ImageUtils {
  static getDataURL(image: BrowserImage | ByteImage, type = "image/png") {
    checkRaster(image.width, image.height);
    if (image.data instanceof Uint8Array || image.data === null) {
      if (!image.data) throw new TypeError("Expected packed RGBA pixels.");
      return imageDataUrl(
        {
          width: image.width,
          height: image.height,
          data: new Uint8ClampedArray(
            image.data.buffer,
            image.data.byteOffset,
            image.data.byteLength,
          ),
        },
        type,
      );
    }
    return imageDataUrl(image as BrowserImage, type);
  }
  static sRGBToLinear<T extends RgbaPixelBuffer>(
    image: PackedImage<T>,
  ): PackedImage<T>;
  static sRGBToLinear(image: BrowserImage): ImageReadSurface;
  static sRGBToLinear(image: BrowserImage | PackedImage<RgbaPixelBuffer>) {
    checkRaster(
      image.width,
      image.height,
      4 * (image.data?.BYTES_PER_ELEMENT ?? 1),
    );
    if (image.data)
      return linearizeImageData(image as PackedImage<RgbaPixelBuffer>);
    return drawLinearImage(image, imageSurface());
  }
}
