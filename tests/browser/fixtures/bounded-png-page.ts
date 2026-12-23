import { drawLinearImage, imageDataUrl } from "@fourjs/render-canvas";
import { createBoundedPngDecoder, createTextureDecoder } from "@fourjs/assets";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/bounded-png-page.json" with { type: "json" };

const recorded = recordedPage(recording);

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
    // r187's ImageUtils.getDataURL returned these same strings for all eight
    // cases: an image keeps its data URI, and every other source is encoded as
    // the canvas is. Encoded bytes depend on the browser, so ask this browser.
    return [canvas, pixels, bitmap, img].flatMap((source) =>
      ["image/png", "image/jpeg"].map(
        (mime) =>
          imageDataUrl(source, mime) ===
          (source === img ? img.src : canvas.toDataURL(mime)),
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
  const r187 = recorded.inOrder("linear images");
  const pixels = (canvas: HTMLCanvasElement) =>
    Array.from(
      canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height)
        .data,
    );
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
      const destination = document.createElement("canvas");
      drawLinearImage(item, destination);
      // Compare pixels, because PNG bytes can change with the browser version.
      return (
        JSON.stringify([destination.width, pixels(destination)]) ===
        JSON.stringify(r187("pixels"))
      );
    });
  } finally {
    bitmap.close();
  }
};
