// Adapted from hdrify packages/hdrify/src/jxl/jxlVardctDecode.test.ts at 1c26f195.
// Copyright (c) 2025 Ben Houston. SPDX-License-Identifier: MIT

import { describe, expect, it } from "vitest";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import { readImageHeader } from "../src/jxl-image-header.js";
import {
  frameDimensions,
  readFrameHeader,
  readToc,
} from "../src/jxl-frame-header.js";
import { JxlBitWriter } from "./jxl-bit-writer.js";

import {
  readLfGlobal,
  JXL_DEFAULT_BLOCK_CTX_MAP,
  type JxlHfBlockContext,
  type JxlLfGlobal,
} from "../src/jxl-lf-global.js";

import {
  createVardctImage,
  readDequantMatrices,
  readHfGlobal,
  readLfCoeffs,
  readHfMetadata,
  readPassGroup,
  reconstructVardct,
  upsampleChroma2x,
  blockContext,
  lfContext,
  nonZeroContext,
  readCoeffOrders,
  readQuantEncoding,
  zeroDensityContext,
} from "../src/jxl-vardct-decode.js";
import {
  computeDequantMatrix,
  JXL_DEFAULT_QUANT_ENCODINGS,
} from "../src/jxl-vardct-dequant.js";
import { defaultWpHeader } from "../src/jxl-predictors.js";
import { naturalCoeffOrder } from "../src/jxl-vardct-transforms.js";

const read = (w: JxlBitWriter) => new JxlBitReader(w.finish());

function f16Bits(v: number): number {
  if (v === 0) return 0;
  const a = Math.abs(v);
  const e = Math.floor(Math.log2(a));
  return (
    (v < 0 ? 0x8000 : 0) |
    ((e + 15) << 10) |
    Math.round((a / 2 ** e - 1) * 1024)
  );
}

const defaultCtx: JxlHfBlockContext = {
  lfThresholds: [new Int32Array(0), new Int32Array(0), new Int32Array(0)],
  qfThresholds: new Int32Array(0),
  ctxMap: JXL_DEFAULT_BLOCK_CTX_MAP,
  numClusters: 15,
  numLfCtx: 1,
};

describe("VarDCT AC contexts (libjxl ac_context.h)", () => {
  it("NonZeroContext buckets predicted counts", () => {
    expect(nonZeroContext(0, 3, 15)).toBe(3);
    expect(nonZeroContext(7, 3, 15)).toBe(7 * 15 + 3);
    expect(nonZeroContext(8, 3, 15)).toBe(8 * 15 + 3);
    expect(nonZeroContext(9, 0, 15)).toBe(8 * 15);
    expect(nonZeroContext(63, 0, 1)).toBe(35);
    expect(nonZeroContext(64, 0, 1)).toBe(36);
    expect(nonZeroContext(200, 0, 1)).toBe(36);
  });

  it("ZeroDensityContext matches kCoeffNumNonzeroContext / kCoeffFreqContext", () => {
    expect(zeroDensityContext(1, 1, 0, 0)).toBe(0);
    expect(zeroDensityContext(1, 1, 0, 1)).toBe(1);
    expect(zeroDensityContext(2, 1, 0, 0)).toBe(62);
    expect(zeroDensityContext(63, 1, 0, 1)).toBe(413);
    expect(zeroDensityContext(1, 63, 0, 0)).toBe(60);
    expect(zeroDensityContext(10, 20, 0, 1)).toBe((123 + 17) * 2 + 1);
    // 4 covered blocks: nonzeros rounded up, k scaled down.
    expect(zeroDensityContext(5, 8, 2, 0)).toBe((31 + 1) * 2);
  });

  it("block context map uses Y, X, B rows (c ^ 1) and the LF/qf indices", () => {
    expect(blockContext(defaultCtx, 0, 1, 0, 1)).toBe(0); // Y, DCT8
    expect(blockContext(defaultCtx, 0, 1, 0, 0)).toBe(7); // X, DCT8
    expect(blockContext(defaultCtx, 0, 1, 4, 2)).toBe(10); // B, order 4
    expect(blockContext(defaultCtx, 0, 1, 12, 1)).toBe(6);
    const custom: JxlHfBlockContext = {
      lfThresholds: [new Int32Array([0]), new Int32Array(0), new Int32Array(0)],
      qfThresholds: new Int32Array([5]),
      ctxMap: Uint8Array.from({ length: 39 * 2 * 2 }, (_, i) => i % 16),
      numClusters: 16,
      numLfCtx: 2,
    };
    // ((Y row 0 * 13 + ord 0) * 2 + qfIdx 1) * 2 + lfIdx 1 = 3
    expect(blockContext(custom, 1, 6, 0, 1)).toBe(3);
    expect(blockContext(custom, 0, 5, 1, 0)).toBe(
      (((13 + 1) * 2 + 0) * 2) % 16,
    );
  });

  it("LF context bucket = ((x * (nb + 1) + b) * (ny + 1) + y) (DequantDC)", () => {
    const bc: JxlHfBlockContext = {
      ...defaultCtx,
      lfThresholds: [
        new Int32Array([0]),
        new Int32Array([-5, 5]),
        new Int32Array([10]),
      ],
      numLfCtx: 12,
    };
    expect(lfContext(bc, 0, 0, 0)).toBe(1);
    expect(lfContext(bc, 1, -10, 0)).toBe(6);
    expect(lfContext(bc, 1, 10, 11)).toBe(11);
  });
});

