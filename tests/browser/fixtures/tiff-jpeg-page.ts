import { createTiffTextureLoader } from "@fourjs/assets";
async function readJpegTiff(file: number[]) {
  const image = await createTiffTextureLoader({
    flipY: false,
    decodeJpeg: async (data) => {
      const bitmap = await createImageBitmap(
        new Blob([data], { type: "image/jpeg" }),
      );
      try {
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext(
          "2d",
        )!;
        ctx.drawImage(bitmap, 0, 0);
        return {
          width: bitmap.width,
          height: bitmap.height,
          data: new Uint8Array(
            ctx.getImageData(0, 0, bitmap.width, bitmap.height).data.buffer,
          ),
        };
      } finally {
        bitmap.close();
      }
    },
  }).load(new Response(Uint8Array.from(file)), "sample.tif");
  return [
    [0, 0],
    [7, 8],
    [42, 30],
  ].map(([x, y]) =>
    Array.from(
      image.data.subarray(
        (y * image.width + x) * 4,
        (y * image.width + x) * 4 + 3,
      ),
    ),
  );
}
declare global {
  interface Window {
    readJpegTiff: typeof readJpegTiff;
  }
}
window.readJpegTiff = readJpegTiff;
