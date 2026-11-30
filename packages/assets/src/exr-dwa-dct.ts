import { decodeFloat16, encodeFloat16 } from "@fourjs/core";
import { rejectExr } from "./exr-block.js";
import { planeRow, type ExrPlane } from "./exr-layout.js";

/** One DWA channel's file layout and transfer-function flag. */
export interface DwaChannel {
  name: string;
  type: number;
  xSampling: number;
  ySampling: number;
  perceptuallyLinear: boolean;
}

// OpenEXR’s single-precision inverse DCT uses these seven rounded cosine
// constants, including the DC normalization shared with frequency four.
const cosine = Float32Array.of(
  0.5,
  0.4903927,
  0.4619398,
  0.4157349,
  0.3535536,
  0.2777855,
  0.1913422,
  0.09754573,
  0,
);
const basis = Float32Array.from({ length: 64 }, (_, i) => {
  const x = i >> 3,
    frequency = i % 8;
  if (!frequency) return cosine[4];
  const phase = ((2 * x + 1) * frequency) % 32;
  const angle = Math.min(phase, 32 - phase);
  return angle <= 8 ? cosine[angle] : -cosine[16 - angle];
});
const zigzag: number[] = [];
for (let sum = 0; sum <= 14; sum++) {
  const min = Math.max(0, sum - 7),
    max = Math.min(7, sum);
  for (let j = min; j <= max; j++) {
    const row = sum % 2 ? j : max + min - j;
    zigzag.push(8 * row + sum - row);
  }
}

const gamma = Math.fround(2.2);
const logBase = Math.fround(2.7182818 ** 2.2);

/** DWA converts to half before applying its inverse perceptual transfer. */
function outputHalf(value: number, nonlinear: boolean): number {
  const bits =
    Math.abs(value) >= 65520
      ? value < 0
        ? 0xfc00
        : 0x7c00
      : encodeFloat16(value);
  if (!nonlinear) return bits;
  const h = decodeFloat16(bits),
    v = Math.abs(h);
  if (!Number.isFinite(v)) return 0;
  const linear = v <= 1 ? v ** gamma : logBase ** (v - 1);
  return (
    (h < 0 ? 0x8000 : 0) | (linear >= 65520 ? 0x7c00 : encodeFloat16(linear))
  );
}

/** Expands AC zero runs, inverts zig-zag order and applies the separable 8×8 inverse DCT. */
function decodeBlock(
  ac: Uint16Array,
  cursor: { ac: number },
  dc: number,
  coeff: Float32Array,
  temp: Float32Array,
  out: Float32Array,
) {
  coeff.fill(0);
  coeff[0] = decodeFloat16(dc);
  let count = 1;
  while (count < 64) {
    if (cursor.ac >= ac.length) rejectExr("Truncated OpenEXR DWA AC block.");
    const word = ac[cursor.ac++];
    if (word === 0xff00) break;
    if (word >> 8 === 255) {
      count += word & 255;
      if (count > 64) rejectExr("Invalid OpenEXR DWA AC run.");
    } else coeff[zigzag[count++]] = decodeFloat16(word);
  }
  if (count === 1) {
    out.fill(Math.fround(coeff[0] * cosine[4]) * cosine[4]);
    return;
  }
  const f = Math.fround;
  for (let row = 0; row < 8; row++)
    for (let x = 0; x < 4; x++) {
      let even = 0,
        odd = 0;
      for (let freq = 0; freq < 8; freq += 2) {
        even = f(even + f(basis[8 * x + freq] * coeff[8 * row + freq]));
        odd = f(odd + f(basis[8 * x + freq + 1] * coeff[8 * row + freq + 1]));
      }
      temp[8 * row + x] = even + odd;
      temp[8 * row + 7 - x] = even - odd;
    }
  for (let x = 0; x < 8; x++) {
    const evenSum = f(cosine[4] * f(temp[x] + temp[32 + x]));
    const evenDifference = f(cosine[4] * f(temp[x] - temp[32 + x]));
    const second = f(f(cosine[2] * temp[16 + x]) + f(cosine[6] * temp[48 + x]));
    const sixth = f(f(cosine[6] * temp[16 + x]) - f(cosine[2] * temp[48 + x]));
    for (let y = 0; y < 4; y++) {
      const even =
        y === 0
          ? f(evenSum + second)
          : y === 1
            ? f(evenDifference + sixth)
            : y === 2
              ? f(evenDifference - sixth)
              : f(evenSum - second);
      const odd = f(
        f(
          f(basis[8 * y + 1] * temp[8 + x]) +
            f(basis[8 * y + 3] * temp[24 + x]),
        ) +
          f(
            f(basis[8 * y + 5] * temp[40 + x]) +
              f(basis[8 * y + 7] * temp[56 + x]),
          ),
      );
      out[8 * y + x] = even + odd;
      out[8 * (7 - y) + x] = even - odd;
    }
  }
}

/** Consumes one solo channel or one RGB set. AC blocks interleave components, while DC planes are contiguous. */
export function decodeDwaGroup(
  indices: readonly number[],
  planes: readonly ExrPlane[],
  channels: readonly DwaChannel[],
  ac: Uint16Array,
  dc: Uint16Array,
  cursor: { ac: number; dc: number },
  out: DataView,
) {
  const { width, rows } = planes[indices[0]];
  const blocksX = Math.ceil(width / 8),
    blocksY = Math.ceil(rows / 8),
    blocks = blocksX * blocksY;
  const coeff = new Float32Array(64),
    temp = new Float32Array(64),
    values = indices.map(() => new Float32Array(64));
  for (let by = 0; by < blocksY; by++)
    for (let bx = 0; bx < blocksX; bx++) {
      for (let c = 0; c < indices.length; c++)
        decodeBlock(
          ac,
          cursor,
          dc[cursor.dc + c * blocks + by * blocksX + bx],
          coeff,
          temp,
          values[c],
        );
      if (indices.length === 3) {
        for (let i = 0; i < 64; i++) {
          const y = values[0][i],
            cb = values[1][i],
            cr = values[2][i];
          values[0][i] = y + Math.fround(Math.fround(1.5747) * cr);
          values[1][i] =
            Math.fround(y - Math.fround(Math.fround(0.1873) * cb)) -
            Math.fround(Math.fround(0.4682) * cr);
          values[2][i] = y + Math.fround(Math.fround(1.8556) * cb);
        }
      }
      for (let c = 0; c < indices.length; c++) {
        const plane = planes[indices[c]],
          nonlinear =
            indices.length === 3 || !channels[indices[c]].perceptuallyLinear;
        for (let y = 0; y < Math.min(8, rows - by * 8); y++) {
          let offset = planeRow(plane, by * 8 + y) + bx * 8 * plane.size;
          for (let x = 0; x < Math.min(8, width - bx * 8); x++) {
            const h = outputHalf(values[c][8 * y + x], nonlinear);
            if (plane.size === 2) out.setUint16(offset, h, true);
            else out.setFloat32(offset, decodeFloat16(h), true);
            offset += plane.size;
          }
        }
      }
    }
  cursor.dc += blocks * indices.length;
}
