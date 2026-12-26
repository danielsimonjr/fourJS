// Adapted from hdrify packages/hdrify/src/color/{iccPolicy,iccTransform}.ts
// and packages/icc/src/index.ts at 1c26f195.
// Copyright (c) 2025 Ben Houston. SPDX-License-Identifier: MIT

import type { JxlTransferFunction } from "./jxl-image-header.js";

interface Curve {
  evaluate: (x: number) => number;
  inverse: (x: number) => number;
}

type Primaries = "srgb" | "bt2100" | "p3";
type Profile =
  | {
      kind: "cicp";
      primaries: Primaries;
      transferFunction: JxlTransferFunction;
    }
  | { kind: "rgb"; matrix: number[][]; curves: Curve[] };

const primariesByCode: Partial<Record<number, Primaries>> = {
  1: "srgb",
  9: "bt2100",
  12: "p3",
};
const transferByCode: Partial<Record<number, JxlTransferFunction>> = {
  1: "bt709",
  8: "linear",
  13: "srgb",
  16: "pq",
  18: "hlg",
};

function signature(d: DataView, offset: number): string {
  return String.fromCharCode(
    d.getUint8(offset),
    d.getUint8(offset + 1),
    d.getUint8(offset + 2),
    d.getUint8(offset + 3),
  );
}

function fixed(d: DataView, offset: number): number {
  return d.getInt32(offset) / 65536;
}

function power(g: number): Curve {
  if (g <= 0) throw new Error("JXL: invalid ICC gamma");
  return {
    evaluate: (x) => Math.sign(x) * Math.abs(x) ** g,
    inverse: (y) => Math.sign(y) * Math.abs(y) ** (1 / g),
  };
}

function sampledCurve(d: DataView): Curve {
  const n = d.getUint32(8);
  if (n > (d.byteLength - 12) / 2)
    throw new Error("JXL: truncated ICC curve table");
  if (n === 0) return power(1);
  if (n === 1) return power(d.getUint16(12) / 256);
  const sample = (i: number) => d.getUint16(12 + 2 * i) / 65535;
  for (let i = 1; i < n; i++)
    if (sample(i) < sample(i - 1)) throw new Error("JXL: decreasing ICC curve");
  return {
    evaluate(x) {
      const p = Math.min(1, Math.max(0, x)) * (n - 1);
      const i = Math.min(n - 2, Math.floor(p));
      return sample(i) + (sample(i + 1) - sample(i)) * (p - i);
    },
    inverse(y) {
      // Lower bound selects the start of an interior plateau.
      let lo = 0,
        hi = n - 1;
      if (y <= sample(lo)) return 0;
      if (y >= sample(hi)) return 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >>> 1;
        if (sample(mid) < y) lo = mid;
        else hi = mid;
      }
      return (lo + (y - sample(lo)) / (sample(hi) - sample(lo))) / (n - 1);
    },
  };
}

function readCurve(d: DataView | undefined): Curve {
  if (!d || d.byteLength < 12)
    throw new Error("JXL: missing or truncated ICC curve");
  const type = signature(d, 0);
  if (type === "curv") return sampledCurve(d);
  const fn = d.getUint16(8);
  const count = [1, 3, 4, 5, 7][fn];
  if (type !== "para" || fn > 4) throw new Error("JXL: unsupported ICC curve");
  if (d.byteLength < 12 + 4 * count)
    throw new Error("JXL: truncated parametric ICC curve");
  const [g, a, b, c = 0, threshold = 0, e = 0, f = 0] = Array.from(
    { length: count },
    (_, i) => fixed(d, 12 + 4 * i),
  );
  if (fn === 0) return power(g);
  // ICC.1 parametric curves 1 and 2 have a constant toe. Types 3 and 4 have a linear toe.
  const constant = fn <= 2;
  const split = constant ? -b / a : threshold;
  const slope = constant ? 0 : c;
  const offset = constant ? c : e;
  const intercept = constant ? c : f;
  const base = constant ? 0 : a * split + b;
  if (
    g <= 0 ||
    a <= 0 ||
    slope < 0 ||
    base < 0 ||
    !Number.isFinite((a + b) ** g)
  )
    throw new Error("JXL: invalid ICC curve parameters");
  const cut = base ** g + offset;
  return {
    evaluate: (x) =>
      x >= split ? Math.max(0, a * x + b) ** g + offset : slope * x + intercept,
    inverse: (y) =>
      y >= cut && (!constant || y > cut)
        ? ((y - offset) ** (1 / g) - b) / a
        : slope === 0
          ? 0
          : (y - intercept) / slope,
  };
}

