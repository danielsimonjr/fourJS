// Adapted from hdrify packages/hdrify/src/jxl/jxlFeatures.test.ts at 1c26f195.
// Copyright (c) 2025 Ben Houston. SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import { JxlBitWriter } from "./jxl-bit-writer.js";
import {
  applyPatches,
  catmullRomPoints,
  continuousIdct,
  convolveNoise,
  dequantizeSpline,
  drawSplines,
  equallySpacedPoints,
  fastCos,
  fastErf,
  JxlXorshift128Plus,
  noiseStrength,
  randomNoisePlanes,
  readNoiseParams,
  readPatches,
  readSplines,
  renderNoise,
  type JxlPatch,
  type JxlSplines,
} from "../src/jxl-features.js";
import {
  type JxlFrameHeader,
  readFrameHeader,
} from "../src/jxl-frame-header.js";
import {
  type JxlExtraChannelInfo,
  type JxlImageHeader,
  readImageHeader,
} from "../src/jxl-image-header.js";
import {
  type JxlReferenceFrame,
  PATCH_ADD,
  PATCH_BLEND_ABOVE,
  PATCH_MUL,
  PATCH_NONE,
  PATCH_REPLACE,
} from "../src/jxl-render.js";

// Prefix streams below are from hdrify's JxlEncEntropyCode and the symbol
// sequences in jxlFeatures.test.ts. An extra 0xa5 byte checks alignment.
const stream = (hex: string) => new JxlBitReader(Buffer.from(hex, "hex"));
function imageHeader(overrides: Partial<JxlImageHeader> = {}): JxlImageHeader {
  return {
    ...readImageHeader(stream("ff0acb4140712108000100f92f9b0e30")),
    ...overrides,
  };
}

/** An all_default frame header for `image`, with overrides. */
function frameHeader(
  image: JxlImageHeader,
  overrides: Partial<JxlFrameHeader> = {},
): JxlFrameHeader {
  return {
    ...readFrameHeader(new JxlBitReader(new Uint8Array([1])), image),
    ...overrides,
  };
}

const alphaInfo = (alphaAssociated = false): JxlExtraChannelInfo => ({
  type: "alpha",
  bitDepth: { floatSample: false, bitsPerSample: 8, expBits: 0 },
  dimShift: 0,
  name: "",
  alphaAssociated,
});

function readerFor(write: (w: JxlBitWriter) => void): JxlBitReader {
  const w = new JxlBitWriter();
  write(w);
  w.writeBits(8, 0xa5); // marker: the parser must stop exactly before it
  return new JxlBitReader(w.finish());
}

// ---------------------------------------------------------------------------------------------
// Noise

/** Reference Xorshift128+ in BigInt (straight from xorshift128plus-inl.h). */
function bigintXorshift(s0: bigint[], s1: bigint[]): bigint[] {
  const M = (1n << 64n) - 1n;
  const out: bigint[] = [];
  for (let i = 0; i < 8; i++) {
    let a = s0[i];
    const b = s1[i];
    out.push((a + b) & M);
    s0[i] = b;
    a ^= (a << 23n) & M;
    s1[i] = a ^ b ^ (a >> 18n) ^ (b >> 5n);
  }
  return out;
}

const lanes = (u: Uint32Array) =>
  Array.from(
    { length: 8 },
    (_, i) => (BigInt(u[2 * i + 1]) << 32n) | BigInt(u[2 * i]),
  );

