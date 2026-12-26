// Adapted from hdrify v2.2.0, jxlFrameHeader.test.ts (MIT, © 2025 Ben Houston).
// See packages/assets/LICENSE.
import { describe, expect, it } from "vitest";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import { JxlBitWriter } from "./jxl-bit-writer.js";

import {
  defaultRestorationFilter,
  frameDimensions,
  groupRect,
  type JxlFrameHeader,
  lfGroupRect,
  readFrameHeader,
  readToc,
  tocEntryCount,
} from "../src/jxl-frame-header.js";
import {
  type JxlImageHeader,
  readImageHeader,
} from "../src/jxl-image-header.js";

const BASE = readImageHeader(
  new JxlBitReader(Buffer.from("ff0acb4140712108000100f92f9b0e30", "hex")),
);
const image = (o: Partial<JxlImageHeader> = {}): JxlImageHeader => ({
  ...BASE,
  ...o,
});
const ALPHA = {
  type: "alpha" as const,
  bitDepth: BASE.bitDepth,
  dimShift: 0,
  name: "",
  alphaAssociated: false,
};
const CROP = [
  { bits: 8 },
  { bits: 11, offset: 256 },
  { bits: 14, offset: 2304 },
  { bits: 30, offset: 18688 },
] as const;
const NAME = [
  0,
  { bits: 4 },
  { bits: 5, offset: 16 },
  { bits: 10, offset: 48 },
] as const;
const BLEND = [0, 1, 2, { bits: 2, offset: 3 }] as const;
const U1248 = [1, 2, 4, 8] as const;
const F16_HALF = 0x3800;
const F16_ONE = 0x3c00;
const F16_TWO = 0x4000;

function frame(
  img: JxlImageHeader,
  body: (w: JxlBitWriter) => void,
): JxlFrameHeader {
  const w = new JxlBitWriter();
  body(w);
  return readFrameHeader(new JxlBitReader(w.finish()), img);
}

