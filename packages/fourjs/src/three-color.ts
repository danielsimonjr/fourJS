import { linearToSrgb, srgbToLinear, type ColorRGB } from "@fourjs/math";

/** Decodes a packed sRGB color authored in a Three JSON document. */
export function readThreeColor(
  packed: unknown,
  field: string,
  intensity = 1,
): ColorRGB {
  if (
    typeof packed !== "number" ||
    !Number.isInteger(packed) ||
    packed < 0 ||
    packed > 0xffffff
  )
    throw new RangeError("Invalid packed Three color in " + field);
  return [
    srgbToLinear((packed >> 16) / 255) * intensity,
    srgbToLinear(((packed >> 8) & 255) / 255) * intensity,
    srgbToLinear((packed & 255) / 255) * intensity,
  ];
}

/** Packs linear native RGB as a Three sRGB color. */
export function writeThreeColor(rgb: ArrayLike<number>): number {
  const channel = (i: number) =>
    Math.round(255 * Math.min(1, Math.max(0, linearToSrgb(rgb[i]))));
  return (channel(0) << 16) | (channel(1) << 8) | channel(2);
}
