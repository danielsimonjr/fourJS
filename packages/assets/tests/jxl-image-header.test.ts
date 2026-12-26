// Adapted from hdrify v2.2.0, jxlImageHeader.test.ts (MIT, © 2025 Ben Houston).
// See packages/assets/LICENSE.
import { describe, expect, it } from "vitest";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import { JxlBitWriter } from "./jxl-bit-writer.js";
import { jxlCodestream } from "../src/jxl-container.js";
import {
  DEFAULT_UPSAMPLING2_WEIGHTS,
  DEFAULT_UPSAMPLING8_WEIGHTS,
  defaultOpsinInverseMatrix,
  describeColorEncoding,
  type JxlImageHeader,
  numColorChannels,
  readImageHeader,
  readIccProfile,
  iccContext,
  readBitDepth,
  unpredictIcc,
} from "../src/jxl-image-header.js";

// hdrify v2.2.0 assets/jxl/icc_rec2020_pq.jxl and its reference profile.
describe("ICC profile", () => {
  it("reconstructs the embedded profile byte-exactly", () => {
    const hdr = readImageHeader(
      new JxlBitReader(
        jxlCodestream(
          Buffer.from(
            "AAAADEpYTCANCocKAAAAFGZ0eXBqeGwgAAAAAGp4bCAAAAClanhscAAAAAD/CsFBCPcJEg6QyQ33KvL+Oyq08LPkTlHoVcGiEpb7c30ejUajT2fBn2spgIUAwLtgxwEAAAAABwAAAAAAAAAgZSoAxzBuJgOfM0fKEYG8FbG4de5CiNgMvbXAx2pZUhDzEqitT2qv1YFOt3ngihmTyntimow/hTLKBgApUwEAgGMYN5MFPufImzdn2JQLksTNuG7ByoUb1wIAAABlYnJvYkV4aWYbXAAABIK2+ZAskezYsySrJ2zAgXM44Po0qA0bY/gERz/Q14W+Ls//fm9ne1Rg+z1clatxSqZ+zPzei8Z0jqcxSrLO85J06oYhC1LXHfrUTVMQwkMiGqMBAAAAAThqeGxwgAAAAQgAAQCYBEsosG20j8LvKigoCYhEKAuEAVTEEUBh16ZjPJzCMKAo0dFRFwg3oOH4AqBzVze+w3Libbx3iGijluUfH230wpFuAhJoENCAfsw1uJseSYwoZLnHEyhxkebcaNVm9Mak8LsHlMhnhPuSzS5I+O57wQuFb2Bkm98PHGTyHWRi6KK5Cg3azDKufR4/n4OoJgmAo4CbWTgv2FtzYJxoM+hNqjAchfb8Cy40VJh8qXZZ3o/UgPJUXL4DKF5Fa3de5yiOEsaw6l1GjsbiT5/MV0Mniv64jJDyYN05cpTSaxek0SO3LKUKxYa5TIbnn9UTFF6eYF1/XSTc9RaeVC5SoZzzIbDGzdg2azDO/7efc8sTD4UZ9HRlDo7AKCV/RicyB0iZebv6gs9WFQ==",
            "base64",
          ),
        ),
      ),
    );
    expect(hdr.colorEncoding.wantIcc).toBe(true);
    expect(hdr.colorEncoding.colorSpace).toBe("rgb");
    expect(describeColorEncoding(hdr.colorEncoding).icc).toBe(true);
    expect(hdr.icc).toEqual(
      Uint8Array.from(
        Buffer.from(
          "AAAByAAAAAAEMAAAbW50clJHQiBYWVogB+AAAQABAAAAAAAAYWNzcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAPbWAAEAAAAA0y0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJZGVzYwAAAPAAAAAkclhZWgAAARQAAAAUZ1hZWgAAASgAAAAUYlhZWgAAATwAAAAUd3RwdAAAAVAAAAAUclRSQwAAAWQAAAAoZ1RSQwAAAWQAAAAoYlRSQwAAAWQAAAAoY3BydAAAAYwAAAA8bWx1YwAAAAAAAAABAAAADGVuVVMAAAAIAAAAHABzAFIARwBCWFlaIAAAAAAAAG+iAAA49QAAA5BYWVogAAAAAAAAYpkAALeFAAAY2lhZWiAAAAAAAAAkoAAAD4QAALbPWFlaIAAAAAAAAPbWAAEAAAAA0y1wYXJhAAAAAAAEAAAAAmZmAADypwAADVkAABPQAAAKWwAAAAAAAAAAbWx1YwAAAAAAAAABAAAADGVuVVMAAAAgAAAAHABHAG8AbwBnAGwAZQAgAEkAbgBjAC4AIAAyADAAMQA2",
          "base64",
        ),
      ),
    );
    expect([hdr.width, hdr.height]).toEqual([16, 8]);
  });

  const varint = (n: number) => (n < 128 ? [n] : [(n & 127) | 128, n >> 7]);
  /** Predictor stream: varint(osize), varint(csize), commands, data. */
  const stream = (osize: number, commands: number[], data: number[]) =>
    new Uint8Array([
      ...varint(osize),
      ...varint(commands.length),
      ...commands,
      ...data,
    ]);

  it("unpredicts header-only and tag-list + command streams", () => {
    // 4-byte profile: bytes 0..3 are predicted as the big-endian size.
    expect([...unpredictIcc(stream(4, [], [0, 0, 0, 0]))]).toEqual([
      0, 0, 0, 4,
    ]);

    // 128-byte header, 1 tag (rTRC expands to r/g/b TRC), XYZ command, then 'curv' type + 8 inserted bytes.
    const osize = 128 + 4 + 36 + 20 + 8 + 8;
    const commands = [2, 2 | 128, 20, 0, 10, 21, 1, 8];
    const data = [
      ...Array.from({ length: 128 }, () => 0),
      ...Array.from({ length: 12 }, () => 7),
      1,
      2,
      3,
      4,
      5,
      6,
      7,
      8,
    ];
    const out = unpredictIcc(stream(osize, commands, data));
    expect(out.length).toBe(osize);
    const dv = new DataView(out.buffer);
    const str = (at: number) =>
      String.fromCharCode(...out.subarray(at, at + 4));
    expect(dv.getUint32(0)).toBe(osize);
    expect([str(12), str(16), str(20), str(36)]).toEqual([
      "mntr",
      "RGB ",
      "XYZ ",
      "acsp",
    ]);
    expect(dv.getUint32(128)).toBe(1);
    expect([str(132), str(144), str(156)]).toEqual(["rTRC", "gTRC", "bTRC"]);
    expect([dv.getUint32(136), dv.getUint32(140), dv.getUint32(148)]).toEqual([
      128 + 12,
      20,
      128 + 12,
    ]);
    expect(str(168)).toBe("XYZ ");
    expect([...out.subarray(176, 188)]).toEqual(
      Array.from({ length: 12 }, () => 7),
    );
    expect(str(188)).toBe("curv");
    expect([...out.subarray(196)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("applies shuffle and linear prediction commands", () => {
    // After the 128-byte header (all zeros except predicted bytes), Shuffle2 of [1,2,3,4] -> [1,3,2,4],
    // then Predict(width 1, order 1, stride 1) of zero residuals continues the ramp 2*p1 - p2.
    // An empty tag list (numTags varint 1) still writes a zero tag count.
    const commands = [1, 0, 2, 4, 4, 0b0100, 3];
    const out = unpredictIcc(
      stream(128 + 4 + 7, commands, [
        ...Array.from({ length: 128 }, () => 0),
        1,
        2,
        3,
        4,
        0,
        0,
        0,
      ]),
    );
    expect([...out.subarray(128)]).toEqual([0, 0, 0, 0, 1, 3, 2, 4, 6, 8, 10]);
  });

  it("predicts platform signatures and accepts exactly one complete header", () => {
    for (const [prefix, platform] of [
      ["A", "APPL"],
      ["M", "MSFT"],
      ["SG", "SGI "],
      ["SU", "SUNW"],
    ]) {
      const data = Buffer.alloc(128);
      data.write(prefix, 40);
      const profile = unpredictIcc(stream(128, [], [...data]));
      expect(String.fromCharCode(...profile.subarray(40, 44))).toBe(platform);
    }
  });

  it("reads literal tag names and explicit big-endian offsets and sizes", () => {
    const profile = unpredictIcc(
      stream(
        144,
        [2, 193, ...varint(144), 16, 0],
        [...new Uint8Array(128), ...Buffer.from("test")],
      ),
    );
    expect([...profile.slice(128)]).toEqual([
      0, 0, 0, 1, 116, 101, 115, 116, 0, 0, 0, 144, 0, 0, 0, 16,
    ]);
  });

  it("unshuffles four lanes and predicts big-endian words with explicit stride", () => {
    const profile = unpredictIcc(
      stream(
        140,
        [0, 3, 8, 4, 17, 2, 4],
        [...new Uint8Array(128), 1, 5, 2, 6, 3, 7, 4, 8, 0, 0, 0, 0],
      ),
    );
    expect([...profile.slice(128)]).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 7, 8, 7, 8,
    ]);
  });

  it("extrapolates a quadratic byte sequence and wraps at 256", () => {
    const profile = unpredictIcc(
      stream(
        133,
        [0, 1, 3, 4, 8, 2],
        [...new Uint8Array(128), 196, 225, 0, 0, 0],
      ),
    );
    expect([...profile.slice(128)]).toEqual([196, 225, 0, 33, 68]);
  });

  it("rejects unsafe lengths before allocating or reading profile data", () => {
    expect(() => unpredictIcc(Uint8Array.of(128))).toThrow(/truncated varint/);
    expect(() => unpredictIcc(new Uint8Array(9).fill(255))).toThrow(
      /unsafe varint/,
    );
    expect(() => unpredictIcc(stream(1000, [], []))).toThrow(
      /output too large/,
    );
    const writer = new JxlBitWriter();
    writer.writeU64((1 << 24) + 1);
    expect(() => readIccProfile(new JxlBitReader(writer.finish()))).toThrow(
      /encoded ICC profile too large/,
    );
  });

  it("rejects trailing profile bytes, invalid tags and unbounded predictions", () => {
    const header = [...new Uint8Array(128)];
    const decode =
      (size: number, commands: number[], extra: number[] = []) =>
      () =>
        unpredictIcc(stream(size, commands, [...header, ...extra]));
    expect(decode(128, [0])).toThrow(/unused data/);
    expect(decode(128, [], [1])).toThrow(/unused data/);
    expect(decode(132, [1, 0], [1])).toThrow(/unused data/);
    expect(decode(133, [1, 0])).toThrow(/size mismatch/);
    expect(decode(129, [1, 0])).toThrow(/output overflow/);
    expect(decode(144, [2, 63])).toThrow(/unknown tag/);
    expect(decode(144, [2, 68, 128, 128, 128, 128, 16])).toThrow(
      /tag out of range/,
    );
    expect(decode(144, [0, 4])).toThrow(/truncated predict/);
    for (const flags of [2, 12])
      expect(decode(144, [0, 4, flags, 1])).toThrow(/predict flags/);
    for (const stride of [1, 32])
      expect(decode(144, [0, 4, 17, stride, 1])).toThrow(/stride/);
  });

  it("rejects malformed streams", () => {
    expect(() => unpredictIcc(new Uint8Array([4, 9]))).toThrow(/out of bounds/);
    expect(() => unpredictIcc(stream(4, [], [0, 0, 0]))).toThrow(
      /out of bounds/,
    );
    expect(() => unpredictIcc(stream(4, [], [0, 0, 0, 0, 1]))).toThrow(
      /unused/,
    );
    expect(() =>
      unpredictIcc(
        stream(
          129,
          [],
          Array.from({ length: 128 }, () => 0),
        ),
      ),
    ).toThrow(/tag list/);
    expect(() =>
      unpredictIcc(
        stream(
          132,
          [1, 0, 99],
          Array.from({ length: 128 }, () => 0),
        ),
      ),
    ).toThrow(/unknown command/);
  });
});

// ---- Synthetic streams ----

type W = JxlBitWriter;
const SIZE_FULL = [
  { bits: 9, offset: 1 },
  { bits: 13, offset: 1 },
  { bits: 18, offset: 1 },
  { bits: 30, offset: 1 },
] as const;
const NAME = [
  0,
  { bits: 4 },
  { bits: 5, offset: 16 },
  { bits: 10, offset: 48 },
] as const;
const DIM_SHIFT = [0, 3, 4, { bits: 3, offset: 1 }] as const;
const INT_BITS = [8, 10, 12, { bits: 6, offset: 1 }] as const;
const F16_ONE = 0x3c00;
const F16_HALF = 0x3800;

function build(
  size: (w: W) => void,
  meta?: (w: W) => void,
  transform?: (w: W) => void,
): JxlImageHeader {
  const w = new JxlBitWriter();
  w.writeBits(16, 0x0aff);
  size(w);
  w.writeBool(!meta);
  meta?.(w);
  w.writeBool(!transform); // default_m
  transform?.(w);
  return readImageHeader(new JxlBitReader(w.finish()));
}

const fullSize = (wd: number, ht: number) => (w: W) => {
  w.writeBool(false);
  w.writeU32(ht, ...SIZE_FULL);
  w.writeBits(3, 0);
  w.writeU32(wd, ...SIZE_FULL);
};

interface MetaOpts {
  extra?: (w: W) => void;
  tone?: (w: W) => void;
  numEc?: number;
  ec?: (w: W) => void;
  xyb?: boolean;
  color?: (w: W) => void;
  ext?: (w: W) => void;
}

/** ImageMetadata body after all_default = 0; unspecified parts are written as defaults. */
const meta = (o: MetaOpts) => (w: W) => {
  w.writeBool(!!o.extra);
  o.extra?.(w);
  w.writeBool(false);
  w.writeU32(8, ...INT_BITS);
  w.writeBool(true); // modular_16bit_buffers
  w.writeU32(
    o.numEc ?? 0,
    0,
    1,
    { bits: 4, offset: 2 },
    { bits: 12, offset: 1 },
  );
  o.ec?.(w);
  w.writeBool(o.xyb ?? true);
  if (o.color) o.color(w);
  else w.writeBool(true);
  if (o.extra) {
    if (o.tone) o.tone(w);
    else w.writeBool(true);
  }
  if (o.ext) o.ext(w);
  else w.writeU64(0);
};

describe("SizeHeader", () => {
  it("reads small (div8) sizes and every aspect ratio", () => {
    const h = build((w) => {
      w.writeBool(true);
      w.writeBits(5, 3); // height 32
      w.writeBits(3, 0);
      w.writeBits(5, 31); // width 256
    });
    expect([h.width, h.height]).toEqual([256, 32]);
    const expected = [90, 108, 120, 135, 160, 112, 180];
    expected.forEach((width, i) => {
      const hh = build((w) => {
        w.writeBool(false);
        w.writeU32(90, ...SIZE_FULL);
        w.writeBits(3, i + 1);
      });
      expect([hh.width, hh.height]).toEqual([width, 90]);
    });
  });

  it("reads large U32 sizes", () => {
    const h = build(fullSize(2 ** 30, 300000));
    expect([h.width, h.height]).toEqual([2 ** 30, 300000]);
  });

  it("rejects a bad signature", () => {
    expect(() =>
      readImageHeader(new JxlBitReader(new Uint8Array([0xff, 0x0b, 0, 0]))),
    ).toThrow(/signature/);
  });

  it("all_default metadata gives XYB, 8-bit sRGB", () => {
    const h = build(fullSize(10, 20));
    expect(numColorChannels(h)).toBe(3);
    expect(h.opsinInverse).toEqual(defaultOpsinInverseMatrix());
    expect(h).toMatchObject({
      xybEncoded: true,
      orientation: 1,
      bitDepth: { bitsPerSample: 8 },
      extraChannels: [],
    });
    expect(h.colorEncoding).toEqual({
      wantIcc: false,
      colorSpace: "rgb",
      whitePoint: "d65",
      primaries: "srgb",
      transferFunction: "srgb",
      renderingIntent: "relative",
    });
  });
});

describe("ImageMetadata", () => {
  it("reads extra fields: orientation, intrinsic size, preview, animation, tone mapping", () => {
    const h = build(
      fullSize(64, 64),
      meta({
        extra: (w) => {
          w.writeBits(3, 5); // orientation 6
          w.writeBool(true);
          fullSize(100, 50)(w);
          w.writeBool(true); // preview: div8, h_div8 = 32 -> 256, ratio 7 -> 512
          w.writeBool(true);
          w.writeU32(
            32,
            16,
            32,
            { bits: 5, offset: 1 },
            { bits: 9, offset: 33 },
          );
          w.writeBits(3, 7);
          w.writeBool(true); // animation
          w.writeU32(
            1000,
            100,
            1000,
            { bits: 10, offset: 1 },
            { bits: 30, offset: 1 },
          );
          w.writeU32(
            1001,
            1,
            1001,
            { bits: 8, offset: 1 },
            { bits: 10, offset: 1 },
          );
          w.writeU32(65535, 0, { bits: 3 }, { bits: 16 }, { bits: 32 });
          w.writeBool(true);
        },
        tone: (w) => {
          w.writeBool(false);
          w.writeBits(16, 0x6400); // 1024
          w.writeBits(16, F16_ONE);
          w.writeBool(true);
          w.writeBits(16, F16_HALF);
        },
      }),
    );
    expect(h.orientation).toBe(6);
    expect(h.intrinsicSize).toEqual({ width: 100, height: 50 });
    expect(h.preview).toEqual({ width: 512, height: 256 });
    expect(h.animation).toEqual({
      tpsNumerator: 1000,
      tpsDenominator: 1001,
      numLoops: 65535,
      haveTimecodes: true,
    });
    expect(h.toneMapping).toEqual({
      intensityTarget: 1024,
      minNits: 1,
      relativeToMaxDisplay: true,
      linearBelow: 0.5,
    });
  });

  it("rejects invalid tone mapping", () => {
    const bad = () =>
      build(
        fullSize(8, 8),
        meta({
          extra: (w) => w.writeBits(3 + 3, 0),
          tone: (w) => {
            w.writeBool(false);
            w.writeBits(16, F16_ONE);
            w.writeBits(16, 0x4000); // min_nits 2 > intensity 1
            w.writeBool(false);
            w.writeBits(16, 0);
          },
        }),
      );
    expect(bad).toThrow(/tone mapping/);
  });

  it("reads extra channel infos of every flavor", () => {
    const h = build(
      fullSize(8, 8),
      meta({
        numEc: 4,
        ec: (w) => {
          w.writeBool(true); // default alpha
          // spot color: float16, dim_shift 3, name "ink", RGBA = 1
          w.writeBool(false);
          w.writeEnum(2);
          w.writeBool(true);
          w.writeU32(16, 32, 16, 24, { bits: 6, offset: 1 });
          w.writeBits(4, 4);
          w.writeU32(3, ...DIM_SHIFT);
          w.writeU32(3, ...NAME);
          for (const c of "ink") w.writeBits(8, c.charCodeAt(0));
          for (let i = 0; i < 4; i++) w.writeBits(16, F16_ONE);
          // CFA channel 7, 12-bit
          w.writeBool(false);
          w.writeEnum(5);
          w.writeBool(false);
          w.writeU32(12, ...INT_BITS);
          w.writeU32(0, ...DIM_SHIFT);
          w.writeU32(0, ...NAME);
          w.writeU32(
            7,
            1,
            { bits: 2 },
            { bits: 4, offset: 3 },
            { bits: 8, offset: 19 },
          );
          // premultiplied alpha
          w.writeBool(false);
          w.writeEnum(0);
          w.writeBool(false);
          w.writeU32(8, ...INT_BITS);
          w.writeU32(0, ...DIM_SHIFT);
          w.writeU32(0, ...NAME);
          w.writeBool(true);
        },
      }),
    );
    expect(h.extraChannels.map((e) => e.type)).toEqual([
      "alpha",
      "spotColor",
      "cfa",
      "alpha",
    ]);
    expect(h.extraChannels[1]).toEqual({
      type: "spotColor",
      bitDepth: { floatSample: true, bitsPerSample: 16, expBits: 5 },
      dimShift: 3,
      name: "ink",
      alphaAssociated: false,
      spotColor: [1, 1, 1, 1],
    });
    expect(h.extraChannels[2]).toMatchObject({
      cfaChannel: 7,
      bitDepth: { bitsPerSample: 12 },
    });
    expect(h.extraChannels[3].alphaAssociated).toBe(true);
  });

  it("rejects reserved extra channel types and bad bit depths", () => {
    const ec = (body: (w: W) => void) => () =>
      build(fullSize(8, 8), meta({ numEc: 1, ec: body }));
    expect(
      ec((w) => {
        w.writeBool(false);
        w.writeEnum(7);
      }),
    ).toThrow(/extra channel type/);
    expect(
      ec((w) => {
        w.writeBool(false);
        w.writeEnum(1);
        w.writeBool(false);
        w.writeU32(40, ...INT_BITS);
      }),
    ).toThrow(/bits_per_sample/);
  });

  it("reads custom white point, primaries, gamma and rendering intent", () => {
    const xy = (w: W, v: number) =>
      w.writeU32(
        v,
        { bits: 19 },
        { bits: 19, offset: 524288 },
        { bits: 20, offset: 1048576 },
        { bits: 21, offset: 2097152 },
      );
    const h = build(
      fullSize(8, 8),
      meta({
        xyb: false,
        color: (w) => {
          w.writeBool(false);
          w.writeBool(false);
          w.writeEnum(0); // rgb
          w.writeEnum(2); // custom white point (zig-zag coded)
          xy(w, 2 * 345_700);
          xy(w, 2 * 358_500);
          w.writeEnum(2); // custom primaries
          xy(w, 2 * 708_000);
          xy(w, 2 * 292_000);
          xy(w, 2 * 170_000);
          xy(w, 2 * 797_000);
          xy(w, 2 * 131_000);
          xy(w, 2 * 46_000 - 1); // -0.046
          w.writeBool(true); // gamma
          w.writeBits(24, 4_545_455);
          w.writeEnum(3);
        },
      }),
    );
    const ce = h.colorEncoding;
    expect(ce.whiteXy).toEqual([0.3457, 0.3585]);
    expect(ce.primariesXy).toEqual([
      [0.708, 0.292],
      [0.17, 0.797],
      [0.131, -0.046],
    ]);
    expect(ce).toMatchObject({
      transferFunction: "gamma",
      gamma: 0.4545455,
      renderingIntent: "absolute",
    });
    expect(describeColorEncoding(ce)).toEqual({
      icc: false,
      colorSpace: "rgb",
      primaries: {
        red: [0.708, 0.292],
        green: [0.17, 0.797],
        blue: [0.131, -0.046],
      },
      whitePoint: [0.3457, 0.3585],
      transfer: 0.4545455,
    });
  });

  it("reads enum color encodings (gray skips primaries, XYB skips white point and transfer)", () => {
    const enc = (cs: number, rest: (w: W) => void) =>
      build(
        fullSize(8, 8),
        meta({
          xyb: false,
          color: (w) => {
            w.writeBool(false);
            w.writeBool(false);
            w.writeEnum(cs);
            rest(w);
          },
        }),
      ).colorEncoding;
    const gray = enc(1, (w) => {
      w.writeEnum(11); // DCI white
      w.writeBool(false);
      w.writeEnum(18); // HLG
      w.writeEnum(0);
    });
    expect(gray).toMatchObject({
      colorSpace: "gray",
      whitePoint: "dci",
      primaries: "srgb",
      transferFunction: "hlg",
    });
    const pq = enc(0, (w) => {
      w.writeEnum(1);
      w.writeEnum(9); // bt2100
      w.writeBool(false);
      w.writeEnum(16);
      w.writeEnum(2);
    });
    expect(describeColorEncoding(pq)).toMatchObject({
      primaries: "rec2020",
      whitePoint: "d65",
      transfer: "pq",
    });
    expect(pq.renderingIntent).toBe("saturation");
    const xyb = enc(2, (w) => w.writeEnum(1));
    expect(xyb).toMatchObject({
      colorSpace: "xyb",
      transferFunction: "gamma",
      gamma: 1 / 3,
      renderingIntent: "relative",
    });
    const p3 = enc(0, (w) => {
      w.writeEnum(10);
      w.writeEnum(11);
      w.writeBool(false);
      w.writeEnum(1);
      w.writeEnum(0);
    });
    expect(describeColorEncoding(p3)).toMatchObject({
      primaries: "p3",
      whitePoint: "e",
      transfer: "709",
    });
    expect(() => enc(0, (w) => w.writeEnum(3))).toThrow(/white point/);
    expect(() => enc(4, () => {})).toThrow(/color space/);
  });

  it("skips extensions by their bit lengths", () => {
    const h = build(
      fullSize(8, 8),
      meta({
        ext: (w) => {
          w.writeU64(0b101); // extensions 0 and 2
          w.writeU64(5);
          w.writeU64(300);
          w.writeBits(5, 0b10101);
          for (let i = 0; i < 300; i++) w.writeBits(1, i & 1);
        },
      }),
      (w) => {
        w.writeBool(true); // opsin all_default
        w.writeBits(3, 1);
        for (let i = 0; i < 15; i++) w.writeBits(16, F16_ONE);
      },
    );
    expect(h.upsampling2Weights).toEqual(Array.from({ length: 15 }, () => 1));
    expect(h.upsampling8Weights).toEqual(DEFAULT_UPSAMPLING8_WEIGHTS);
  });

  it("reads a custom opsin inverse matrix and upsampling weights", () => {
    const h = build(fullSize(8, 8), undefined, (w) => {
      w.writeBool(false);
      for (let i = 0; i < 16; i++) w.writeBits(16, i % 2 ? F16_HALF : F16_ONE);
      w.writeBits(3, 6);
      for (let i = 0; i < 55 + 210; i++) w.writeBits(16, F16_HALF);
    });
    expect(h.opsinInverse.matrix).toEqual([1, 0.5, 1, 0.5, 1, 0.5, 1, 0.5, 1]);
    expect(h.opsinInverse.opsinBias).toEqual([0.5, 1, 0.5]);
    expect(h.opsinInverse.quantBias).toEqual([1, 0.5, 1]);
    expect(h.opsinInverse.quantBiasNumerator).toBe(0.5);
    expect(h.upsampling2Weights).toEqual(DEFAULT_UPSAMPLING2_WEIGHTS);
    expect(h.upsampling4Weights).toEqual(Array.from({ length: 55 }, () => 0.5));
    expect(h.upsampling8Weights).toEqual(
      Array.from({ length: 210 }, () => 0.5),
    );
  });
});

it("separates a 255 residual from other large residuals after the ICC header", () => {
  expect(iccContext(128, 255, 65)).toBe(0);
  expect(iccContext(129, 255, 65)).toBe(7);
  expect(iccContext(129, 254, 65)).toBe(6);
});

it("bounds floating-point exponents, extra channel counts and dimension shifts", () => {
  expect(() => readBitDepth(new JxlBitReader(Uint8Array.of(1)))).toThrow(
    /float bit depth/,
  );
  expect(() => build(fullSize(1, 1), meta({ numEc: 257 }))).toThrow(
    /too many extra channels/,
  );
  expect(() =>
    build(
      fullSize(1, 1),
      meta({
        numEc: 1,
        ec: (w) => {
          w.writeBool(false);
          w.writeEnum(0);
          w.writeBool(false);
          w.writeU32(8, ...INT_BITS);
          w.writeU32(4, ...DIM_SHIFT);
        },
      }),
    ),
  ).toThrow(/dim_shift/);
});

it("reads grayscale gamma and defaults the tone mapping when extra fields are present", () => {
  const grayscale = (gamma: number) =>
    build(
      fullSize(1, 1),
      meta({
        extra: (w) => w.writeBits(6, 0),
        color: (w) => {
          w.writeBool(false);
          w.writeBool(false);
          w.writeEnum(1);
          w.writeEnum(1);
          w.writeBool(true);
          w.writeBits(24, gamma);
          w.writeEnum(0);
        },
      }),
    );
  const image = grayscale(5_000_000);
  expect(numColorChannels(image)).toBe(1);
  expect(image.toneMapping.intensityTarget).toBe(255);
  expect(
    describeColorEncoding({ ...image.colorEncoding, whitePoint: "custom" }),
  ).toMatchObject({ whitePoint: "d65", transfer: 0.5 });
  expect(() => grayscale(0)).toThrow(/gamma/);
  expect(() => grayscale(10_000_001)).toThrow(/gamma/);
});

it("rejects a relative linear threshold above the display maximum", () => {
  expect(() =>
    build(
      fullSize(1, 1),
      meta({
        extra: (w) => w.writeBits(6, 0),
        tone: (w) => {
          w.writeBool(false);
          w.writeBits(16, F16_ONE);
          w.writeBits(16, 0);
          w.writeBool(true);
          w.writeBits(16, 0x4000);
        },
      }),
    ),
  ).toThrow(/linear_below/);
});