describe("JxlXorshift128Plus", () => {
  it("matches the libjxl golden values (xorshift128plus_test.cc, seed 12345)", () => {
    const expected = [
      [
        0x6e901576d477cbb1n,
        0xe9e53789195da2a2n,
        0xb681f6dda5e0ae99n,
        0x8efd18ce21fd6896n,
        0xa898a80df75cf532n,
        0x50ceb2c9e2de7e32n,
        0x3ca7c2feb25c0dd0n,
        0xa4d0866b80b4d836n,
      ],
      [
        0x8cd6a1e6233d3a26n,
        0x3d4603ade98b112dn,
        0xdc427af674019e36n,
        0xe28b4d230705ac53n,
        0x7297e9bba88783ddn,
        0x34d3d23cfcd9b41an,
        0x5a223615adbe96b8n,
        0xe5eb529027cfbd01n,
      ],
      [
        0xc1894cf00dfac6a2n,
        0x18edf8ae9085e404n,
        0x8e936625296b4ccdn,
        0x31971ef3a14a899bn,
        0xbe87535fce0bf26an,
        0x576f7a752bc6649fn,
        0xa44cbadce0c6b937n,
        0x3dba819bb17a353an,
      ],
    ];
    const rng = new JxlXorshift128Plus(12345);
    const out = new Uint32Array(16);
    for (const row of expected) {
      rng.next(out);
      expect(lanes(out)).toEqual(row);
    }
  });

  it("4-seed form agrees with a BigInt reference over many iterations", () => {
    const M = (1n << 64n) - 1n;
    const sm = (z: bigint) => {
      z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M;
      z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M;
      return z ^ (z >> 31n);
    };
    const g = 0x9e3779b97f4a7c15n;
    const s0 = [sm(((3n << 32n) + 7n + g) & M)];
    const s1 = [sm(((256n << 32n) + 512n + g) & M)];
    for (let i = 1; i < 8; i++) {
      s0.push(sm(s0[i - 1]));
      s1.push(sm(s1[i - 1]));
    }
    const rng = new JxlXorshift128Plus(3, 7, 256, 512);
    const out = new Uint32Array(16);
    for (let k = 0; k < 200; k++) {
      rng.next(out);
      expect(lanes(out)).toEqual(bigintXorshift(s0, s1));
    }
  });
});

