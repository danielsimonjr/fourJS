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
  const small = reader.readBool();
  const dimension = () =>
    small
      ? 8 * (1 + reader.readBits(5))
      : 1 +
        reader.readU32({ bits: 9 }, { bits: 13 }, { bits: 18 }, { bits: 30 });
  const height = dimension(),
    ratio = reader.readBits(3);
  const ratios = [
    [1, 1],
    [12, 10],
    [4, 3],
    [3, 2],
    [16, 9],
    [5, 4],
    [2, 1],
  ];
  const width = ratio
    ? Math.floor((height * ratios[ratio - 1][0]) / ratios[ratio - 1][1])
    : dimension();
  return { width, height };
}
