import { describe, it, expect } from "vitest";
import { readJxlIcc } from "../src/jxl-icc.js";

const ascii = (s: string) => new TextEncoder().encode(s);
function profile(
  tags: Record<string, Uint8Array>,
  space = "RGB ",
  pcs = "XYZ ",
) {
  const entries = Object.entries(tags);
  let size = 132 + entries.length * 12;
  const offsets = new Map<Uint8Array, number>();
  for (const [, data] of entries) {
    if (offsets.has(data)) continue;
    offsets.set(data, size);
    size += (data.length + 3) & ~3;
  }
  // Embed the ICC at a nonzero offset, with trailing bytes outside its declared size.
  const bytes = new Uint8Array(size + 9).subarray(1);
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  view.setUint32(0, size);
  bytes.set(ascii("mntr" + space + pcs), 12);
  bytes.set(ascii("acsp"), 36);
  view.setUint32(128, entries.length);
  entries.forEach(([name, data], i) => {
    const p = 132 + i * 12;
    const offset = offsets.get(data) ?? 0;
    bytes.set(ascii(name), p);
    view.setUint32(p + 4, offset);
    view.setUint32(p + 8, data.length);
    bytes.set(data, offset);
  });
  return bytes;
}

function fixed(type: string, ...values: number[]) {
  const b = new Uint8Array(8 + 4 * values.length);
  b.set(ascii(type));
  const v = new DataView(b.buffer);
  values.forEach((value, i) => v.setInt32(8 + 4 * i, value * 65536));
  return b;
}
const param = (fn: number, ...values: number[]) => fixed("para", fn, ...values);
function table(...samples: number[]) {
  const bytes = new Uint8Array(12 + 2 * samples.length);
  bytes.set(ascii("curv"));
  const v = new DataView(bytes.buffer);
  v.setUint32(8, samples.length);
  samples.forEach((value, i) => v.setUint16(12 + 2 * i, value));
  return bytes;
}
function rgb(bytes: Uint8Array) {
  const transform = readJxlIcc(bytes);
  if (transform.kind !== "rgb") throw new Error("expected matrix");
  return transform;
}
function gray(kTRC: Uint8Array) {
  return rgb(profile({ kTRC }, "GRAY")).curves[0];
}
const cicp = (primaries: number, tf: number, matrix = 0, range = 1) =>
  Uint8Array.of(...ascii("cicp"), 0, 0, 0, 0, primaries, tf, matrix, range);
const shared = table(512);
const tags = {
  rXYZ: fixed("XYZ ", 0.5, 0.25, -0.125),
  gXYZ: fixed("XYZ ", 0.25, 0.75, 0.125),
  bXYZ: fixed("XYZ ", 0.125, 0, 0.75),
  rTRC: shared,
  gTRC: shared,
  bTRC: shared,
};