describe("noise building blocks", () => {
  it("readNoiseParams reads 8 x u(10) / 1024", () => {
    const vals = [0, 1, 512, 1023, 7, 100, 900, 33];
    const br = readerFor((w) => vals.forEach((v) => w.writeBits(10, v)));
    expect(Array.from(readNoiseParams(br))).toEqual(vals.map((v) => v / 1024));
    expect(br.readBits(8)).toBe(0xa5);
  });

  it("noiseStrength interpolates the LUT over 6 intervals and clamps", () => {
    const lut = new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.9]);
    expect(noiseStrength(lut, -1)).toBeCloseTo(0.1, 6);
    expect(noiseStrength(lut, 0)).toBeCloseTo(0.1, 6);
    expect(noiseStrength(lut, 1 / 6)).toBeCloseTo(0.2, 6);
    expect(noiseStrength(lut, 0.25)).toBeCloseTo(0.25, 6);
    expect(noiseStrength(lut, 1)).toBeCloseTo(0.7, 6);
    expect(noiseStrength(lut, 13 / 12)).toBeCloseTo(0.8, 6); // between lut[6] and lut[7]
    expect(noiseStrength(lut, 5)).toBeCloseTo(0.9, 6); // >= 7/6: lut[7]
    expect(
      noiseStrength(new Float32Array(8).fill(1023 / 1024 + 0.5), 0.5),
    ).toBe(1); // clamped
  });

  it("convolveNoise: constant → 0, impulse → 4 * (1 - box5x5), mirrored borders", () => {
    const flat = convolveNoise(new Float32Array(49).fill(1.5), 7, 7);
    for (const v of flat) expect(Math.abs(v)).toBeLessThan(1e-6);
    const imp = new Float32Array(81);
    imp[40] = 1;
    const out = convolveNoise(imp, 9, 9);
    expect(out[40]).toBeCloseTo(-3.84, 6);
    expect(out[40 + 2 * 9 + 2]).toBeCloseTo(0.16, 6);
    expect(out[40 + 3]).toBe(0);
    // Mirror: a corner impulse is seen twice by its mirrored neighbour at x=-1 (→ 0).
    const corner = new Float32Array(25);
    corner[0] = 1;
    const c = convolveNoise(corner, 5, 5);
    expect(c[0]).toBeCloseTo(-3.84 + 3 * 0.16, 6); // (x,y) ∈ {-1,0}² mirrors onto (0,0): 3 extra hits
    expect(c[1]).toBeCloseTo(2 * 0.16 * 2, 6); // rows -1,0 and columns -1,0 → 4 hits
  });

  it("randomNoisePlanes seeds each group tile and fills rows in batches of 16 floats", () => {
    const [p0, p1] = randomNoisePlanes(150, 3, 128, 2, 5);
    for (const v of p0) expect(v >= 1 && v < 2).toBe(true);
    // Tile (128, 0): 22 x 3, planes generated sequentially from one RNG.
    const rng = new JxlXorshift128Plus(2, 5, 128, 0);
    const bits = new Uint32Array(16);
    const f = new Float32Array(1);
    const u = new Uint32Array(f.buffer);
    const toF = (b: number) => {
      u[0] = (b >>> 9) | 0x3f800000;
      return f[0];
    };
    const expectRow = (plane: Float32Array, y: number) => {
      rng.next(bits);
      for (let i = 0; i < 16; i++)
        expect(plane[y * 150 + 128 + i]).toBe(toF(bits[i]));
      rng.next(bits);
      for (let i = 0; i < 6; i++)
        expect(plane[y * 150 + 144 + i]).toBe(toF(bits[i]));
    };
    for (let y = 0; y < 3; y++) expectRow(p0, y);
    for (let y = 0; y < 3; y++) expectRow(p1, y);
  });

  it("renderNoise is a no-op for an all-zero LUT", () => {
    const planes: [Float32Array, Float32Array, Float32Array] = [
      new Float32Array(16).fill(0.2),
      new Float32Array(16).fill(0.5),
      new Float32Array(16).fill(0.3),
    ];
    renderNoise(planes, 4, 4, new Float32Array(8), {
      visibleFrameIndex: 1,
      nonvisibleFrameIndex: 0,
      groupDim: 256,
    });
    expect(planes[1].every((v) => v === 0.5)).toBe(true);
  });
});
function gradientImage(width: number, height: number) {
  const data = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = (0.3 * x) / width;
      data[i + 1] = (2.4 * x) / width + (0.1 * y) / height;
      data[i + 2] = 0.5;
      data[i + 3] = 1;
    }
  }
  return { width, height, data, linearColorSpace: "linear-rec709" as const };
}

/** The source planes of gradientImage, as the decoder sees them. */
function sourcePlanes(
  img: ReturnType<typeof gradientImage>,
): [Float32Array, Float32Array, Float32Array] {
  const n = img.width * img.height;
  const p: [Float32Array, Float32Array, Float32Array] = [
    new Float32Array(n),
    new Float32Array(n),
    new Float32Array(n),
  ];
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) p[c][i] = img.data[i * 4 + c];
  return p;
}

