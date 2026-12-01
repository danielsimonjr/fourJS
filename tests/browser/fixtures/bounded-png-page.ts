import { drawLinearImage, imageDataUrl } from "@fourjs/render-canvas";
import { ImageUtils } from "three";
import { createBoundedPngDecoder, createTextureDecoder } from "@fourjs/assets";

declare global {
  interface Window {
    fourBoundedPng?: (
      wasm: number[],
      encoded: number[],
      working: number,
    ) => Promise<number[] | string>;
  }
}

window.fourBoundedPng = async (wasm, encoded, working) => {
  try {
    const decode = await createBoundedPngDecoder({
      wasmBinary: Uint8Array.from(wasm),
      maximumWorkingBytes: working,
    });
    const load = createTextureDecoder({ decode, maximumWorkingBytes: working });
    const texture = await load(Uint8Array.from(encoded).buffer, "test.png");
    const pixels = Array.from(texture.data);
    texture.dispose();
    return pixels;
  } catch (error) {
    return (error as { code: string }).code;
  }
};
document.body.dataset.boundedPngReady = "1";

declare global {
  interface Window {
    compareImageDataUrl(): Promise<boolean[]>;
  }
}
window.compareImageDataUrl = async () => {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  const ctx = canvas.getContext("2d")!;
  const pixels = new ImageData(
    new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 20, 40, 70, 0,
    ]),
    2,
    2,
  );
  ctx.putImageData(pixels, 0, 0);
  const bitmap = await createImageBitmap(canvas);
  const img = new Image();
  img.src = canvas.toDataURL();
  await img.decode();
  try {
    const oracle = ImageUtils as {
      getDataURL(input: unknown, mime?: string): string;
    };
    return [canvas, pixels, bitmap, img].flatMap((source) =>
      ["image/png", "image/jpeg"].map(
        (mime) =>
          imageDataUrl(source, mime) === oracle.getDataURL(source, mime),
      ),
    );
  } finally {
    bitmap.close();
  }
};

declare global {
  interface Window {
    compareLinearImages(): Promise<boolean[]>;
  }
}
window.compareLinearImages = async () => {
  const source = document.createElement("canvas");
  source.width = source.height = 2;
  const input = new ImageData(
    new Uint8ClampedArray([
      128, 39, 67, 255, 190, 70, 200, 130, 0, 255, 10, 35, 1, 2, 3, 0,
    ]),
    2,
    2,
  );
  source.getContext("2d")!.putImageData(input, 0, 0);
  const bitmap = await createImageBitmap(source);
  const img = new Image();
  img.src = source.toDataURL();
  await img.decode();
  try {
    return [source, bitmap, img].map((item) => {
      const destination = drawLinearImage(
        item,
        document.createElement("canvas"),
      );
      const expected = ImageUtils.sRGBToLinear(item);
      return destination.toDataURL() === expected.toDataURL();
    });
  } finally {
    bitmap.close();
  }
};