describe("readFrameHeader (synthetic)", () => {
  it("all_default frame", () => {
    const fh = frame(image({ xybEncoded: true }), (w) => w.writeBool(true));
    expect(fh).toMatchObject({
      frameType: "regular",
      encoding: "vardct",
      upsampling: 1,
      groupSizeShift: 1,
      xQmScale: 3,
      bQmScale: 2,
      isLast: true,
      width: 96,
      height: 48,
    });
    expect(fh.restorationFilter).toEqual(defaultRestorationFilter());
    expect(tocEntryCount(fh)).toBe(1);
  });

  it("reads a cropped, blended, animated, non-last modular frame with every optional field", () => {
    const img = image({
      extraChannels: [ALPHA, { ...ALPHA, dimShift: 1 }],
      animation: {
        tpsNumerator: 100,
        tpsDenominator: 1,
        numLoops: 0,
        haveTimecodes: true,
      },
    });
    const fh = frame(img, (w) => {
      w.writeBool(false);
      w.writeBits(2, 0); // regular
      w.writeBool(true); // modular
      w.writeU64(0x1 | 0x2 | 0x10 | 0x80);
      w.writeBool(true); // do_YCbCr
      for (const m of [1, 0, 2]) w.writeBits(2, m);
      w.writeU32(2, ...U1248); // upsampling
      w.writeU32(2, ...U1248); // ec 0: 2
      w.writeU32(4, ...U1248); // ec 1: 4 << dim_shift 1 = 8
      w.writeBits(2, 3); // group_size_shift
      w.writeU32(2, 1, 2, 3, { bits: 3, offset: 4 }); // 2 passes
      w.writeU32(1, 0, 1, 2, { bits: 1, offset: 3 }); // 1 downsample
      w.writeBits(2, 2);
      w.writeU32(4, ...U1248);
      w.writeU32(0, 0, 1, 2, { bits: 3 });
      w.writeBool(true); // crop
      w.writeU32(5, ...CROP); // x0 = UnpackSigned(5) = -3
      w.writeU32(300, ...CROP); // y0 = 150
      w.writeU32(20000, ...CROP);
      w.writeU32(10, ...CROP);
      w.writeU32(2, ...BLEND); // color: blend, alpha 1, clamp, source 3
      w.writeU32(1, 0, 1, 2, { bits: 3, offset: 3 });
      w.writeBool(true);
      w.writeBits(2, 3);
      w.writeU32(4, ...BLEND); // ec0: mul (clamp read), source 1
      w.writeBool(false);
      w.writeBits(2, 1);
      w.writeU32(0, ...BLEND); // ec1: replace; partial frame -> source read
      w.writeBits(2, 2);
      w.writeU32(77, 0, 1, { bits: 8 }, { bits: 32 }); // duration
      w.writeBits(32, 0xdeadbeef); // timecode
      w.writeBool(false); // is_last
      w.writeBits(2, 3); // save_as_reference; save_before_ct not coded (blended frame)
      w.writeU32(2, ...NAME);
      w.writeBits(8, 0x68);
      w.writeBits(8, 0x69);
      w.writeBool(false); // restoration filter: custom gab, epf 3, custom weights + sigma (modular)
      w.writeBool(true);
      w.writeBool(true);
      for (let i = 0; i < 6; i++) w.writeBits(16, F16_HALF);
      w.writeBits(2, 3);
      w.writeBool(true);
      for (let i = 0; i < 5; i++) w.writeBits(16, F16_ONE);
      w.writeBool(true);
      for (let i = 0; i < 3; i++) w.writeBits(16, F16_TWO);
      w.writeBits(16, 0x4400); // sigma for modular = 4
      w.writeU64(0); // restoration filter extensions
      w.writeU64(1); // frame extensions: one, 3 bits long
      w.writeU64(3);
      w.writeBits(3, 7);
    });
    expect(fh).toMatchObject({
      encoding: "modular",
      noise: true,
      patches: true,
      splines: true,
      useLfFrame: false,
      skipAdaptiveLfSmoothing: true,
      doYCbCr: true,
      jpegUpsampling: [1, 0, 2],
      upsampling: 2,
      ecUpsampling: [2, 4],
      groupSizeShift: 3,
      xQmScale: 2,
      passes: {
        numPasses: 2,
        numDs: 1,
        shift: [2, 0],
        downsample: [4],
        lastPass: [0],
      },
      haveCrop: true,
      x0: -3,
      y0: 150,
      width: 20000,
      height: 10,
      blendingInfo: { mode: "blend", alphaChannel: 1, clamp: true, source: 3 },
      ecBlendingInfo: [
        { mode: "mul", alphaChannel: 0, clamp: false, source: 1 },
        { mode: "replace", alphaChannel: 0, clamp: false, source: 2 },
      ],
      duration: 77,
      timecode: 0xdeadbeef,
      isLast: false,
      saveAsReference: 3,
      saveBeforeCt: false,
      name: "hi",
    });
    const rf = fh.restorationFilter;
    expect(rf.gabWeights).toEqual(Array.from({ length: 6 }, () => 0.5));
    expect(rf).toMatchObject({
      epfIters: 3,
      epfSharpCustom: false,
      epfChannelScale: [1, 1, 1],
      epfPass1Zeroflush: 1,
      epfPass2Zeroflush: 1,
    });
    expect(rf).toMatchObject({
      epfQuantMul: 0.46,
      epfPass0SigmaScale: 2,
      epfPass2SigmaScale: 2,
      epfBorderSadMul: 2,
      epfSigmaForModular: 4,
    });

    const d = frameDimensions(fh);
    expect(d).toMatchObject({
      width: 10000,
      height: 5,
      maxHShift: 1,
      maxVShift: 1,
      groupDim: 1024,
      xsizeBlocks: 1250,
      ysizeBlocks: 2,
    });
    expect(d).toMatchObject({ numGroups: 10, numLfGroups: 2 });
    expect(tocEntryCount(fh)).toBe(2 + 2 + 10 * 2);
  });

  it("reads a reference-only frame, an LF frame, and VarDCT-only fields", () => {
    const xyb = image({ xybEncoded: true });
    const ref = frame(xyb, (w) => {
      w.writeBool(false);
      w.writeBits(2, 2); // reference only
      w.writeBool(false); // vardct
      w.writeU64(0);
      w.writeU32(1, ...U1248);
      w.writeBits(3, 5);
      w.writeBits(3, 6);
      w.writeBool(false); // no crop
      w.writeBits(2, 1); // save_as_reference (is_last is implicitly false)
      w.writeBool(false); // save_before_ct
      w.writeU32(0, ...NAME);
      w.writeBool(false); // restoration filter: gab off, epf 1 with custom sharpness and sigma
      w.writeBool(false);
      w.writeBits(2, 1);
      w.writeBool(true);
      for (let i = 0; i < 8; i++) w.writeBits(16, F16_ONE);
      w.writeBool(false);
      w.writeBool(true);
      for (let i = 0; i < 4; i++) w.writeBits(16, F16_HALF);
      w.writeU64(0);
      w.writeU64(0);
    });
    expect(ref).toMatchObject({
      frameType: "referenceOnly",
      isLast: false,
      saveAsReference: 1,
      saveBeforeCt: false,
      xQmScale: 5,
      bQmScale: 6,
    });
    expect(ref.passes.numPasses).toBe(1);
    expect(ref.restorationFilter).toMatchObject({
      gab: false,
      epfIters: 1,
      epfSharpLut: Array.from({ length: 8 }, () => 1),
      epfQuantMul: 0.5,
      epfBorderSadMul: 0.5,
    });

    const lf = frame(xyb, (w) => {
      w.writeBool(false);
      w.writeBits(2, 1); // LF
      w.writeBool(true); // modular
      w.writeU64(0);
      w.writeU32(1, ...U1248);
      w.writeBits(2, 1);
      w.writeU32(1, 1, 2, 3, { bits: 3, offset: 4 });
      w.writeU32(2, 1, 2, 3, 4); // lf_level 2
      w.writeU32(0, ...NAME);
      w.writeBool(true);
      w.writeU64(0);
    });
    expect(lf).toMatchObject({
      frameType: "lf",
      lfLevel: 2,
      isLast: false,
      saveBeforeCt: true,
      saveAsReference: 0,
    });
    expect(frameDimensions(lf)).toMatchObject({ width: 2, height: 1 }); // ceil(96/64), ceil(48/64)
  });

  it("rejects invalid values", () => {
    const img = image({ extraChannels: [ALPHA] });
    const prefix = (w: JxlBitWriter) => {
      w.writeBool(false);
      w.writeBits(2, 0);
      w.writeBool(true);
      w.writeU64(0);
      w.writeBool(false); // do_YCbCr
    };
    expect(() =>
      frame(img, (w) => {
        prefix(w);
        w.writeU32(4, ...U1248);
        w.writeU32(2, ...U1248); // ec upsampling < color upsampling
      }),
    ).toThrow(/extra channel upsampling/);
    expect(() =>
      frame(img, (w) => {
        prefix(w);
        w.writeU32(1, ...U1248);
        w.writeU32(1, ...U1248);
        w.writeBits(2, 1);
        w.writeU32(1, 1, 2, 3, { bits: 3, offset: 4 });
        w.writeBool(true); // crop of zero width
        w.writeU32(0, ...CROP);
        w.writeU32(0, ...CROP);
        w.writeU32(0, ...CROP);
        w.writeU32(5, ...CROP);
      }),
    ).toThrow(/zero-sized/);
  });
});