// Samples from hdrify's djxl-generated features/{noise,splines}_crafted.ref.pfm.
function compare(
  planes: Float32Array[],
  width: number,
  reference: number[][],
  tolerance: number,
) {
  for (const [x, y, ...rgb] of reference) {
    for (let c = 0; c < 3; c++)
      expect(Math.abs(planes[c][y * width + x] - rgb[c])).toBeLessThan(
        tolerance,
      );
  }
}
it("renders noise matching djxl on both sides of a tile boundary", () => {
  const planes = sourcePlanes(gradientImage(140, 20));
  renderNoise(
    planes,
    140,
    20,
    new Float32Array(
      [102, 205, 307, 410, 512, 614, 717, 819].map((v) => v / 1024),
    ),
    { visibleFrameIndex: 1, nonvisibleFrameIndex: 0, groupDim: 128 },
  );
  compare(
    planes,
    140,
    [
      [0, 0, 0.000527895987033844, 0.032508548349142075, 0.5325085520744324],
      [115, 8, 0.30297529697418213, 2.5820136070251465, 1.070585012435913],
      [129, 10, 0.2457195669412613, 1.834204912185669, 0.07277625799179077],
      [139, 19, 0.2978343665599823, 2.384718179702759, 0.40686115622520447],
    ],
    2e-5,
  );
});
it("decodes splines and renders samples matching djxl", () => {
  const br = stream(
    "8e686c0a142850a04021a409438a04110e0e008a23079c61e3862150083747febfa8e01ccecc2d79000000f00b010000c0050000008c00000000c41b00000070800400004800000040010000004a01",
  );
  const splines = readSplines(
    br,
    frameHeader(imageHeader(), { width: 64, height: 48 }),
  );
  expect(br.readBits(8)).toBe(0xa5);
  expect(splines.startingPoints).toEqual([
    [12, 14],
    [42, 34],
  ]);
  expect(splines.quantAdjustment).toBe(-1);
  expect(splines.splines[0].controlPoints).toEqual([15, 5, 0, -10]);
  expect(splines.splines[1].colorDct[1][7]).toBe(1);
  const planes = sourcePlanes(gradientImage(64, 48));
  drawSplines(planes, 64, 48, splines);
  compare(
    planes,
    64,
    [
      [12, 14, 0.06256633996963501, 0.6047036051750183, 0.6847929954528809],
      [27, 19, 0.1445992887020111, 1.1809208393096924, 0.7190235257148743],
      [42, 34, 0.1889912337064743, 1.5869618654251099, 0.4630279839038849],
      [50, 31, 0.22652161121368408, 1.8620809316635132, 0.44431257247924805],
    ],
    1e-4,
  );
});
const z = () => new Int32Array(32);