describe("JPEG XL embedded ICC interpretation", () => {
  it.each([
    [1, 1, "srgb", "bt709"],
    [9, 8, "bt2100", "linear"],
    [12, 13, "p3", "srgb"],
    [9, 16, "bt2100", "pq"],
    [9, 18, "bt2100", "hlg"],
  ] as const)(
    "prefers full-range RGB cICP %i/%i over LUTs",
    (p, t, primaries, transferFunction) => {
      expect(readJxlIcc(profile({ cicp: cicp(p, t), A2B0: table() }))).toEqual({
        kind: "cicp",
        primaries,
        transferFunction,
      });
    },
  );
  it("falls back to a shared-curve D50 matrix for unsupported cICP", () => {
    for (const tag of [
      table(),
      ascii("cicp"),
      cicp(2, 8),
      cicp(1, 2),
      cicp(1, 8, 1),
      cicp(1, 8, 0, 0),
    ]) {
      const { matrix, curves } = rgb(profile({ ...tags, cicp: tag }));
      expect(matrix).toEqual([
        [0.5, 0.25, 0.125],
        [0.25, 0.75, 0],
        [-0.125, 0.125, 0.75],
      ]);
      for (const curve of curves) {
        expect(curve.evaluate(-0.5)).toBe(-0.25);
        expect(curve.inverse(-0.25)).toBe(-0.5);
      }
    }
  });
  it("maps neutral gray to D50 and preserves identity samples", () => {
    const { matrix, curves } = rgb(profile({ kTRC: table() }, "GRAY"));
    expect(matrix[0][0]).toBeCloseTo(0.9642, 4);
    expect(matrix[1][1]).toBe(1);
    expect(matrix[2][2]).toBeCloseTo(0.8252, 4);
    for (const curve of curves) expect(curve.evaluate(0.35)).toBe(0.35);
  });
  it("interpolates sampled curves, clamps endpoints and inverts plateaus", () => {
    const c = gray(table(0, 21845, 21845, 65535));
    expect(c.evaluate(-1)).toBe(0);
    expect(c.evaluate(2)).toBe(1);
    expect(c.evaluate(0.5)).toBeCloseTo(1 / 3);
    expect(c.inverse(-1)).toBe(0);
    expect(c.inverse(2)).toBe(1);
    expect(c.inverse(1 / 3)).toBeCloseTo(1 / 3);
    expect(c.inverse(c.evaluate(0.9))).toBeCloseTo(0.9);
  });
  it("evaluates and inverts all five parametric curves", () => {
    for (const [tag, low, high] of [
      [param(0, 2), 1 / 64, 9 / 16],
      [param(1, 2, 1, -0.25), 0, 0.25],
      [param(2, 2, 1, -0.25, 0.125), 0.125, 0.375],
      [param(3, 2, 1, 0, 0.25, 0.25), 1 / 32, 9 / 16],
      [param(4, 2, 1, 0, 0.25, 0.25, 0.125, 0.125), 5 / 32, 11 / 16],
    ] as const) {
      const curve = gray(tag);
      expect(curve.evaluate(0.125)).toBe(low);
      expect(curve.evaluate(0.75)).toBe(high);
      expect(curve.inverse(high)).toBe(0.75);
      expect(curve.inverse(low)).toBe(tag[9] === 1 || tag[9] === 2 ? 0 : 0.125);
    }
    expect(gray(param(3, 2, 1, 0, 0, 0.25)).inverse(0)).toBe(0);
  });
  it("rejects invalid headers, sizes, directories and excessive tag counts", () => {
    const badSignature = profile(tags);
    badSignature[36] = 0;
    const duplicate = profile(tags);
    duplicate.set(ascii("rXYZ"), 144);
    const oversized = profile({});
    new DataView(oversized.buffer, 1).setUint32(0, (1 << 24) + 1);
    const excessive = new Uint8Array(132 + 4097 * 12);
    excessive.set(profile({}));
    new DataView(excessive.buffer).setUint32(0, excessive.length);
    new DataView(excessive.buffer).setUint32(128, 4097);
    const broken = profile(tags);
    new DataView(broken.buffer, 1).setUint32(0, 132);
    const outside = profile({ kTRC: table() }, "GRAY");
    new DataView(outside.buffer, 1).setUint32(140, 13);
    const overlaps = profile(tags);
    new DataView(overlaps.buffer, 1).setUint32(136, 132);
    for (const bytes of [
      ascii("abc"),
      badSignature,
      profile(tags).slice(0, 145),
      duplicate,
      oversized,
      excessive,
      broken,
      outside,
      overlaps,
    ])
      expect(() => readJxlIcc(bytes)).toThrow(/ICC/);
  });
  it("rejects LUT, Lab, CMYK, incomplete or singular transforms", () => {
    for (const bytes of [
      profile({ ...tags, A2B1: table() }),
      profile(tags, "RGB ", "Lab "),
      profile(tags, "CMYK"),
      profile({}),
      profile({ ...tags, rXYZ: table() }),
      profile({ ...tags, rXYZ: fixed("bad ", 1, 0, 0) }),
      profile({ ...tags, bXYZ: tags.gXYZ }),
      profile({}, "GRAY"),
    ])
      expect(() => readJxlIcc(bytes)).toThrow(/ICC/);
  });
  it("rejects malformed, non-monotone and unsupported curves", () => {
    for (const tag of [
      ascii("curv"),
      table(1, 2).slice(0, 12),
      table(0),
      table(3, 2),
      fixed("test", 0),
      param(5),
      param(4, 1),
      param(1, 0, 1, 0),
      param(1, 2, 0, 0),
      param(3, 2, 1, 0, -1, 0),
      param(3, 2, 1, -1, 1, 0),
      param(1, 1024, 2, 0),
    ])
      expect(() => gray(tag)).toThrow(/ICC/);
  });
});
