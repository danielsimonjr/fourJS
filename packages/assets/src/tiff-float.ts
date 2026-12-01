/** Quantizes a linear TIFF sample to a normalized byte, optionally encoding RGB in sRGB. */
export function tiffFloatByte(sample: number, srgb: boolean) {
  const v = Math.min(1, Math.max(0, sample));
  const encoded = srgb
    ? v <= 0.0031308
      ? 12.92 * v
      : 1.055 * v ** (1 / 2.4) - 0.055
    : v;
  return Math.round(encoded * 255);
}

/** Undo TIFF's floating-point predictor for one scanline, restoring the original float byte planes. */
export function undoTiffFloatPredictor(
  row: Uint8Array,
  channels: number,
  little: boolean,
  restored: Uint8Array,
) {
  // Accumulation continues across byte-plane boundaries. The planes themselves are always MSB first.
  const previous = new Uint8Array(channels);
  const samples = row.length / 4;
  for (let plane = 0; plane < 4; plane++) {
    const byte = little ? 3 - plane : plane;
    for (let sample = 0; sample < samples; sample++) {
      const channel = sample % channels;
      previous[channel] += row[plane * samples + sample];
      restored[sample * 4 + byte] = previous[channel];
    }
  }
}
