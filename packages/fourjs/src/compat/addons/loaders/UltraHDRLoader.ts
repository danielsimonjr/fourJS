import { createUltraHdrLoader, type TexelDecodeLike } from "@fourjs/assets";
import { HalfFloatType } from "../../constants.js";
import { RadianceLoader, radianceStorage } from "./numeric-texture.js";

async function defaultBrowserJpegDecoder(buffer: ArrayBuffer): Promise<{
  width: number;
  height: number;
  data: Uint8Array;
}> {
  const g = globalThis as {
    createImageBitmap?: (
      blob: Blob,
      options?: { colorSpaceConversion?: string; imageOrientation?: string },
    ) => Promise<{ width: number; height: number; close(): void }>;
    OffscreenCanvas?: new (
      width: number,
      height: number,
    ) => {
      getContext(id: "2d"): {
        drawImage(image: unknown, x: number, y: number): void;
        getImageData(
          x: number,
          y: number,
          w: number,
          h: number,
        ): {
          data: Uint8ClampedArray;
        };
      } | null;
    };
  };
  if (!g.createImageBitmap || !g.OffscreenCanvas) {
    throw new Error(
      "UltraHDRLoader requires browser createImageBitmap/OffscreenCanvas or a custom JPEG decoder via setJpegDecoder(fn).",
    );
  }
  const bitmap = await g.createImageBitmap(
    new Blob([buffer], { type: "image/jpeg" }),
    { colorSpaceConversion: "none", imageOrientation: "none" },
  );
  try {
    const canvas = new g.OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("UltraHDRLoader could not acquire 2D canvas.");
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    return {
      width: bitmap.width,
      height: bitmap.height,
      data: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
    };
  } finally {
    bitmap.close();
  }
}

/** Decode Ultra HDR gain-map JPEGs backed by native createUltraHdrLoader. */
export class UltraHDRLoader extends RadianceLoader {
  #decodeJpeg?: TexelDecodeLike;
  displayBoost?: number;

  /** Supply a custom raw JPEG decoder (used automatically in headless/Node environments). */
  setJpegDecoder(decoder: TexelDecodeLike): this {
    this.#decodeJpeg = decoder;
    return this;
  }

  protected override parserForRequest() {
    const { type, displayBoost } = this;
    const decoder = this.#decodeJpeg ?? defaultBrowserJpegDecoder;
    return (buffer: ArrayBuffer) =>
      this.#decode(buffer, type, decoder, displayBoost);
  }

  override parse(buffer: ArrayBuffer) {
    return this.#decode(
      buffer,
      this.type,
      this.#decodeJpeg ?? defaultBrowserJpegDecoder,
      this.displayBoost,
    );
  }

  async #decode(
    buffer: ArrayBuffer,
    type: number,
    decodeJpeg: TexelDecodeLike,
    displayBoost: number | undefined,
  ) {
    const sampleType = radianceStorage(type);
    const loader = createUltraHdrLoader({
      decodeJpeg,
      sampleType,
      displayBoost,
    });
    const image = await loader.load(new Response(buffer), "image.jpg");
    const data =
      type === HalfFloatType
        ? new Uint16Array(
            image.data.buffer,
            image.data.byteOffset,
            image.data.byteLength / 2,
          )
        : (image.data as Float32Array);
    return {
      width: image.width,
      height: image.height,
      data,
      ...this.settings(type),
    };
  }
}
