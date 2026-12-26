// Adapted from hdrify v2.2.0, jxlImageHeader.ts (MIT, © 2025 Ben Houston).
// See packages/assets/LICENSE.
import { JxlBitReader } from "./jxl-bit-reader.js";
import { jxlCodestream } from "./jxl-container.js";

/** Reads the coded dimensions before a JPEG XL image decoder can allocate pixel storage. */
export function probeJxlSize(bytes: Uint8Array): {
  width: number;
  height: number;
} {
  const head = jxlCodestream(bytes, 12);
  if (head[0] !== 255 || head[1] !== 10)
    throw new Error("Missing JPEG XL codestream.");
  const reader = new JxlBitReader(head, 2);
  return readSize(reader, false);
}

/** Read full or preview dimensions from the current bit position. */
export function readSize(
  br: JxlBitReader,
  preview: boolean,
): { width: number; height: number } {
  const div8 = br.readBool();
  const div8Dist = () =>
    br.readU32(16, 32, { bits: 5, offset: 1 }, { bits: 9, offset: 33 });
  const fullDist = () =>
    preview
      ? br.readU32(
          { bits: 6, offset: 1 },
          { bits: 8, offset: 65 },
          { bits: 10, offset: 321 },
          { bits: 12, offset: 1345 },
        )
      : br.readU32(
          { bits: 9, offset: 1 },
          { bits: 13, offset: 1 },
          { bits: 18, offset: 1 },
          { bits: 30, offset: 1 },
        );
  const height = div8
    ? 8 * (preview ? div8Dist() : 1 + br.readBits(5))
    : fullDist();
  const ratio = br.readBits(3);
  let width: number;
  if (ratio !== 0)
    width = Math.floor((height * RATIOS[ratio - 1][0]) / RATIOS[ratio - 1][1]);
  else
    width = div8 ? 8 * (preview ? div8Dist() : 1 + br.readBits(5)) : fullDist();
  return { width, height };
}

const RATIOS: readonly [number, number][] = [
  [1, 1],
  [12, 10],
  [4, 3],
  [3, 2],
  [16, 9],
  [5, 4],
  [2, 1],
];
