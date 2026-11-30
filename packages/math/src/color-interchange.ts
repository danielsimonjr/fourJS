import { hslToRGB, rgbToHSL, type ColorRGB } from "./color.js";
import { ColorManagement } from "./color-management.js";

const defaults = /* @__PURE__ */ new ColorManagement();

/** Decodes packed 0xRRGGBB into working RGB. */
export function unpackRgbHex(
  value: number,
  out: ColorRGB = [0, 0, 0],
  space = "srgb",
  management = defaults,
): ColorRGB {
  value = Math.floor(value);
  out[0] = ((value >> 16) & 255) / 255;
  out[1] = ((value >> 8) & 255) / 255;
  out[2] = (value & 255) / 255;
  return management.colorSpaceToWorking(out, space);
}

/** Encodes working RGB to packed 0xRRGGBB in the requested color space. */
export function packRgbHex(
  rgb: Readonly<ColorRGB>,
  space = "srgb",
  management = defaults,
): number {
  const encoded = management.workingToColorSpace<ColorRGB>([...rgb], space);
  const byte = (value: number) =>
    Math.round(Math.max(0, Math.min(1, value)) * 255);
  return (byte(encoded[0]) << 16) | (byte(encoded[1]) << 8) | byte(encoded[2]);
}

/** Formats working RGB as a CSS color in the requested color space. */
export function formatRgbStyle(
  rgb: Readonly<ColorRGB>,
  space = "srgb",
  management = defaults,
): string {
  const encoded = management.workingToColorSpace<ColorRGB>([...rgb], space);
  if (space === "srgb")
    return `rgb(${encoded.map((v) => Math.round(v * 255)).join(",")})`;
  return `color(${space} ${encoded.map((v) => v.toFixed(3)).join(" ")})`;
}

/** Offsets hue, saturation and lightness in working RGB. */
export function offsetRgbHSL(
  rgb: Readonly<ColorRGB>,
  hue: number,
  saturation: number,
  lightness: number,
  out: ColorRGB,
): ColorRGB {
  const [h, s, l] = rgbToHSL(rgb, out);
  return hslToRGB([h + hue, s + saturation, l + lightness], out);
}

/** Interpolates working colors componentwise in HSL, allowing extrapolation. */
export function lerpRgbHSL(
  from: Readonly<ColorRGB>,
  to: Readonly<ColorRGB>,
  alpha: number,
  out: ColorRGB,
): ColorRGB {
  const [h, s, l] = rgbToHSL(from, [0, 0, 0]);
  const [bh, bs, bl] = rgbToHSL(to, out);
  return hslToRGB(
    [h + (bh - h) * alpha, s + (bs - s) * alpha, l + (bl - l) * alpha],
    out,
  );
}
