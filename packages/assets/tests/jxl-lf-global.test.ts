// Adapted from hdrify packages/hdrify/src/jxl/jxlLfGlobal.test.ts at 1c26f195.
// Copyright (c) 2025 Ben Houston. SPDX-License-Identifier: MIT
import {
  frameDimensions,
  readFrameHeader,
  readToc,
} from "../src/jxl-frame-header.js";
import { readImageHeader } from "../src/jxl-image-header.js";

import { describe, expect, it } from "vitest";
import { applyInverseTransforms } from "../src/jxl-modular.js";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import { JxlBitWriter } from "./jxl-bit-writer.js";
import {
  JXL_DEFAULT_BLOCK_CTX_MAP,
  readHfBlockContext,
  readLfChannelCorrelation,
  readQuantizer,
  readLfGlobal,
} from "../src/jxl-lf-global.js";

const read = (w: JxlBitWriter) => new JxlBitReader(w.finish());
const U4 = [
  { bits: 4 },
  { bits: 8, offset: 16 },
  { bits: 16, offset: 272 },
  { bits: 32, offset: 65808 },
] as const;

/** Exact half-float bits for small dyadic values. */
function f16Bits(v: number): number {
  if (v === 0) return 0;
  const sign = v < 0 ? 0x8000 : 0;
  const a = Math.abs(v);
  const e = Math.floor(Math.log2(a));
  return sign | ((e + 15) << 10) | Math.round((a / 2 ** e - 1) * 1024);
}

describe("jxlLfGlobal bundles", () => {
  it("reads Quantizer global_scale / quant_lf (all U32 distributions)", () => {
    const w = new JxlBitWriter();
    w.writeU32(
      3000,
      { bits: 11, offset: 1 },
      { bits: 11, offset: 2049 },
      { bits: 12, offset: 4097 },
      { bits: 16, offset: 8193 },
    );
    w.writeU32(
      16,
      16,
      { bits: 5, offset: 1 },
      { bits: 8, offset: 1 },
      { bits: 16, offset: 1 },
    );
    w.writeU32(
      1,
      { bits: 11, offset: 1 },
      { bits: 11, offset: 2049 },
      { bits: 12, offset: 4097 },
      { bits: 16, offset: 8193 },
    );
    w.writeU32(
      200,
      16,
      { bits: 5, offset: 1 },
      { bits: 8, offset: 1 },
      { bits: 16, offset: 1 },
    );
    const br = read(w);
    expect(readQuantizer(br)).toEqual({ globalScale: 3000, quantLf: 16 });
    expect(readQuantizer(br)).toEqual({ globalScale: 1, quantLf: 200 });
  });

  it("uses the libjxl default block context map (15 clusters, 39 entries)", () => {
    const w = new JxlBitWriter();
    w.writeBool(true);
    const bc = readHfBlockContext(read(w));
    expect(bc.numClusters).toBe(15);
    expect(bc.numLfCtx).toBe(1);
    expect(Array.from(bc.ctxMap)).toEqual(
      Array.from(JXL_DEFAULT_BLOCK_CTX_MAP),
    );
    // ac_context.h kDefaultCtxMap rows: Y, X, B (13 orders each); X and B rows are identical.
    expect(Array.from(bc.ctxMap.subarray(0, 13))).toEqual([
      0, 1, 2, 2, 3, 3, 4, 5, 6, 6, 6, 6, 6,
    ]);
    expect(Array.from(bc.ctxMap.subarray(13, 26))).toEqual(
      Array.from(bc.ctxMap.subarray(26, 39)),
    );
  });

  it("reads custom LF / qf thresholds and a simple context map", () => {
    const w = new JxlBitWriter();
    w.writeBool(false);
    // X: 1 threshold (-3), Y: none, B: 2 thresholds (5, 300).
    w.writeBits(4, 1);
    w.writeU32(5, ...U4); // unpackSigned(5) = -3
    w.writeBits(4, 0);
    w.writeBits(4, 2);
    w.writeU32(10, ...U4);
    w.writeU32(600, ...U4);
    // qf: one threshold, coded 4 -> 5.
    w.writeBits(4, 1);
    w.writeU32(
      4,
      { bits: 2 },
      { bits: 3, offset: 4 },
      { bits: 5, offset: 12 },
      { bits: 8, offset: 44 },
    );
    // Context map for 39 * 6 * 2 contexts: simple, 1 bit per entry, alternating clusters.
    const n = 39 * 6 * 2;
    w.writeBits(1, 1);
    w.writeBits(2, 1);
    for (let i = 0; i < n; i++) w.writeBits(1, i & 1);
    const bc = readHfBlockContext(read(w));
    expect(Array.from(bc.lfThresholds[0])).toEqual([-3]);
    expect(Array.from(bc.lfThresholds[1])).toEqual([]);
    expect(Array.from(bc.lfThresholds[2])).toEqual([5, 300]);
    expect(Array.from(bc.qfThresholds)).toEqual([5]);
    expect(bc.numLfCtx).toBe(6);
    expect(bc.ctxMap.length).toBe(n);
    expect(bc.numClusters).toBe(2);
  });

  it("reads LfChannelCorrelation defaults and custom values", () => {
    const w = new JxlBitWriter();
    w.writeBool(true);
    w.writeBool(false);
    w.writeU32(256, 84, 256, { bits: 8, offset: 2 }, { bits: 16, offset: 258 });
    w.writeBits(16, f16Bits(-0.5));
    w.writeBits(16, f16Bits(0.75));
    w.writeBits(8, 100);
    w.writeBits(8, 140);
    const br = read(w);
    expect(readLfChannelCorrelation(br)).toEqual({
      colourFactor: 84,
      baseCorrelationX: 0,
      baseCorrelationB: 1,
      xFactorLf: 128,
      bFactorLf: 128,
    });
    expect(readLfChannelCorrelation(br)).toEqual({
      colourFactor: 256,
      baseCorrelationX: -0.5,
      baseCorrelationB: 0.75,
      xFactorLf: 100,
      bFactorLf: 140,
    });
  });
});