describe("spline building blocks", () => {
  it("fastCos / fastErf approximate cos / erf within libjxl bounds", () => {
    for (let x = -20; x <= 20; x += 0.01)
      expect(Math.abs(fastCos(x) - Math.cos(x))).toBeLessThan(1e-4);
    const erf: [number, number][] = [
      [0, 0],
      [0.25, 0.2763263902],
      [0.5, 0.5204998778],
      [1, 0.8427007929],
      [2, 0.995322265],
      [-1, -0.8427007929],
      [4, 1],
    ];
    for (const [x, v] of erf)
      expect(Math.abs(fastErf(x) - v)).toBeLessThan(7e-4);
  });

  it("continuousIdct: DC gives sqrt(2) * dct[0]; one AC term is a cosine", () => {
    const dc = new Float32Array(32);
    dc[0] = 1;
    for (const t of [0, 7.5, 31])
      expect(continuousIdct(dc, t)).toBeCloseTo(Math.SQRT2, 4);
    const ac = new Float32Array(32);
    ac[3] = 0.5;
    for (const t of [0, 3.3, 20, 31]) {
      expect(continuousIdct(ac, t)).toBeCloseTo(
        0.5 * Math.SQRT2 * Math.cos((Math.PI / 32) * 3 * (t + 0.5)),
        4,
      );
    }
  });

  it("catmullRomPoints: 16 points per interval through the control points", () => {
    const pts = catmullRomPoints([
      [0, 0],
      [10, 0],
      [20, 0],
    ]);
    expect(pts.length).toBe(33);
    expect(pts[0]).toEqual([0, 0]);
    expect(pts[16]).toEqual([10, 0]);
    expect(pts[32]).toEqual([20, 0]);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i][1]).toBeCloseTo(0, 9);
      expect(pts[i][0]).toBeGreaterThan(pts[i - 1][0]);
    }
    const curve = catmullRomPoints([
      [0, 0],
      [10, 10],
      [20, 0],
    ]);
    expect(curve[16]).toEqual([10, 10]);
    expect(Math.max(...curve.map((p) => p[1]))).toBeCloseTo(10, 6);
    expect(catmullRomPoints([[3, 4]])).toEqual([[3, 4]]);
  });

  it("equallySpacedPoints steps 1px along the polyline and ends at its last point", () => {
    const poly: [number, number][] = [
      [0, 0],
      [3, 4],
      [3, 7.5],
    ];
    const pts = equallySpacedPoints(poly);
    expect(pts[0]).toEqual([0, 0, 1]);
    for (let i = 1; i < pts.length - 1; i++) {
      expect(pts[i][2]).toBe(1);
      expect(
        Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]),
      ).toBeLessThanOrEqual(1 + 1e-9);
    }
    const last = pts[pts.length - 1];
    expect([last[0], last[1]]).toEqual([3, 7.5]);
    expect(last[2]).toBeCloseTo(0.5, 9);
    expect(pts.length - 2 + last[2]).toBeCloseTo(8.5, 9); // arc length
    expect(pts[5]).toEqual([3, 4, 1]);
  });

  it("dequantizeSpline integrates delta-deltas and applies channel weights, quant and color correlation", () => {
    const q = {
      controlPoints: [1, 0, 0, 1],
      colorDct: [z(), z(), z()],
      sigmaDct: z(),
    };
    q.colorDct[0][0] = 10;
    q.colorDct[1][0] = 4;
    q.colorDct[1][1] = 2;
    q.sigmaDct[0] = 6;
    const s = dequantizeSpline(q, [10, 10], 0, 0.5, 1, 1000, { total: 0 });
    expect(s.points).toEqual([
      [10, 10],
      [11, 10],
      [12, 11],
    ]);
    expect(
      continuousIdct(
        s.colorDct[1].map((v, i) => (i ? 0 : v)),
        0,
      ),
    ).toBeCloseTo(4 * 0.075, 5);
    expect(s.colorDct[1][1]).toBeCloseTo(2 * 0.075, 6);
    expect(s.colorDct[0][1]).toBeCloseTo(0.5 * 2 * 0.075, 6); // X += yToX * Y
    expect(s.colorDct[2][1]).toBeCloseTo(2 * 0.075, 6); // B += yToB * Y
    expect(s.sigmaDct[0]).toBeCloseTo(6 * Math.SQRT1_2 * 0.3333, 5);
    const coarse = dequantizeSpline(q, [10, 10], 8, 0, 1, 1000, { total: 0 }); // 1 / (1 + 8/8)
    expect(coarse.sigmaDct[0]).toBeCloseTo(s.sigmaDct[0] / 2, 6);
    const fine = dequantizeSpline(q, [10, 10], -8, 0, 1, 1000, { total: 0 }); // 1 + 8/8
    expect(fine.sigmaDct[0]).toBeCloseTo(s.sigmaDct[0] * 2, 6);
  });

  it("drawSplines renders a symmetric Gaussian ridge proportional to each channel color", () => {
    const color = [z(), z(), z()];
    color[0][0] = 20;
    color[1][0] = 4;
    color[2][0] = -2;
    const sigma = z();
    sigma[0] = 3; // sigma = 3 * 0.3333 ≈ 1
    const splines: JxlSplines = {
      quantAdjustment: 0,
      startingPoints: [[4, 10]],
      splines: [{ controlPoints: [30, 0], colorDct: color, sigmaDct: sigma }],
      imageSize: 40 * 21,
    };
    const w = 40;
    const h = 21;
    const planes: [Float32Array, Float32Array, Float32Array] = [
      new Float32Array(w * h),
      new Float32Array(w * h),
      new Float32Array(w * h),
    ];
    drawSplines(planes, w, h, splines, { yToX: 0, yToB: 0 });
    const at = (c: number, x: number, y: number) => planes[c][y * w + x];
    const peak = at(1, 20, 10);
    expect(peak).toBeGreaterThan(0.1);
    for (let d = 1; d <= 8; d++) {
      expect(at(1, 20, 10 - d)).toBeCloseTo(at(1, 20, 10 + d), 6);
      expect(at(1, 20, 10 + d)).toBeLessThanOrEqual(at(1, 20, 10 + d - 1));
    }
    expect(at(1, 20, 13)).toBeLessThan(at(1, 20, 12));
    // Gaussian-like decay: one sigma ≈ e^-1/2 of the peak, far tail negligible.
    expect(at(1, 20, 11) / peak).toBeGreaterThan(0.45);
    expect(at(1, 20, 11) / peak).toBeLessThan(0.75);
    expect(Math.abs(at(1, 20, 0))).toBeLessThan(1e-4 * peak);
    // Constant along the interior of the line; channels scale with their color (X 20*0.0042, B -2*0.07).
    expect(at(1, 15, 10)).toBeCloseTo(peak, 3);
    expect(at(0, 20, 9) / at(1, 20, 9)).toBeCloseTo(
      (20 * 0.0042) / (4 * 0.075),
      4,
    );
    expect(at(2, 20, 9) / at(1, 20, 9)).toBeCloseTo(
      (-2 * 0.07) / (4 * 0.075),
      4,
    );
    // Nothing beyond the ends (x 4..34) once past the Gaussian support.
    expect(at(1, 39, 10)).toBeLessThan(1e-5 * peak);
  });

  it("rejects invalid spline records", () => {
    const fh = frameHeader(imageHeader(), { width: 8, height: 8 });
    expect(() =>
      readSplines(stream("8e686c0a142850a0408112a2a5"), {
        ...fh,
        width: 2,
        height: 2,
      }),
    ).toThrow(/too many splines/);
    expect(() =>
      readSplines(stream("8e686c0a142850a04001a9888a4b01"), fh),
    ).toThrow(/control points/);
    expect(() =>
      readSplines(stream("8e686c0a142850a04001a11962180100008052"), fh),
    ).toThrow(/delta-delta/);
    expect(() =>
      readSplines(stream("8e686c0a142850a04001b4238effffff7f29"), fh),
    ).toThrow(/DCT value/);
    expect(() =>
      readSplines(
        stream("8e686c0a142850a040c1b2c001170000000000000c00002805"),
        fh,
      ),
    ).toThrow(/coordinates/);
  });
});
describe("readPatches", () => {
  it("parses references, positions (first absolute, then deltas) and per-channel blending", () => {
    const image = imageHeader({ extraChannels: [alphaInfo(), alphaInfo()] });
    const fh = frameHeader(image, {
      width: 64,
      height: 32,
      encoding: "modular",
    });
    const br = stream(
      "90c20970f7c0ec3d28a72950a0408102050a1428501842a990a6781842083900000000d8e0c2b3835dc0c101102c72b3c770c001420e000000000e000000000e00000080dd915df83780bfa314",
    );
    const patches = readPatches(br, image, fh);
    expect(br.readBits(8)).toBe(0xa5);
    const base = { ref: 1, refX0: 3, refY0: 4, width: 5, height: 6 };
    expect(patches).toEqual([
      {
        ...base,
        x: 10,
        y: 20,
        blending: [
          { mode: PATCH_BLEND_ABOVE, alphaChannel: 1, clamp: true },
          { mode: PATCH_REPLACE, alphaChannel: 0, clamp: false },
          { mode: PATCH_MUL, alphaChannel: 0, clamp: false },
        ],
      },
      {
        ...base,
        x: 6,
        y: 26,
        blending: [
          { mode: PATCH_ADD, alphaChannel: 0, clamp: false },
          { mode: PATCH_NONE, alphaChannel: 0, clamp: false },
          { mode: 6, alphaChannel: 0, clamp: false },
        ],
      },
      {
        ref: 0,
        refX0: 0,
        refY0: 0,
        width: 1,
        height: 1,
        x: 63,
        y: 31,
        blending: [0, 1, 2].map(() => ({
          mode: PATCH_REPLACE,
          alphaChannel: 0,
          clamp: false,
        })),
      },
    ] satisfies JxlPatch[]);
  });

  it("with a single extra channel the alpha channel is implicit", () => {
    const image = imageHeader({ extraChannels: [alphaInfo()] });
    const fh = frameHeader(image, { width: 8, height: 8, encoding: "modular" });
    const p = readPatches(
      stream(
        "90c20970f7c0ec3d28a72950a0408102050a1428500843100a08318c31c8010000006029",
      ),
      image,
      fh,
    );
    expect(p[0].blending).toEqual([
      { mode: PATCH_BLEND_ABOVE, alphaChannel: 0, clamp: false },
      { mode: PATCH_BLEND_ABOVE, alphaChannel: 0, clamp: true },
    ]);
  });

  it("rejects invalid patch records", () => {
    const image = imageHeader();
    const fh = frameHeader(image, { width: 8, height: 8, encoding: "modular" });
    expect(() =>
      readPatches(
        stream("90c20970f7c0ec3d28a72950a0408102050a142850080580182c05"),
        image,
        fh,
      ),
    ).toThrow(/reference frame/);
    expect(() =>
      readPatches(
        stream("90c20970f7c0ec3d28a72950a0408102050a14285008462510630eb8b052"),
        image,
        fh,
      ),
    ).toThrow(/outside the frame/);
    expect(() =>
      readPatches(
        stream("90c20970f7c0ec3d28a72950a0408102050a14285008460e20c681a5"),
        image,
        fh,
      ),
    ).toThrow(/blend mode/);
    expect(() =>
      readPatches(
        stream(
          "90c20970f7c0ec3d28a72950a0408102050a14285008464208c4387200000000c44a01",
        ),
        image,
        fh,
      ),
    ).toThrow(/negative/);
    expect(() =>
      readPatches(
        stream("90c20970f7c0ec3d28a72950a0408102050a142850480d203af452"),
        image,
        fh,
      ),
    ).toThrow(/dictionary/);
    expect(() =>
      readPatches(
        stream("90c20970f7c0ec3d28a72950a0408102050a14285008465880180788b852"),
        image,
        fh,
      ),
    ).toThrow(/too many patches/);
    expect(() =>
      readPatches(
        stream("90c20970f7c0ec3d28a72950a0408102050a14285008460a0c621c0c4b01"),
        imageHeader({ extraChannels: [alphaInfo(), alphaInfo()] }),
        fh,
      ),
    ).toThrow(/alpha channel/);
  });
});

