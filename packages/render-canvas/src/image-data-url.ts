/** Canvas, image, bitmap or top-down RGBA8 pixels accepted by the browser encoder. */
export interface CanvasImageSourceData {
  readonly width: number;
  readonly height: number;
  readonly src?: string;
  readonly data?: Uint8ClampedArray;
  toDataURL?(type?: string): string;
}

interface EncodingSurface {
  width: number;
  height: number;
  toDataURL(type: string): string;
  getContext(kind: "2d"): {
    drawImage(
      source: CanvasImageSourceData,
      x: number,
      y: number,
      width: number,
      height: number,
    ): void;
    createImageData(width: number, height: number): { data: Uint8ClampedArray };
    putImageData(
      image: { data: Uint8ClampedArray },
      x: number,
      y: number,
    ): void;
  } | null;
}

/** Returns an existing data URI or encodes a browser image in the requested MIME type. Without a canvas host, external image URLs pass through. */
export function imageDataUrl(
  source: CanvasImageSourceData,
  type = "image/png",
): string {
  if (source.src && /^data:/i.test(source.src)) return source.src;
  if (source.toDataURL) return source.toDataURL(type);
  const host = globalThis as {
    document?: { createElement(tag: "canvas"): EncodingSurface };
  };
  if (!host.document) {
    if (source.src !== undefined) return source.src;
    throw new Error("Image encoding requires a canvas host.");
  }
  const surface = host.document.createElement("canvas");
  surface.width = source.width;
  surface.height = source.height;
  const context = surface.getContext("2d");
  if (!context) throw new Error("Image encoding requires a 2D canvas context.");
  if (source.data) {
    if (source.data.length !== source.width * source.height * 4)
      throw new RangeError("Expected tightly packed RGBA image data.");
    const pixels = context.createImageData(source.width, source.height);
    pixels.data.set(source.data);
    context.putImageData(pixels, 0, 0);
  } else {
    context.drawImage(source, 0, 0, source.width, source.height);
  }
  return surface.toDataURL(type);
}
