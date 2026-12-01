import { writeEtc1Block } from "./etc1.js";
import type { DecodedTexels } from "./texture.js";

function rgb565(value: number): number[] {
  const r = value >> 11,
    g = (value >> 5) & 63,
    b = value & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2), 255];
}

/** Validated byte layout of a single legacy raster surface. */
export interface LegacySurface {
  readonly width: number;
  readonly height: number;
  readonly offset: number;
  readonly stride: number;
  readonly format: string;
  readonly blockBytes: number;
  readonly pixelBytes: number;
  readonly redFirst: boolean;
  readonly alpha: boolean;
}

/** Expands one already validated byte, BC1/2/3 or ETC1 surface to native RGBA8. */
export function decodeLegacySurface(
  encoded: ArrayBufferLike,
  layout: LegacySurface,
): DecodedTexels {
  const {
    width,
    height,
    offset,
    stride,
    format,
    blockBytes,
    pixelBytes,
    redFirst,
    alpha,
  } = layout;
  const bytes = new Uint8Array(encoded),
    view = new DataView(encoded);
  const data = new Uint8Array(width * height * 4);
  if (format === "rgb") {
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const src = offset + y * stride + x * pixelBytes,
          dst = (y * width + x) * 4;
        data[dst] = bytes[src + (redFirst ? 0 : 2)];
        data[dst + 1] = bytes[src + 1];
        data[dst + 2] = bytes[src + (redFirst ? 2 : 0)];
        data[dst + 3] = alpha ? bytes[src + 3] : 255;
      }
  } else if (format === "ETC1") {
    for (let y = 0; y < height; y += 4)
      for (let x = 0; x < width; x += 4)
        writeEtc1Block(
          view,
          offset + (y / 4) * stride + (x / 4) * 8,
          data,
          x,
          y,
          width,
          height,
        );
  } else {
    for (let y = 0; y < height; y += 4)
      for (let x = 0; x < width; x += 4) {
        const start = offset + (y / 4) * stride + (x / 4) * blockBytes,
          color = start + blockBytes - 8;
        const a = view.getUint16(color, true),
          b = view.getUint16(color + 2, true);
        const first = rgb565(a),
          second = rgb565(b),
          three = format === "DXT1" && a <= b;
        const palette = [
          first,
          second,
          [0, 0, 0, 255],
          [0, 0, 0, three && alpha ? 0 : 255],
        ];
        for (let c = 0; c < 3; c++) {
          palette[2][c] = three
            ? (first[c] + second[c]) / 2
            : (2 * first[c] + second[c]) / 3;
          if (!three) palette[3][c] = (first[c] + 2 * second[c]) / 3;
        }
        const selectors = view.getUint32(color + 4, true);
        const high = bytes[start],
          low = bytes[start + 1],
          steps = high > low ? 7 : 5;
        for (let row = 0; row < 4 && row + y < height; row++)
          for (let col = 0; col < 4 && col + x < width; col++) {
            const i = row * 4 + col,
              dst = ((y + row) * width + x + col) * 4;
            data.set(palette[(selectors >>> (2 * i)) & 3], dst);
            if (format === "DXT3")
              data[dst + 3] =
                ((bytes[start + (i >> 1)] >> (4 * (i & 1))) & 15) * 17;
            if (format === "DXT5") {
              const bit = i * 3,
                off = start + 2 + (bit >> 3);
              const index =
                ((bytes[off] | (bytes[off + 1] << 8)) >> (bit & 7)) & 7;
              if (index === 0) data[dst + 3] = high;
              else if (index === 1) data[dst + 3] = low;
              else if (index > steps) data[dst + 3] = index === 6 ? 0 : 255;
              else
                data[dst + 3] =
                  ((steps + 1 - index) * high + (index - 1) * low) / steps;
            }
          }
      }
  }
  return { width, height, data };
}
