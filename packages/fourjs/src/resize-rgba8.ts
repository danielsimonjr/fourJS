/** Samples center texels without changing row orientation or source color space. */
export function resizeRgba8(
  pixels: Uint8Array,
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(4 * width * height);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(((y + 0.5) * sourceHeight) / height);
    for (let x = 0; x < width; x++) {
      const col = Math.floor(((x + 0.5) * sourceWidth) / width);
      const i = 4 * (row * sourceWidth + col);
      result.set(pixels.subarray(i, i + 4), 4 * (y * width + x));
    }
  }
  return result;
}