describe("readToc (synthetic)", () => {
  const tocDist = [
    { bits: 10 },
    { bits: 14, offset: 1024 },
    { bits: 22, offset: 17408 },
    { bits: 30, offset: 4211712 },
  ] as const;

  it("reads a multi-entry TOC with every size distribution and computes offsets", () => {
    const fh = frame(image({ width: 300, height: 150 }), (w) =>
      w.writeBool(true),
    );
    expect(tocEntryCount(fh)).toBe(2 + 1 + 2); // 256px VarDCT groups: 2x1
    const sizes = [5, 1024, 17408, 4211712, 0];
    const w = new JxlBitWriter();
    w.writeBits(3, 0b101); // unrelated bits: the TOC starts mid-byte
    w.writeBool(false); // not permuted
    w.zeroPadToByte();
    for (const s of sizes) w.writeU32(s, ...tocDist);
    const br = new JxlBitReader(w.finish());
    br.readBits(3);
    const toc = readToc(br, fh);
    expect(toc).toEqual({ sizes, offsets: [0, 5, 1029, 18437, 4230149] });
    expect(br.bitPosition % 8).toBe(0);
  });

  it("rejects non-zero padding", () => {
    const fh = frame(image(), (w) => w.writeBool(true));
    const w = new JxlBitWriter();
    w.writeBool(false);
    w.writeBits(7, 1);
    w.writeBits(16, 0);
    expect(() => readToc(new JxlBitReader(w.finish()), fh)).toThrow(/padding/);
  });
});

