/** Expands ThunderScan run, absolute and 2- or 3-bit delta codes into four-bit grayscale scanlines. */
export function decodeTiffThunder(
  input: Uint8Array,
  width: number,
  height: number,
) {
  const stride = Math.ceil(width / 2),
    output = new Uint8Array(height * stride);
  let cursor = 0;
  for (let row = 0; row < height; row++) {
    let column = 0,
      previous = 0;
    function emit(value: number) {
      if (column >= width)
        throw new RangeError("ThunderScan code overflows TIFF scanline.");
      previous = value & 15;
      output[row * stride + (column >>> 1)] |=
        previous << (column % 2 === 0 ? 4 : 0);
      column++;
    }
    while (column < width) {
      if (cursor >= input.length)
        throw new RangeError("Incomplete TIFF ThunderScan strip.");
      const code = input[cursor++],
        kind = code >>> 6;
      if (kind === 3) emit(code & 15);
      else if (kind === 0) {
        for (let i = 0; i < (code & 63); i++) emit(previous);
      } else {
        const bits = kind === 1 ? 2 : 3,
          sign = 1 << (bits - 1),
          mask = (1 << bits) - 1;
        for (let shift = 6 - bits; shift >= 0; shift -= bits) {
          const delta = (code >>> shift) & mask;
          if (delta !== sign)
            emit(previous + (delta < sign ? delta : delta - mask - 1));
        }
      }
    }
  }
  return output;
}
