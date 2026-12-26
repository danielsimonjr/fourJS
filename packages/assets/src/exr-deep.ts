import { decodeFloat16 } from "@fourjs/core";
import { decodeRle, inflateBlock, rejectExr, unfilter } from "./exr-block.js";

interface DeepChannel {
  readonly name: string;
  readonly component: number;
  readonly size: number;
  readonly type: number;
}

/** Reads an independently compressed deep count or sample stream, including raw fallback. */
async function unpackDeep(
  packed: Uint8Array,
  size: number,
  compression: number,
): Promise<DataView> {
  if (
    packed.length > size ||
    (compression === 0 && packed.length !== size) ||
    (size > 0 && packed.length === 0)
  )
    rejectExr("Invalid OpenEXR deep stream size.");
  const bytes =
    packed.length === size
      ? packed
      : unfilter(
          compression === 1
            ? decodeRle(packed, size)
            : await inflateBlock(packed, size),
        );
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** Flattens the scanlines of one deep chunk in stored sample order by front-to-back premultiplied-alpha compositing. */
export async function readDeepChunk(
  bytes: Uint8Array,
  offset: number,
  end: number,
  width: number,
  rows: number,
  tilePixels: number,
  channels: readonly DeepChannel[],
  compression: number,
  chroma: readonly [number, number, number] | undefined,
  output: Float32Array | undefined,
  rowStart: number,
  rowStride: number,
  budget: number,
  chargeChannels: (amount: number) => void,
) {
  const header = new DataView(bytes.buffer, bytes.byteOffset + offset, 24);
  const countSize = Number(header.getBigUint64(0, true)),
    packedSize = Number(header.getBigUint64(8, true)),
    rawSize = Number(header.getBigUint64(16, true));
  const start = offset + 24,
    countBytes = width * rows * 4;
  if (
    !Number.isSafeInteger(rawSize) ||
    countSize > end - start ||
    packedSize > end - start - countSize
  )
    rejectExr("Invalid OpenEXR deep chunk span.");
  // Inflation retains the compressed input copy plus predicted and reconstructed
  // storage. The cumulative count row stays live while samples are decoded.
  // Uncompressed boundary tiles can contain a nominal full-tile count buffer.
  // Significant counts are packed consecutively at its start.
  const countPayload =
    tilePixels > 0 && countSize === tilePixels * 4 ? countBytes : countSize;
  const countWork =
    countPayload === countBytes ? 0 : countSize + 2 * countBytes;
  const sampleWork = packedSize === rawSize ? 0 : packedSize + 2 * rawSize;
  if (
    Math.max(countWork, countBytes + sampleWork) + channels.length * 8 >
    budget
  )
    rejectExr("OpenEXR deep decoded byte limit exceeded.");
  // Both streams are processed even if this mip level is not composited.
  chargeChannels(countBytes + rawSize);
  const counts = await unpackDeep(
    bytes.subarray(start, start + countPayload),
    countBytes,
    compression,
  );
  let samples = 0;
  for (let row = 0; row < rows; row++) {
    let previous = 0;
    for (let x = 0; x < width; x++) {
      const cumulative = counts.getUint32((row * width + x) * 4, true);
      if (cumulative < previous)
        rejectExr("Decreasing OpenEXR deep sample counts.");
      previous = cumulative;
    }
    samples += previous;
  }
  const pixelBytes = channels.reduce((sum, c) => sum + c.size, 0);
  if (samples * pixelBytes !== rawSize)
    rejectExr("OpenEXR deep samples do not match the declared byte count.");
  const data = await unpackDeep(
    bytes.subarray(start + countSize, start + countSize + packedSize),
    rawSize,
    compression,
  );
  if (samples === 0 || !output) return;
  let planeOffset = 0;
  for (let row = 0; row < rows; row++) {
    const rowSamples = counts.getUint32(((row + 1) * width - 1) * 4, true);
    // Slots 0..3 are RGB[A], or Y/RY/BY/A when the layer stores chroma.
    // Slot 4 is a grayscale Y without chroma. Auxiliary planes still contribute to offsets.
    const slots: { offset: number; size: number }[] = [];
    for (const c of channels) {
      if (c.component >= 0)
        slots[c.component] = { offset: planeOffset, size: c.size };
      else if (c.name === "A" && !slots[3] && c.type !== 0)
        slots[3] = { offset: planeOffset, size: c.size };
      planeOffset += rowSamples * c.size;
    }
    function value(slot: number, i: number, fallback = 0): number {
      const plane = slots[slot];
      if (!plane) return fallback;
      const at = plane.offset + i * plane.size;
      return plane.size === 2
        ? decodeFloat16(data.getUint16(at, true))
        : data.getFloat32(at, true);
    }
    let first = 0;
    for (let x = 0; x < width; x++) {
      const last = counts.getUint32(4 * (row * width + x), true),
        dst = rowStart - row * rowStride + 4 * x;
      let r = 0,
        g = 0,
        b = 0,
        alpha = 0;
      for (let i = first; i < last && alpha < 1; i++) {
        const remaining = 1 - alpha;
        if (chroma) {
          const y = value(0, i),
            red = y * (1 + value(1, i)),
            blue = y * (1 + value(2, i));
          r += remaining * red;
          g +=
            (remaining * (y - chroma[0] * red - chroma[2] * blue)) / chroma[1];
          b += remaining * blue;
        } else if (slots[4]) {
          const y = remaining * value(4, i);
          r += y;
          g += y;
          b += y;
        } else {
          r += remaining * value(0, i);
          g += remaining * value(1, i);
          b += remaining * value(2, i);
        }
        alpha += remaining * value(3, i, 1);
      }
      output[dst] = r;
      output[dst + 1] = g;
      output[dst + 2] = b;
      output[dst + 3] = alpha;
      first = last;
    }
  }
}