/** Read a reconstructed JPEG XL ICC profile as full-range cICP or a D50 matrix and tone curves. */
export function readJxlIcc(bytes: Uint8Array): Profile {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 132 || signature(d, 36) !== "acsp")
    throw new Error("JXL: invalid ICC profile header");
  const size = d.getUint32(0),
    count = d.getUint32(128);
  const end = 132 + count * 12;
  // Match the Annex B.3 reconstruction cap and bound tag metadata independently.
  if (size > 1 << 24 || size > bytes.length || end > size || count > 4096)
    throw new Error("JXL: truncated or excessive ICC profile");
  const tags = new Map<string, DataView>();
  let lut = false;
  for (let p = 132; p < end; p += 12) {
    const name = signature(d, p),
      off = d.getUint32(p + 4),
      len = d.getUint32(p + 8);
    if (off < end || off + len > size || tags.has(name))
      throw new Error("JXL: invalid ICC tag directory");
    if (/^(A2B|B2A|D2B|B2D)/.test(name)) lut = true;
    // Shared payloads (typically rTRC/gTRC/bTRC) never multiply the profile allocation.
    tags.set(name, new DataView(bytes.buffer, bytes.byteOffset + off, len));
  }
  const cicp = tags.get("cicp");
  if (
    cicp &&
    cicp.byteLength >= 12 &&
    signature(cicp, 0) === "cicp" &&
    cicp.getUint8(10) === 0 &&
    cicp.getUint8(11) === 1
  ) {
    const primaries = primariesByCode[cicp.getUint8(8)],
      transferFunction = transferByCode[cicp.getUint8(9)];
    if (primaries && transferFunction)
      return { kind: "cicp", primaries, transferFunction };
  }
  const space = signature(d, 16);
  if (
    lut ||
    signature(d, 20) !== "XYZ " ||
    (space !== "GRAY" && space !== "RGB ")
  )
    throw new Error(
      "JXL: embedded ICC profile cannot be colour-managed (LUT or unsupported colour space)",
    );
  if (space === "GRAY") {
    const k = readCurve(tags.get("kTRC"));
    // Neutral RGB maps to D50 using the same white point as the downstream adaptation.
    return {
      kind: "rgb",
      curves: [k, k, k],
      matrix: [
        [0.34567 / 0.3585, 0, 0],
        [0, 1, 0],
        [0, 0, (1 - 0.34567 - 0.3585) / 0.3585],
      ],
    };
  }
  const channels = ["r", "g", "b"];
  const xyz = channels.map((channel) => {
    const tag = tags.get(channel + "XYZ");
    if (!tag || tag.byteLength < 20 || signature(tag, 0) !== "XYZ ")
      throw new Error("JXL: missing or invalid ICC colorant");
    return tag;
  });
  // Colorant columns already include the profile's D50 adaptation.
  const matrix = [8, 12, 16].map((offset) =>
    xyz.map((tag) => fixed(tag, offset)),
  );
  const [[a, b, c], [d0, e, f], [g, h, i]] = matrix;
  if (
    Math.abs(
      a * (e * i - f * h) - b * (d0 * i - f * g) + c * (d0 * h - e * g),
    ) < 1e-12
  )
    throw new Error("JXL: singular ICC matrix");
  return {
    kind: "rgb",
    matrix,
    curves: channels.map((channel) => readCurve(tags.get(channel + "TRC"))),
  };
}
