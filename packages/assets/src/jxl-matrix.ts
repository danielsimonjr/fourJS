// Adapted from hdrify packages/hdrify/src/color/matrixConversion.ts at 1c26f195.
// Copyright (c) 2025 Ben Houston. SPDX-License-Identifier: MIT
import type { JxlColorEncoding } from "./jxl-image-header.js";
type Mat3 = number[][];
interface Chromaticities {
  redX: number;
  redY: number;
  blueX: number;
  blueY: number;
  greenX: number;
  greenY: number;
  whiteX: number;
  whiteY: number;
}
function chromaticitiesToRgbXyzMatrix(ch: Chromaticities): Mat3 {
  const xr = ch.redX / ch.redY;
  const yr = 1;
  const zr = (1 - ch.redX - ch.redY) / ch.redY;

  const xg = ch.greenX / ch.greenY;
  const yg = 1;
  const zg = (1 - ch.greenX - ch.greenY) / ch.greenY;

  const xb = ch.blueX / ch.blueY;
  const yb = 1;
  const zb = (1 - ch.blueX - ch.blueY) / ch.blueY;

  const xw = ch.whiteX / ch.whiteY;
  const yw = 1;
  const zw = (1 - ch.whiteX - ch.whiteY) / ch.whiteY;

  const det =
    xr * (yg * zb - yb * zg) -
    xg * (yr * zb - yb * zr) +
    xb * (yr * zg - yg * zr);
  const sr =
    (xw * (yg * zb - yb * zg) -
      xg * (yw * zb - yb * zw) +
      xb * (yw * zg - yg * zw)) /
    det;
  const sg =
    (xr * (yw * zb - yb * zw) -
      xw * (yr * zb - yb * zr) +
      xb * (yr * zw - yw * zr)) /
    det;
  const sb =
    (xr * (yg * zw - yw * zg) -
      xg * (yr * zw - yw * zr) +
      xw * (yr * zg - yg * zr)) /
    det;

  return [
    [sr * xr, sg * xg, sb * xb],
    [sr * yr, sg * yg, sb * yb],
    [sr * zr, sg * zg, sb * zb],
  ];
}
function multiply3(a: Mat3, b: Mat3): Mat3 {
  return [
    [
      a[0][0] * b[0][0] + a[0][1] * b[1][0] + a[0][2] * b[2][0],
      a[0][0] * b[0][1] + a[0][1] * b[1][1] + a[0][2] * b[2][1],
      a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2] * b[2][2],
    ],
    [
      a[1][0] * b[0][0] + a[1][1] * b[1][0] + a[1][2] * b[2][0],
      a[1][0] * b[0][1] + a[1][1] * b[1][1] + a[1][2] * b[2][1],
      a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2] * b[2][2],
    ],
    [
      a[2][0] * b[0][0] + a[2][1] * b[1][0] + a[2][2] * b[2][0],
      a[2][0] * b[0][1] + a[2][1] * b[1][1] + a[2][2] * b[2][1],
      a[2][0] * b[0][2] + a[2][1] * b[1][2] + a[2][2] * b[2][2],
    ],
  ];
}

function invert3(m: Mat3): Mat3 {
  const a = m[0][0];
  const b = m[0][1];
  const c = m[0][2];
  const d = m[1][0];
  const e = m[1][1];
  const f = m[1][2];
  const g = m[2][0];
  const h = m[2][1];
  const i = m[2][2];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const invDet = 1 / det;
  return [
    [
      (e * i - f * h) * invDet,
      (c * h - b * i) * invDet,
      (b * f - c * e) * invDet,
    ],
    [
      (f * g - d * i) * invDet,
      (a * i - c * g) * invDet,
      (c * d - a * f) * invDet,
    ],
    [
      (d * h - e * g) * invDet,
      (b * g - a * h) * invDet,
      (a * e - b * d) * invDet,
    ],
  ];
}
function bradfordAdaptation(
  from: readonly number[],
  to: readonly number[],
): Mat3 {
  const bradford: Mat3 = [
    [0.8951, 0.2664, -0.1614],
    [-0.7502, 1.7135, 0.0367],
    [0.0389, -0.0685, 1.0296],
  ];
  const xyz = (xy: readonly number[]) => [
    xy[0] / xy[1],
    1,
    (1 - xy[0] - xy[1]) / xy[1],
  ];
  const cone = (xy: readonly number[]) => {
    const v = xyz(xy);
    return bradford.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  };
  const src = cone(from),
    dst = cone(to);
  const scale: Mat3 = [
    [dst[0] / src[0], 0, 0],
    [0, dst[1] / src[1], 0],
    [0, 0, dst[2] / src[2]],
  ];
  return multiply3(invert3(bradford), multiply3(scale, bradford));
}

const D65 = [0.3127, 0.329];
const srgb = [
  [0.64, 0.33],
  [0.3, 0.6],
  [0.15, 0.06],
];
function matrix(primaries: number[][], white: number[]) {
  const [[redX, redY], [greenX, greenY], [blueX, blueY]] = primaries;
  return chromaticitiesToRgbXyzMatrix({
    redX,
    redY,
    greenX,
    greenY,
    blueX,
    blueY,
    whiteX: white[0],
    whiteY: white[1],
  });
}
const xyzToSrgb = invert3(matrix(srgb, D65));
const spaces = {
  srgb,
  p3: [
    [0.68, 0.32],
    [0.265, 0.69],
    [0.15, 0.06],
  ],
  bt2100: [
    [0.708, 0.292],
    [0.17, 0.797],
    [0.131, 0.046],
  ],
};
/** Map enumerated primaries or an ICC D50 matrix to linear sRGB with Bradford adaptation. */
export function jxlMatrix(ce: JxlColorEncoding, icc?: number[][]) {
  const primaries =
    ce.primaries === "custom" ? ce.primariesXy : spaces[ce.primaries];
  const white = icc
    ? [0.34567, 0.3585]
    : ce.whitePoint === "dci"
      ? [0.314, 0.351]
      : ce.whitePoint === "e"
        ? [1 / 3, 1 / 3]
        : ce.whitePoint === "custom"
          ? ce.whiteXy
          : D65;
  if (!primaries || !white) throw new Error("JXL: missing chromaticities");
  const xyz = icc ?? matrix(primaries, white);
  const adapted =
    white === D65 ? xyz : multiply3(bradfordAdaptation(white, D65), xyz);
  const m =
    !icc && primaries === srgb && white === D65
      ? [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ]
      : multiply3(xyzToSrgb, adapted);
  const to = m.flat(),
    from = invert3(m).flat();
  if (!to.every(Number.isFinite) || !from.every(Number.isFinite))
    throw new Error("JXL: invalid colour matrix");
  // Match the prior decoder's 0.001 tolerance for rounded ICC colorants.
  // Keep the actual inverse for encoding XYB frames before blending.
  if (icc) {
    for (const space of Object.values(spaces)) {
      const standard = matrix(space, D65);
      if (
        standard.every((row, i) =>
          row.every((value, j) => Math.abs(value - adapted[i][j]) <= 0.001),
        )
      )
        return {
          to:
            space === srgb
              ? [1, 0, 0, 0, 1, 0, 0, 0, 1]
              : multiply3(xyzToSrgb, standard).flat(),
          from,
          luma: xyz[1],
        };
    }
  }
  return { to, from, luma: xyz[1] };
}
