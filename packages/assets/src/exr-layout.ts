/** Stored row layout of one channel in a decompressed OpenEXR block. */
export interface ExrPlane {
  width: number;
  rows: number;
  size: number;
  first: number;
  stride: number;
  offsets?: Uint32Array;
}

/** Byte position of a sampled channel row in scanline-interleaved storage. */
export function planeRow(plane: ExrPlane, row: number): number {
  return plane.offsets ? plane.offsets[row] : plane.first + row * plane.stride;
}

/** Computes compact channel rows from the EXR sampling grid. Tiled images always use unit sampling. */
export function exrPlanes(
  width: number,
  rows: number,
  y: number,
  channels: readonly { size: number; xSampling: number; ySampling: number }[],
): ExrPlane[] {
  const subsampled = channels.some((c) => c.ySampling !== 1);
  const stride = channels.reduce(
    (sum, c) => sum + (width / c.xSampling) * c.size,
    0,
  );
  let first = 0;
  const planes = channels.map((c) => {
    const w = width / c.xSampling,
      skip = (c.ySampling - (y % c.ySampling)) % c.ySampling,
      h = Math.max(0, Math.ceil((rows - skip) / c.ySampling));
    const plane = {
      width: w,
      rows: h,
      size: c.size,
      first,
      stride,
      offsets: subsampled ? new Uint32Array(h) : undefined,
    };
    first += w * c.size;
    return plane;
  });
  if (subsampled) {
    let offset = 0;
    for (let row = 0; row < rows; row++)
      for (let i = 0; i < channels.length; i++) {
        const step = channels[i].ySampling;
        if ((y + row) % step) continue;
        const plane = planes[i];
        plane.offsets![Math.floor(row / step)] = offset;
        offset += plane.width * plane.size;
      }
  }
  return planes;
}
