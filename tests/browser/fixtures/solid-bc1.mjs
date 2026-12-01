// Opaque red and blue BC1 blocks. Each selector is zero and picks its block's first RGB565 endpoint.
export const solidBc1Blocks = new Uint8Array([
  0, 248, 0, 0, 0, 0, 0, 0, 31, 0, 0, 0, 0, 0, 0, 0,
]);

export function decodeSolidBc1(bytes, width, height) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset =
        8 * (Math.floor(y / 4) * Math.ceil(width / 4) + Math.floor(x / 4));
      const rgb = bytes[offset] | (bytes[offset + 1] << 8);
      data.set(
        [
          Math.round(((rgb >> 11) * 255) / 31),
          Math.round((((rgb >> 5) & 63) * 255) / 63),
          Math.round(((rgb & 31) * 255) / 31),
          255,
        ],
        4 * (y * width + x),
      );
    }
  }
  return { width, height, data };
}
