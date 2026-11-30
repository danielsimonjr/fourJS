/** Minimum browser interfaces for the optional linear float16 Canvas2D decode path. */
interface NativeJxlHost {
  document?: {
    createElement(tag: "canvas"): {
      width: number;
      height: number;
      getContext(
        type: "2d",
        options: object,
      ): {
        getContextAttributes?(): { colorType?: string; colorSpace?: string };
        globalHDRHeadroom: number;
        drawImage(image: unknown, x: number, y: number): void;
        getImageData(
          x: number,
          y: number,
          w: number,
          h: number,
          options: object,
        ): {
          pixelFormat?: string;
          colorSpace?: string;
          data: {
            buffer: ArrayBuffer;
            byteOffset: number;
            length: number;
            BYTES_PER_ELEMENT: number;
          };
        };
      } | null;
    };
  };
  Image?: new () => {
    src: string;
    decode(): Promise<void>;
    naturalWidth: number;
    naturalHeight: number;
  };
}

/** Returns top-row-first linear sRGB binary16 pixels if the browser supports the complete HDR path. */
export async function nativeJxl(
  bytes: ArrayBuffer,
  expected: { width: number; height: number },
) {
  const { document, Image } = globalThis as NativeJxlHost;
  if (!document || !Image) return;
  const canvas = document.createElement("canvas");
  // Feature detection must precede image decode because an SDR canvas clips HDR highlights.
  let context;
  try {
    context = canvas.getContext("2d", {
      colorSpace: "srgb-linear",
      colorType: "float16",
    });
  } catch {
    return;
  }
  const attrs = context?.getContextAttributes?.();
  if (
    !context ||
    attrs?.colorType !== "float16" ||
    attrs.colorSpace !== "srgb-linear" ||
    !("globalHDRHeadroom" in context)
  )
    return;
  const url = URL.createObjectURL(new Blob([bytes], { type: "image/jxl" }));
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      return;
    }
    const width = image.naturalWidth,
      height = image.naturalHeight;
    if (!(
      (width === expected.width && height === expected.height) ||
      (height === expected.width && width === expected.height)
    ))
      throw new Error("JPEG XL browser dimensions disagree with the header.");
    canvas.width = width;
    canvas.height = height;
    let pixels;
    try {
      context.globalHDRHeadroom = Infinity;
      context.drawImage(image, 0, 0);
      pixels = context.getImageData(0, 0, width, height, {
        colorSpace: "srgb-linear",
        pixelFormat: "rgba-float16",
      });
    } catch {
      return;
    }
    if (
      pixels.pixelFormat !== "rgba-float16" ||
      pixels.colorSpace !== "srgb-linear" ||
      pixels.data.BYTES_PER_ELEMENT !== 2 ||
      pixels.data.length !== width * height * 4
    )
      return;
    return {
      width,
      height,
      pixels: new Uint16Array(
        pixels.data.buffer,
        pixels.data.byteOffset,
        pixels.data.length,
      ),
    };
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}