describe("VarDCT HfGlobal parsing", () => {
  const lfg: JxlLfGlobal = {
    mLf: [1 / 32, 1 / 4, 1 / 2],
    gmodular: {
      channels: [],
      nbMetaChannels: 0,
      transforms: [],
      wpHeader: defaultWpHeader(),
      bitDepth: 8,
    },
    nbColor: 0,
  };

  it("decodes DCT, identity, DCT2, DCT4, DCT4x8 and AFV parameter encodings (libjxl x64 scaling)", () => {
    const w = new JxlBitWriter();
    const f16 = (v: number) => w.writeBits(16, f16Bits(v));
    const dctParams = (bands: number[][]) => {
      w.writeBits(4, bands[0].length - 1);
      for (const b of bands) for (const v of b) f16(v);
    };
    const bands = [
      [32, -0.5, -1],
      [8, 0.25, -2],
      [4, 0, 1],
    ];
    w.writeBits(3, 6); // DCT on table 4 (16x16)
    dctParams(bands);
    w.writeBits(3, 1); // identity on table 1
    for (let c = 0; c < 9; c++) f16(c + 1);
    w.writeBits(3, 2); // DCT2 on table 2
    for (let c = 0; c < 18; c++) f16(c + 2);
    w.writeBits(3, 3); // DCT4 on table 3
    for (let c = 0; c < 6; c++) f16(1 + c / 4);
    dctParams(bands);
    w.writeBits(3, 4); // DCT4x8 on table 9
    for (let c = 0; c < 3; c++) f16(2);
    dctParams(bands);
    w.writeBits(3, 5); // AFV on table 10
    for (let c = 0; c < 27; c++) f16([2, 2, 1, 1, 1, 4, 0, 0, -0.25][c % 9]);
    dctParams(bands);
    dctParams(bands);
    w.writeBits(3, 0); // library default on table 5
    const br = read(w);
    const scaled = bands.map((b) => [b[0] * 64, ...b.slice(1)]);
    expect(readQuantEncoding(br, 4, lfg, 1)).toEqual({
      mode: "dct",
      dctParams: scaled,
    });
    expect(readQuantEncoding(br, 1, lfg, 1)).toEqual({
      mode: "identity",
      params: [
        [64, 128, 192],
        [256, 320, 384],
        [448, 512, 576],
      ],
    });
    const dct2 = readQuantEncoding(br, 2, lfg, 1);
    expect(dct2.mode === "dct2" && dct2.params[1]).toEqual(
      [8, 9, 10, 11, 12, 13].map((v) => v * 64),
    );
    expect(readQuantEncoding(br, 3, lfg, 1)).toEqual({
      mode: "dct4",
      params: [
        [1, 1.25],
        [1.5, 1.75],
        [2, 2.25],
      ],
      dctParams: scaled,
    });
    expect(readQuantEncoding(br, 9, lfg, 1)).toEqual({
      mode: "dct4x8",
      params: [[2], [2], [2]],
      dctParams: scaled,
    });
    const afv = readQuantEncoding(br, 10, lfg, 1);
    expect(afv.mode === "afv" && afv.params[0]).toEqual([
      128, 128, 64, 64, 64, 256, 0, 0, -0.25,
    ]);
    expect(readQuantEncoding(br, 5, lfg, 1)).toBe(
      JXL_DEFAULT_QUANT_ENCODINGS[5],
    );
    // The decoded DCT encoding yields valid matrices whose DC multiplier is 1 / band0.
    expect(
      computeDequantMatrix(4, { mode: "dct", dctParams: scaled })[0][0],
    ).toBeCloseTo(1 / 2048, 9);
  });

  it("rejects 8x8-only modes on larger tables", () => {
    const w = new JxlBitWriter();
    w.writeBits(3, 1);
    expect(() => readQuantEncoding(read(w), 4, lfg, 1)).toThrow(
      /quant table mode/,
    );
  });

  it("applies coefficient-order permutations to the natural order (LLF skipped)", () => {
    // Order 0 (DCT8), channel X: swap natural positions 1 and 2, i.e. Lehmer [_, 1, 0]; Y and B: identity.
    // Prefix entropy stream of (context, symbol): (7,2), (0,1), (1,0), (7,0), (7,0).
    const stream = new Uint8Array([
      142, 104, 172, 159, 4, 9, 18, 36, 72, 144, 32, 65, 34, 0, 67, 228, 128,
      107, 0,
    ]);
    const orders = readCoeffOrders(new JxlBitReader(stream), 1);
    const nat = naturalCoeffOrder(0);
    const x = orders[0][0];
    expect([x[2], x[3]]).toEqual([nat[4], nat[5]]);
    expect([x[4], x[5]]).toEqual([nat[2], nat[3]]);
    expect(Array.from(x.subarray(6))).toEqual(Array.from(nat.subarray(6)));
    expect(orders[0][1]).toEqual(nat);
    expect(orders[3][2]).toBe(naturalCoeffOrder(3));
  });
});

