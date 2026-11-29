/** Intensity offsets indexed by each subblock's codeword and pixel selector. */
const modifiers = [
  [2, 8, -2, -8],
  [5, 17, -5, -17],
  [9, 29, -9, -29],
  [13, 42, -13, -42],
  [18, 60, -18, -60],
  [24, 80, -24, -80],
  [33, 106, -33, -106],
  [47, 183, -47, -183],
];

/** Writes an ETC1 RGB block, clipping the partial block at a mip's image boundaries. */
export function writeEtc1Block(
  view: DataView,
  start: number,
  data: Uint8Array,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const flags = view.getUint8(start + 3),
    selectors = view.getUint32(start + 4, false);
  const colors = [
      [0, 0, 0],
      [0, 0, 0],
    ],
    tables = [modifiers[flags >>> 5], modifiers[(flags >>> 2) & 7]];
  for (let channel = 0; channel < 3; channel++) {
    const endpoints = view.getUint8(start + channel);
    if (flags & 2) {
      const base = endpoints >>> 3,
        delta = (endpoints & 7) - (endpoints & 4 ? 8 : 0),
        other = base + delta;
      if (other < 0 || other > 31)
        throw new RangeError("Invalid ETC1 differential color endpoint.");
      colors[0][channel] = (base << 3) | (base >>> 2);
      colors[1][channel] = (other << 3) | (other >>> 2);
    } else {
      colors[0][channel] = (endpoints >>> 4) * 17;
      colors[1][channel] = (endpoints & 15) * 17;
    }
  }
  for (let row = 0; row < 4 && row + y < height; row++)
    for (let col = 0; col < 4 && col + x < width; col++) {
      const pos = 4 * col + row,
        index = ((selectors >>> (15 + pos)) & 2) | ((selectors >>> pos) & 1);
      const sub = (flags & 1 ? row : col) >>> 1;
      const delta = tables[sub][index],
        dst = ((y + row) * width + x + col) * 4;
      for (let c = 0; c < 3; c++)
        data[dst + c] = Math.max(0, Math.min(255, colors[sub][c] + delta));
      data[dst + 3] = 255;
    }
}