const ref = (
  w: number,
  h: number,
  f: (c: number, i: number) => number,
): JxlReferenceFrame => ({
  width: w,
  height: h,
  planes: [0, 1, 2, 3].map((c) =>
    Float32Array.from({ length: w * h }, (_, i) => f(c, i)),
  ),
  savedBeforeCt: true,
});
const blend2 = (mode: number) =>
  [0, 1].map(() => ({ mode, alphaChannel: 0, clamp: false }));

describe("applyPatches", () => {
  it("copies / adds the reference rectangle at each position in order, clipped to the frame", () => {
    const r = ref(4, 4, (c, i) => c * 100 + i);
    const planes = [0, 1, 2, 3].map(() => new Float32Array(6 * 5).fill(1000));
    const patches: JxlPatch[] = [
      {
        ref: 2,
        refX0: 1,
        refY0: 1,
        width: 2,
        height: 2,
        x: 0,
        y: 0,
        blending: blend2(PATCH_REPLACE),
      },
      {
        ref: 2,
        refX0: 0,
        refY0: 0,
        width: 2,
        height: 2,
        x: 1,
        y: 1,
        blending: blend2(PATCH_ADD),
      },
      {
        ref: 2,
        refX0: 0,
        refY0: 0,
        width: 3,
        height: 3,
        x: 4,
        y: 3,
        blending: blend2(PATCH_REPLACE),
      },
    ];
    applyPatches(
      planes,
      6,
      5,
      patches,
      [undefined, undefined, r],
      [alphaInfo()],
    );
    const at = (c: number, x: number, y: number) => planes[c][y * 6 + x];
    expect([at(1, 0, 0), at(1, 1, 0), at(1, 0, 1)]).toEqual([105, 106, 109]);
    expect(at(1, 1, 1)).toBe(110 + 100); // replaced (5 + 100 + 5) then + ref(0,0) = 100
    expect(at(3, 2, 2)).toBe(1000 + 305);
    expect([at(0, 4, 3), at(0, 5, 4)]).toEqual([0, 5]); // clipped bottom-right patch
    expect(at(0, 3, 3)).toBe(1000);
  });

  it("requires references saved before the color transform", () => {
    const r = { ...ref(2, 2, () => 0), savedBeforeCt: false };
    const p: JxlPatch[] = [
      {
        ref: 0,
        refX0: 0,
        refY0: 0,
        width: 1,
        height: 1,
        x: 0,
        y: 0,
        blending: [{ mode: 1, alphaChannel: 0, clamp: false }],
      },
    ];
    expect(() => applyPatches([new Float32Array(4)], 2, 2, p, [r], [])).toThrow(
      /saved after/,
    );
    expect(() => applyPatches([new Float32Array(4)], 2, 2, p, [], [])).toThrow(
      /empty/,
    );
  });
});

