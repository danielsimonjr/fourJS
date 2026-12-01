/** Decodes unrotated JPEG components with browser ICC conversion disabled. */
export async function decodeUltraHdrJpeg(data: ArrayBuffer) {
  const bitmap = await createImageBitmap(
    new Blob([data], { type: "image/jpeg" }),
    { colorSpaceConversion: "none", imageOrientation: "none" },
  );
  try {
    const { width, height } = bitmap;
    const context = new OffscreenCanvas(width, height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return {
      width,
      height,
      data: new Uint8Array(
        context.getImageData(0, 0, width, height).data.buffer,
      ),
    };
  } finally {
    bitmap.close();
  }
}
