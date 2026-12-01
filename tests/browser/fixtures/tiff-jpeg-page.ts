import { createTiffTextureLoader } from "@fourjs/assets";
async function decodeJpeg(data: ArrayBuffer) {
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
}
const loader = createTiffTextureLoader({ flipY: false, decodeJpeg });
async function readJpegTiff(file: number[]) {
  const image = await loader.parse(Uint8Array.from(file).buffer);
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
async function compareTiffJpeg(file: number[], jpeg: number[]) {
  const ref = await decodeJpeg(Uint8Array.from(jpeg).buffer);
  const image = await loader.parse(Uint8Array.from(file).buffer);
  try {
    let different = 0;
    for (let i = 0; i < image.data.length; i++)
      if (image.data[i] !== ref.data[i % ref.data.length]) different++;
    return { width: image.width, height: image.height, different };
  } finally {
    image.dispose();
  }
}
declare global {
  interface Window {
    readJpegTiff: typeof readJpegTiff;
    compareTiffJpeg: typeof compareTiffJpeg;
  }
}
window.readJpegTiff = readJpegTiff;
window.compareTiffJpeg = compareTiffJpeg;
