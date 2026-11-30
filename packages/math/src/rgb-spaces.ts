import {
  linearToSrgb,
  srgbToLinear,
  type ColorRGB,
  type ColorRGBA,
} from "./color.js";

/** D65 RGB encodings for authoring colors and converting them into the native linear sRGB working space. */
export type RgbColorSpace =
  "srgb" | "linear" | "display-p3" | "display-p3-linear" | "rec2020-linear";

type Primaries = "srgb" | "p3" | "rec2020";

// Row-major D65 transforms derived from the CIE xy primaries of IEC sRGB,
// SMPTE Display P3 and ITU-R BT.2020. The second XYZ row is luminance.
/** Row-major D65 RGB-to-XYZ matrices shared with scoped color management. */
export const toXyz = {
  srgb: [
    0.4123908, 0.3575843, 0.1804808, 0.212639, 0.7151687, 0.0721923, 0.0193308,
    0.1191948, 0.9505322,
  ],
  p3: [
    0.4865709, 0.2656677, 0.1982173, 0.2289746, 0.6917385, 0.0792869, 0,
    0.0451134, 1.0439444,
  ],
  rec2020: [
    0.636958, 0.1446169, 0.168881, 0.2627002, 0.6779981, 0.0593017, 0,
    0.0280727, 1.0609851,
  ],
} as const;
/** Row-major D65 XYZ-to-RGB matrices. */
export const fromXyz = {
  srgb: [
    3.2409699, -1.5373832, -0.4986108, -0.9692436, 1.8759675, 0.0415551,
    0.0556301, -0.203977, 1.0569715,
  ],
  p3: [
    2.4934969, -0.9313836, -0.4027108, -0.829489, 1.7626641, 0.0236247,
    0.0358458, -0.0761724, 0.9568845,
  ],
  rec2020: [
    1.7166512, -0.3556708, -0.2533663, -0.6666844, 1.6164812, 0.0157685,
    0.0176399, -0.0427706, 0.9421031,
  ],
} as const;

function primaries(space: RgbColorSpace): Primaries {
  switch (space) {
    case "srgb":
    case "linear":
      return "srgb";
    case "display-p3":
    case "display-p3-linear":
      return "p3";
    case "rec2020-linear":
      return "rec2020";
  }
}
function encoded(space: RgbColorSpace) {
  return space === "srgb" || space === "display-p3";
}

/** Applies a row-major 3×3 matrix to RGB, preserving optional alpha. */
export function transform(m: readonly number[], rgb: ColorRGB | ColorRGBA) {
  const [r, g, b] = rgb;
  rgb[0] = m[0] * r + m[1] * g + m[2] * b;
  rgb[1] = m[3] * r + m[4] * g + m[5] * b;
  rgb[2] = m[6] * r + m[7] * g + m[8] * b;
}

/** Converts RGB primary chromaticities and transfer functions without clipping. The destination may alias the input. */
export function convertRgbColor(
  source: Readonly<ColorRGB>,
  from: RgbColorSpace,
  to: RgbColorSpace,
  out: ColorRGB = [0, 0, 0],
): ColorRGB {
  const input = primaries(from),
    output = primaries(to);
  if (from === to) {
    out[0] = source[0];
    out[1] = source[1];
    out[2] = source[2];
    return out;
  }
  const decode = encoded(from);
  for (let i = 0; i < 3; i++)
    out[i] = decode ? srgbToLinear(source[i]) : source[i];
  if (input !== output) {
    transform(toXyz[input], out);
    transform(fromXyz[output], out);
  }
  if (encoded(to)) for (let i = 0; i < 3; i++) out[i] = linearToSrgb(out[i]);
  return out;
}

/** Returns relative luminance (CIE Y) in the supplied RGB encoding, with diffuse white equal to one. */
export function rgbLuminance(
  source: Readonly<ColorRGB>,
  space: RgbColorSpace = "linear",
): number {
  const matrix = toXyz[primaries(space)];
  const decode = encoded(space);
  let luminance = 0;
  for (let i = 0; i < 3; i++)
    luminance += matrix[i + 3] * (decode ? srgbToLinear(source[i]) : source[i]);
  return luminance;
}