// A 16x16 RGB ramp encoded with libjxl, distance 1, one 16x16 transform.
function ramp() {
  const br = new JxlBitReader(
    Buffer.from(
      "/wpDBgATiAIAbAG1nyAAABUqo4wbvJzr+fJDh8W0jesMbbVtYQljs70wSEg4Am9+yaTm8ZS6cNNQlo7l1YFuYmJwLwRAJYkkRJ54n6QLKNa/x+N93enebxO6kFSAAMjOTHWTk6gE",
      "base64",
    ),
  );
  const h = readImageHeader(br);
  br.zeroPadToByte();
  const fh = readFrameHeader(br, h);
  const dims = frameDimensions(fh);
  readToc(br, fh);
  const lfg = readLfGlobal(br, h, fh, dims);
  return { br, h, fh, dims, lfg };
}

// Prefix-coded test streams from hdrify's writeEntropyStream. Modular
// streams use one zero-predictor leaf and a single residual histogram.
function bits(hex: string, prefixBits = 0, prefix = 0) {
  const w = new JxlBitWriter();
  w.writeBits(prefixBits, prefix);
  for (const b of Buffer.from(hex, "hex")) w.writeBits(8, b);
  return read(w);
}
const zeros = "e288c626418204091224004900";
const ones = "e288c62641820409122400490c21";

describe("VarDCT block decoding", () => {
  it("reconstructs the padded coefficient grid and XYB corners of a single-group ramp", () => {
    const { br, h, fh, dims, lfg } = ramp();
    const img = createVardctImage(fh, dims);
    readLfCoeffs(br, img, lfg, dims, 0);
    readHfMetadata(br, img, lfg, dims, 0);
    expect([...img.strategy]).toEqual([4, 254, 254, 254]);
    expect([...img.qf]).toEqual([7, 7, 7, 7]);
    const hf = readHfGlobal(br, fh, dims, lfg);
    readPassGroup(br, img, lfg, hf, fh, dims, 0, 0);
    expect(br.bitPosition).toBe(813);
    const out = reconstructVardct(img, lfg, hf, h, fh, dims);
    expect(out.sigma).toHaveLength(4);
    expect(out.planes[1][0]).toBeCloseTo(0.05666546, 6);
    expect(out.planes[1][255]).toBeCloseTo(0.7610178, 6);
    fh.useLfFrame = true;
    expect(() => reconstructVardct(img, lfg, hf, h, fh, dims)).toThrow(
      /missing LF/,
    );
    const lf = { planes: img.lf, width: 2 };
    expect(reconstructVardct(img, lfg, hf, h, fh, dims, lf)).toEqual(out);
  });
  it("checks padded plane extents before allocation", () => {
    const { fh, dims } = ramp();
    for (const [xsizeBlocks, ysizeBlocks] of [
      [1 << 18, 1],
      [1, 1 << 18],
      [513, 513],
    ]) {
      expect(() =>
        createVardctImage(fh, { ...dims, xsizeBlocks, ysizeBlocks }),
      ).toThrow(/oversized/);
    }
  });
  it("checks raw quantization tables and DCT parameters", () => {
    const { lfg } = ramp();
    const raw = (hex: string, den: number) =>
      readQuantEncoding(bits(hex, 19, 7 + (f16Bits(den) << 3)), 0, lfg, 1);
    expect(() => raw(ones, 0)).toThrow(/denominator/);
    expect(() => raw(zeros, 1)).toThrow(/raw quant table/);
    expect(raw(ones, 1)).toEqual({
      mode: "raw",
      denominator: 1,
      table: Array(3).fill(new Int32Array(64).fill(1)),
    });
    expect(() => readQuantEncoding(bits("06000000000000"), 0, lfg, 1)).toThrow(
      /DCT quant params/,
    );
    expect(
      readDequantMatrices(bits("00000000000000"), lfg, 1).matrices,
    ).toHaveLength(17);
  });
  it("validates strategy indices, sharpness, coverage and chroma alignment", () => {
    const { fh, dims, lfg } = ramp();
    const parse = (hex: string, width = 8, height = 8, sub = false) => {
      fh.width = width;
      fh.height = height;
      if (sub) fh.jpegUpsampling = [0, 1, 0];
      const d = frameDimensions(fh);
      const img = createVardctImage(fh, d);
      readHfMetadata(
        bits(hex, Math.ceil(Math.log2(d.xsizeBlocks * d.ysizeBlocks))),
        img,
        lfg,
        d,
        0,
      );
    };
    expect(() => parse("e288c626418204091224004924e000389120")).toThrow(
      /sharpness/,
    );
    expect(() => parse("e288c626418204091224004924e30038536800")).toThrow(
      /invalid AC strategy/,
    );
    expect(() => parse(zeros, dims.width, dims.height)).toThrow(
      /corrupted AC metadata/,
    );
    const dct16 = "e288c62641820409122400491c70009c4400";
    expect(() => parse(dct16)).toThrow(/placement/);
    expect(() => parse(dct16, 16, 16, true)).toThrow(/subsampling/);
  });
  it("rejects overlapping transforms even when each fits within the group", () => {
    const { fh, dims, lfg } = ramp();
    const img = createVardctImage(fh, dims);
    // A unit block, then vertical and horizontal pairs that share (1,1).
    const metadata = bits("e288c62641820409122400491cb3c198fc080d00", 2, 2);
    expect(() => readHfMetadata(metadata, img, lfg, dims, 0)).toThrow(
      /overlapping varblocks/,
    );
  });
  it("interpolates chroma on each axis with mirrored edges", () => {
    const row = new Float32Array([0, 4, 8]);
    for (const horizontal of [true, false])
      expect([
        ...upsampleChroma2x(
          row,
          horizontal ? 3 : 1,
          horizontal ? 1 : 3,
          horizontal,
        ),
      ]).toEqual([0, 1, 3, 5, 7, 8]);
  });
});

