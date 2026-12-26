// Adapted from hdrify packages/hdrify/src/{jxl/jxlColor,color/transfer}.ts at 1c26f195.
// Copyright (c) 2025 Ben Houston. SPDX-License-Identifier: MIT
import type { JxlColorEncoding, JxlImageHeader } from "./jxl-image-header.js";
import {
  srgbToLinear as sRGBToLinear,
  linearToSrgb as linearTosRGB,
} from "./jxl-xyb.js";
/** SMPTE ST 2084 EOTF. Returns absolute luminance in nits; mirrors negative values like libjxl. */
function pqToNits(value: number): number {
  const p = Math.abs(value) ** (1 / (2523 / 32));
  return (
    Math.sign(value) *
    10000 *
    (Math.max(0, p - 3424 / 4096) / (2413 / 128 - (2392 / 128) * p)) **
      (16384 / 2610)
  );
}

/** Inverse ST 2084, accepting absolute luminance in nits. */
function nitsToPq(value: number): number {
  const p = (Math.abs(value) / 10000) ** (2610 / 16384);
  return (
    Math.sign(value) *
    ((3424 / 4096 + (2413 / 128) * p) / (1 + (2392 / 128) * p)) ** (2523 / 32)
  );
}
/** ARIB STD-B67 inverse OETF: HLG code values to scene light (before the RGB-dependent OOTF). */
function hlgToScene(value: number): number {
  const a = Math.abs(value);
  return (
    Math.sign(value) *
    (a <= 0.5
      ? (a * a) / 3
      : (Math.exp((a - 0.55991073) / 0.17883277) + 0.28466892) / 12)
  );
}

/** ARIB STD-B67 OETF, with sign-preserving extension. */
function sceneToHlg(value: number): number {
  const a = Math.abs(value);
  return (
    Math.sign(value) *
    (a <= 1 / 12
      ? Math.sqrt(3 * a)
      : 0.17883277 * Math.log(12 * a - 0.28466892) + 0.55991073)
  );
}
const signedPower = (v: number, power: number) =>
  Math.sign(v) * Math.abs(v) ** power;
function curves(
  ce: JxlColorEncoding,
  intensity: number,
): [(v: number) => number, (v: number) => number] {
  switch (ce.transferFunction) {
    case "linear":
      return [(x) => x, (x) => x];
    case "srgb":
      return [sRGBToLinear, linearTosRGB];
    case "pq":
      return [(x) => pqToNits(x) / intensity, (x) => nitsToPq(x * intensity)];
    case "hlg":
      return [hlgToScene, sceneToHlg];
    case "gamma":
      return [
        (x) => signedPower(x, 1 / (ce.gamma as number)),
        (x) => signedPower(x, ce.gamma as number),
      ];
    case "dci":
      return [(x) => signedPower(x, 2.6), (x) => signedPower(x, 1 / 2.6)];
    case "bt709":
      return [
        (x) =>
          Math.sign(x) *
          (Math.abs(x) < 0.081
            ? Math.abs(x) / 4.5
            : ((Math.abs(x) + 0.099) / 1.099) ** (1 / 0.45)),
        (x) =>
          Math.sign(x) *
          (Math.abs(x) < 0.018
            ? Math.abs(x) * 4.5
            : 1.099 * Math.abs(x) ** 0.45 - 0.099),
      ];
    default:
      throw new Error(
        `JXL: transfer function '${ce.transferFunction}' is not supported yet`,
      );
  }
}

import { jxlMatrix } from "./jxl-matrix.js";
import { readJxlIcc } from "./jxl-icc.js";

function parameters(h: JxlImageHeader) {
  let ce = h.colorEncoding;
  if (ce.wantIcc) {
    if (!h.icc) throw new Error("JXL: missing profile");
    const profile = readJxlIcc(h.icc);
    if (profile.kind === "rgb") {
      return {
        ...jxlMatrix(ce, profile.matrix),
        gamma: 1,
        scale: 1,
        decode: profile.curves.map((c) => c.evaluate),
        encode: profile.curves.map((c) => c.inverse),
      };
    }
    ce = {
      ...ce,
      primaries: profile.primaries,
      whitePoint: "d65",
      transferFunction: profile.transferFunction,
    };
  }
  const peak = h.toneMapping.intensityTarget;
  const gamma =
    ce.transferFunction === "hlg" && (peak < 295 || peak > 305)
      ? 1.2 * 1.111 ** Math.log2(peak / 1000)
      : 1;
  const [decode, encode] = curves(ce, peak);
  const scale =
    ce.transferFunction === "pq" || ce.transferFunction === "hlg"
      ? peak / 203
      : 1;
  return {
    ...jxlMatrix(ce),
    gamma,
    decode: [decode, decode, decode],
    encode: [encode, encode, encode],
    scale,
  };
}

function luminanceScale(rgb: number[], weights: number[], gamma: number) {
  if (gamma === 1) return 1;
  const ratio =
    (weights[0] * rgb[0] + weights[1] * rgb[1] + weights[2] * rgb[2]) **
    (gamma - 1);
  return Number.isFinite(ratio) ? ratio : 1;
}

/** Convert XYB's linear sRGB result to the image encoding before blending. */
export function xybFromLinear(h: JxlImageHeader, planes: Float32Array[]) {
  const { from, luma, gamma, encode } = parameters(h);
  const rgb = [0, 0, 0];
  for (let i = 0; i < planes[0].length; i++) {
    for (let c = 0; c < 3; c++)
      rgb[c] =
        from[c * 3] * planes[0][i] +
        from[c * 3 + 1] * planes[1][i] +
        from[c * 3 + 2] * planes[2][i];
    const ratio = luminanceScale(rgb, luma, 1 / gamma);
    for (let c = 0; c < 3; c++) planes[c][i] = encode[c](rgb[c] * ratio);
  }
}

/** Convert three top-down planes to interleaved linear sRGB at 203 nits per unit. */
export function toLinearSrgb(
  h: JxlImageHeader,
  planes: Float32Array[],
  linear: boolean,
  out: Float32Array,
) {
  const { to, luma, gamma, decode, scale } = parameters(h);
  const rgb = [0, 0, 0];
  for (let i = 0; i < planes[0].length; i++) {
    if (linear) {
      for (let c = 0; c < 3; c++) out[i * 4 + c] = planes[c][i] * scale;
      continue;
    }
    for (let c = 0; c < 3; c++) rgb[c] = decode[c](planes[c][i]);
    let ratio = luminanceScale(rgb, luma, gamma);
    if (gamma < 1)
      ratio /= Math.max(1, ratio * Math.max(rgb[0], rgb[1], rgb[2]));
    for (let c = 0; c < 3; c++)
      out[i * 4 + c] =
        scale *
        ratio *
        (to[c * 3] * rgb[0] + to[c * 3 + 1] * rgb[1] + to[c * 3 + 2] * rgb[2]);
  }
}