// Same two FFmpeg/libjxl RGB ramps as jxl-reference.test.ts.
const modular =
  "/wpDQCQIBAEAiAFLKDJ2sRW+FS6zCicREiSIEOGIRogoGEVAEYiByMiPZ+4rCRoIoLi8GONtBAACCAEEABpCGBhjAf//ITvw/7eVLwA63QBcIR3OpO8rEOxrdK3/a1MKV+U/e5j58VoeTQOyEQ==";
const varDct =
  "/wpDBgATiAIAbAG1nyAAABUqo4wbvJzr+fJDh8W0jesMbbVtYQljs70wSEg4Am9+yaTm8ZS6cNNQlo7l1YFuYmJwLwRAJYkkRJ54n6QLKNa/x+N93enebxO6kFSAAMjOTHWTk6gE";
it("reads global modular data and the VarDCT bundles from libjxl", () => {
  for (const file of [modular, varDct]) {
    const br = new JxlBitReader(Buffer.from(file, "base64"));
    const image = readImageHeader(br);
    const frame = readFrameHeader(br, image);
    readToc(br, frame);
    const lf = readLfGlobal(br, image, frame, frameDimensions(frame));
    expect(lf.nbColor).toBe(file === modular ? 3 : 0);
    applyInverseTransforms(lf.gmodular);
    expect(lf.gmodular.channels).toHaveLength(lf.nbColor);
    expect(!!lf.quantizer).toBe(file === varDct);
  }
});
it("reads custom LF scales with a gray frame and a subsampled extra channel", () => {
  const img = readImageHeader(new JxlBitReader(Buffer.from(modular, "base64")));
  img.colorEncoding.colorSpace = "gray";
  img.xybEncoded = false;
  img.extraChannels = [
    {
      type: "alpha",
      bitDepth: img.bitDepth,
      dimShift: 1,
      name: "",
      alphaAssociated: false,
    },
  ];
  const frame = readFrameHeader(new JxlBitReader(Uint8Array.of(1)), img);
  frame.encoding = "modular";
  frame.width = 1024;
  frame.height = 8;
  frame.ecUpsampling = [1];
  const w = new JxlBitWriter();
  w.writeBool(false);
  for (const scale of [1, 2, 3]) w.writeBits(16, f16Bits(scale));
  w.writeBool(false);
  w.writeBits(4, 2); // local tree, default predictor, no transforms
  const lf = readLfGlobal(read(w), img, frame, frameDimensions(frame));
  expect(lf.mLf).toEqual([1, 2, 3]);
  expect(lf.nbColor).toBe(1);
  expect(
    lf.gmodular.channels.map((c) => [c.width, c.height, c.hshift]),
  ).toEqual([
    [1024, 8, 0],
    [512, 4, 1],
  ]);
  expect(() =>
    readLfGlobal(
      new JxlBitReader(new Uint8Array(4)),
      img,
      frame,
      frameDimensions(frame),
    ),
  ).toThrow(/dequantization/);
});

it("reads patches, splines and noise before the VarDCT header", () => {
  // Prefix streams built by hdrify's JxlEncEntropyCode. One 2x2 replacement,
  // two splines from the feature fixture, eight noise strengths and a marker.
  const br = new JxlBitReader(
    Buffer.from(
      "90c20970f7c0ec3d28a72950a0408102050a142850088252801839e0c8a8231a9b02050a1428500869c290224184830380e2c80167d8b8610814c2cd91ff2f2a388733734b1e000000fc4200000070010000002300000000f1060000001c2001000012000000500000000000800004188080020cb800809502",
      "hex",
    ),
  );
  const image = readImageHeader(
    new JxlBitReader(Buffer.from(varDct, "base64")),
  );
  const frame = readFrameHeader(new JxlBitReader(Uint8Array.of(1)), image);
  Object.assign(frame, {
    width: 64,
    height: 48,
    patches: true,
    splines: true,
    noise: true,
  });
  const lf = readLfGlobal(br, image, frame, frameDimensions(frame));
  expect(lf.patches?.[0]).toMatchObject({ width: 2, height: 2, x: 2, y: 5 });
  expect(lf.splines?.startingPoints).toEqual([
    [12, 14],
    [42, 34],
  ]);
  expect(lf.noise?.[7]).toBe(7 / 16);
  expect(lf.quantizer).toEqual({ globalScale: 1, quantLf: 16 });
  expect(br.readBits(8)).toBe(0xa5);
});

it("rejects excess context combinations and more than 16 HF clusters", () => {
  const w = new JxlBitWriter();
  w.writeBool(false);
  for (let c = 0; c < 3; c++) {
    w.writeBits(4, 4);
    for (let i = 0; i < 4; i++) w.writeU32(i, ...U4);
  }
  w.writeBits(4, 0);
  expect(() => readHfBlockContext(read(w))).toThrow(/invalid HF block context/);
  // 39 entries cycling through 17 clusters in a prefix-coded map.
  const br = new JxlBitReader(
    Buffer.from(
      "000090420280e3c0000012cbfb6a1e593d7b002496f7d53cb27af600482c",
      "hex",
    ),
  );
  expect(() => readHfBlockContext(br)).toThrow(/clusters/);
});