// One prefix histogram shared by 495 contexts. The header selects default
// quantization matrices and natural coefficient orders.
function fourBlocks(
  symbols: string,
  sampling: [number, number, number] = [0, 0, 0],
) {
  const { fh, h, lfg } = ramp();
  fh.width = 13;
  fh.height = 15;
  fh.jpegUpsampling = sampling;
  fh.restorationFilter.epfIters = 0;
  const dims = frameDimensions(fh);
  const img = createVardctImage(fh, dims);
  lfg.blockCtx = {
    ...defaultCtx,
    numClusters: 1,
    numLfCtx: 2,
    lfThresholds: [new Int32Array([0]), new Int32Array(), new Int32Array()],
    ctxMap: new Uint8Array(78),
  };
  readLfCoeffs(bits(ones, 2), img, lfg, dims, 0);
  readHfMetadata(bits(zeros, 2, 3), img, lfg, dims, 0);
  const br = bits(symbols, 3, 5);
  const hf = readHfGlobal(br, fh, dims, lfg);
  const pass = () => readPassGroup(br, img, lfg, hf, fh, dims, 0, 0);
  return {
    hf,
    pass,
    img,
    fh,
    render: () => reconstructVardct(img, lfg, hf, h, fh, dims),
  };
}

it("maps subsampled LF contexts and crops both upsampled axes to odd dimensions", () => {
  const { img, pass, render } = fourBlocks("924488", [0, 1, 0]); // Every block has one AC coefficient of -1.
  expect([...img.lfIdx]).toEqual([1, 1, 1, 1]);
  pass();
  expect(img.coeffs.map((p) => p.filter((x) => x === -1).length)).toEqual([
    1, 4, 1,
  ]);
  const out = render();
  expect(out.sigma).toBeUndefined();
  for (const p of out.planes) {
    expect(p).toHaveLength(13 * 15);
    expect(p.every(Number.isFinite)).toBe(true);
  }
});

it("reconstructs constant planes when every AC count is zero", () => {
  const { img, pass, render, fh } = fourBlocks("9204");
  fh.skipAdaptiveLfSmoothing = true;
  pass();
  const out = render();
  out.planes.forEach((p, c) =>
    expect(p.every((x) => x === img.lf[c][0])).toBe(true),
  );
});

it("rejects an undefined preset, excessive counts and missing nonzeros", () => {
  const preset = fourBlocks("928401");
  preset.hf.numHfPresets = 3;
  expect(preset.pass).toThrow(/preset/);
  expect(fourBlocks("9244c2c000").pass).toThrow(/non-zero count/);
  expect(fourBlocks("9244e000000000080000000000000000").pass).toThrow(
    /coefficients/,
  );
});