it("tiles regular and low-frequency group boundaries", () => {
  const fh = frame(image({ width: 2051, height: 301, xybEncoded: true }), (w) =>
    w.writeBool(true),
  );
  const d = frameDimensions(fh);
  expect(tocEntryCount(fh)).toBe(22);
  expect(groupRect(d, 17)).toMatchObject({ width: 3, height: 45 });
  expect(lfGroupRect(d, 1)).toMatchObject({ width: 3, height: 301 });
});

// Header and table of contents from hdrify's vardct_progressive.jxl.
it("reads the permuted section offsets of a progressive frame", () => {
  const reader = new JxlBitReader(
    Buffer.from("ff0acb414271210a2818014009001c0300000000000000", "hex"),
  );
  const frameHeader = readFrameHeader(reader, readImageHeader(reader));
  expect(readToc(reader, frameHeader)).toEqual({
    permutation: [0, 1, 2, 3, 4, 5],
    sizes: [199, 0, 0, 0, 0, 0],
    offsets: [0, 199, 199, 199, 199, 199],
  });
  expect(reader.bitPosition).toBe(reader.bitLength);
});

describe("conditional frame fields", () => {
  const regular = image({ xybEncoded: false, extraChannels: [] });
  function prefix(w: JxlBitWriter, modular = false, kind = 0) {
    w.writeBool(false);
    w.writeBits(2, kind);
    w.writeBool(modular);
    w.writeU64(0);
    w.writeBool(false); // no YCbCr
    w.writeU32(1, ...U1248);
    if (modular) w.writeBits(2, 1);
  }

  it("uses the preview size and requires regular preview frames", () => {
    const preview = { width: 24, height: 12 };
    const img = image({ preview });
    const read = (byte: number) =>
      readFrameHeader(new JxlBitReader(Uint8Array.of(byte)), img, true);
    expect(read(1)).toMatchObject(preview);
    expect(() => read(2)).toThrow(/preview must be a regular frame/);
  });

  it("omits upsampling and chroma fields when reusing an LF frame", () => {
    const header = frame(regular, (w) => {
      w.writeBool(false);
      w.writeBits(2, 3); // skip progressive
      w.writeBool(false);
      w.writeU64(0x20);
      w.writeBool(true); // do YCbCr
      w.writeU32(1, 1, 2, 3, { bits: 3, offset: 4 });
      w.writeBool(false); // no crop
      w.writeU32(0, ...BLEND);
      w.writeBool(true); // last
      w.writeU32(0, ...NAME);
      w.writeBool(false); // custom restoration
      w.writeBool(true); // Gaborish
      w.writeBool(false); // standard weights
      w.writeBits(2, 0); // no EPF
      w.writeU64(0);
      w.writeU64(0);
    });
    expect(header).toMatchObject({
      frameType: "skipProgressive",
      useLfFrame: true,
      doYCbCr: true,
      jpegUpsampling: [0, 0, 0],
      upsampling: 1,
      isLast: true,
      restorationFilter: { gabCustom: false, epfIters: 0 },
    });
  });

  it("reads a reference-only crop without an origin or blend fields", () => {
    const header = frame(regular, (w) => {
      prefix(w, false, 2);
      w.writeBool(true);
      w.writeU32(13, ...CROP);
      w.writeU32(17, ...CROP);
      w.writeBits(2, 2);
      w.writeBool(true);
      w.writeU32(0, ...NAME);
      w.writeBool(true);
      w.writeU64(0);
    });
    expect(header).toMatchObject({
      width: 13,
      height: 17,
      x0: 0,
      y0: 0,
      saveAsReference: 2,
      saveBeforeCt: true,
    });
  });

  it("allows a full replacement to save before color transform without a timecode", () => {
    const img = image({
      ...regular,
      animation: {
        tpsNumerator: 30,
        tpsDenominator: 1,
        numLoops: 1,
        haveTimecodes: false,
      },
    });
    const header = frame(img, (w) => {
      prefix(w);
      w.writeU32(1, 1, 2, 3, { bits: 3, offset: 4 });
      w.writeBool(true);
      for (const field of [0, 0, img.width, img.height])
        w.writeU32(field, ...CROP);
      w.writeU32(0, ...BLEND);
      w.writeU32(1, 0, 1, { bits: 8 }, { bits: 32 });
      w.writeBool(false);
      w.writeBits(2, 1);
      w.writeBool(true);
      w.writeU32(0, ...NAME);
      w.writeBool(true);
      w.writeU64(0);
    });
    expect(header).toMatchObject({
      duration: 1,
      timecode: 0,
      saveBeforeCt: true,
      saveAsReference: 1,
      blendingInfo: { source: 0 },
    });
  });

  it("rejects undefined blend modes and out-of-range alpha references", () => {
    const img = image({ ...regular, extraChannels: [ALPHA] });
    for (const mode of [5, 3]) {
      expect(() =>
        frame(img, (w) => {
          prefix(w);
          w.writeU32(1, ...U1248);
          w.writeU32(1, 1, 2, 3, { bits: 3, offset: 4 });
          w.writeBool(false);
          w.writeU32(mode, ...BLEND);
          w.writeU32(1, 0, 1, 2, { bits: 3, offset: 3 });
        }),
      ).toThrow(
        mode === 5 ? /invalid blend mode/ : /invalid blending alpha channel/,
      );
    }
  });

  it("checks downsample counts, ordering and pass indices", () => {
    function passes(scales: number[], ends: number[]) {
      return frame(regular, (w) => {
        prefix(w);
        w.writeU32(2, 1, 2, 3, { bits: 3, offset: 4 });
        w.writeU32(scales.length, 0, 1, 2, { bits: 1, offset: 3 });
        w.writeBits(2, 1);
        for (const scale of scales) w.writeU32(scale, ...U1248);
        for (const end of ends) w.writeU32(end, 0, 1, 2, { bits: 3 });
        w.writeBool(false);
        w.writeU32(0, ...BLEND);
        w.writeBool(true);
        w.writeU32(0, ...NAME);
        w.writeBool(true);
        w.writeU64(0);
      });
    }
    expect(passes([4, 2], [0, 1]).passes.lastPass).toEqual([0, 1]);
    expect(() => passes([8, 4, 2], [0, 1, 2])).toThrow(/num_ds/);
    expect(() => passes([2, 4], [0, 1])).toThrow(/invalid pass downsampling/);
    expect(() => passes([4, 2], [1, 1])).toThrow(/invalid pass downsampling/);
    expect(() => passes([4], [2])).toThrow(/last_pass/);
  });

  it("requires nondegenerate Gaborish weights and a positive modular EPF sigma", () => {
    function filtered(modular: boolean, gab: boolean) {
      return frame(regular, (w) => {
        prefix(w, modular);
        w.writeU32(1, 1, 2, 3, { bits: 3, offset: 4 });
        w.writeBool(false);
        w.writeU32(0, ...BLEND);
        w.writeBool(true);
        w.writeU32(0, ...NAME);
        w.writeBool(false);
        w.writeBool(gab);
        if (gab) {
          w.writeBool(true);
          // -0.25 + 0 gives zero normalization weight.
          for (const f of [0xb400, 0, 0, 0, 0, 0]) w.writeBits(16, f);
        }
        w.writeBits(2, 1);
        if (!modular) w.writeBool(false); // default sharpness
        w.writeBool(false); // default EPF weights
        w.writeBool(false); // default sigma scales
        if (modular) w.writeBits(16, 0);
        w.writeU64(0);
        w.writeU64(0);
      });
    }
    expect(filtered(false, false).restorationFilter.epfSharpCustom).toBe(false);
    expect(() => filtered(false, true)).toThrow(/degenerate Gaborish/);
    expect(() => filtered(true, false)).toThrow(/sigma for modular too small/);
  });

  it("rejects excessive TOC counts before consuming the table", () => {
    const large = frame(image({ width: 65536, height: 65536 }), (w) =>
      w.writeBool(true),
    );
    const reader = new JxlBitReader(new Uint8Array(0));
    expect(() => readToc(reader, large)).toThrow(/too many TOC entries/);
    expect(reader.bitPosition).toBe(0);
  });
});