it("checks feature storage and work before allocating large planes or sampling long curves", () => {
  expect(() => randomNoisePlanes(4096, 2049, 128, 0, 0)).toThrow(/dimensions/);
  expect(() => randomNoisePlanes(4, 4, 0, 0, 0)).toThrow(/group size/);
  expect(() => convolveNoise(new Float32Array(0), -1, 1)).toThrow(/dimensions/);
  expect(noiseStrength(new Float32Array(8).fill(-1), 0)).toBe(0);
  expect(() => equallySpacedPoints([[0, 0]], 1)).toThrow(/sample limit/);
  expect(() =>
    equallySpacedPoints([
      [0, 0],
      [1 << 20, 0],
    ]),
  ).toThrow(/sample limit/);
  const planes = sourcePlanes(gradientImage(1, 1));
  const patch: JxlPatch = {
    ref: 0,
    refX0: 0,
    refY0: 0,
    width: 8192,
    height: 8192,
    x: 0,
    y: 0,
    blending: blend2(PATCH_ADD),
  };
  const source = ref(1, 1, () => 0);
  expect(() => applyPatches(planes, 1, 1, [patch], [source], [])).toThrow(
    /reference frame/,
  );
  const wide = { ...source, width: 8192, height: 8192 };
  expect(() => applyPatches(planes, 8192, 8192, [patch], [wide], [])).toThrow(
    /sample limit/,
  );
  applyPatches(planes, 1, 1, [{ ...patch, x: 2 }], [wide], []);
  expect(planes[2][0]).toBe(0.5);
});

it("rejects coincident spline controls and ignores degenerate and offscreen segments", () => {
  const planes = sourcePlanes(gradientImage(1, 1));
  const curve = {
    controlPoints: [0, 0],
    colorDct: [z(), z(), z()],
    sigmaDct: z(),
  };
  const data: JxlSplines = {
    startingPoints: [[0, 0]],
    quantAdjustment: 0,
    imageSize: 1,
    splines: [curve],
  };
  expect(() => drawSplines(planes, 1, 1, data)).toThrow(/identical/);
  curve.controlPoints = [];
  drawSplines(planes, 1, 1, data);
  curve.controlPoints = [2, 0];
  drawSplines(planes, 1, 1, data);
  curve.sigmaDct[0] = 1;
  for (const start of [
    [100, 0],
    [0, 100],
  ] as [number, number][]) {
    data.startingPoints = [start];
    drawSplines(planes, 1, 1, data);
  }
  expect(planes[2][0]).toBe(0.5);
  expect(() =>
    dequantizeSpline(curve, [0, 0], 0, 0, 1, 1, { total: 2 ** 42 }),
  ).toThrow(/area/);
});
