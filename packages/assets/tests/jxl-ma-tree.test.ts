// Adapted from hdrify packages/hdrify/src/jxl/jxlMaTree.test.ts at 1c26f195.
// Copyright (c) 2025 Ben Houston. SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import { filterTree, type MaTree, readMaTree } from "../src/jxl-ma-tree.js";
import { Predictor } from "../src/jxl-predictors.js";
describe("MA tree filtering", () => {
  it("filterTree resolves channel / stream decisions and reports needs", () => {
    // root: channel (0) > 0 ? [stream (1) > 4 ? leafA : WP-prop split] : leafC
    const t: MaTree = {
      property: Int32Array.from([0, 1, -1, -1, 15, -1, -1]),
      splitVal: Int32Array.from([0, 4, 0, 0, 0, 0, 0]),
      left: Int32Array.from([1, 3, 0, 0, 5, 0, 0]),
      right: Int32Array.from([2, 4, 0, 0, 6, 0, 0]),
      ctx: Int32Array.from([0, 0, 0, 1, 0, 2, 3]),
      predictor: Uint8Array.from([0, 0, 1, 2, 0, 3, 4]),
      offset: Int32Array.from([0, 0, 0, 0, 0, 0, 0]),
      multiplier: Int32Array.from([1, 1, 1, 1, 1, 1, 1]),
      numLeaves: 4,
    };
    const c0 = filterTree(t, 0, 9);
    expect(Array.from(c0.property)).toEqual([-1]);
    expect(c0.ctx[0]).toBe(0);
    expect(c0.usesWp).toBe(false);
    const c1s5 = filterTree(t, 1, 5);
    expect(Array.from(c1s5.property)).toEqual([-1]);
    expect(c1s5.ctx[0]).toBe(1);
    const c1s3 = filterTree(t, 1, 3);
    expect(Array.from(c1s3.property)).toEqual([15, -1, -1]);
    expect(c1s3.usesWp).toBe(true);
    expect(c1s3.numProps).toBe(16);
  });

  it("rounds reference properties up to whole channels", () => {
    const t: MaTree = {
      property: Int32Array.from([17, -1, -1]),
      splitVal: Int32Array.from([0, 0, 0]),
      left: Int32Array.from([1, 0, 0]),
      right: Int32Array.from([2, 0, 0]),
      ctx: Int32Array.from([0, 0, 1]),
      predictor: Uint8Array.from([0, Predictor.Weighted, 0]),
      offset: new Int32Array(3),
      multiplier: Int32Array.from([1, 1, 1]),
      numLeaves: 2,
    };
    const f = filterTree(t, 3, 0);
    expect(f.numProps).toBe(20);
    expect(f.usesWp).toBe(true);
  });
});

describe("readMaTree", () => {
  it("decodes nodes in breadth-first order with leaf contexts, offsets and multipliers", () => {
    // Encoded with hdrify's test writer using one distribution per tree context.
    // Split N > 10, then x > -2 on the right. Leaf multipliers are 1, 1, 12.
    const data = Uint8Array.from([
      142, 104, 172, 73, 144, 32, 65, 130, 4, 137, 103, 6, 0, 114, 87, 129, 24,
      35, 98, 196, 204, 153, 220, 51, 134, 97, 140, 97, 85, 85, 113, 23, 97, 24,
      99, 140, 97, 85, 85, 109, 172, 234, 198, 170, 226, 247, 99, 69, 80, 109,
      162, 164, 73, 144, 32, 145, 4, 0, 96, 2, 0,
    ]);
    expect(() => readMaTree(new JxlBitReader(data), 4)).toThrow(/too large/);
    const { tree } = readMaTree(new JxlBitReader(data), 5);
    expect(Array.from(tree.property)).toEqual([6, -1, 3, -1, -1]);
    expect(Array.from(tree.splitVal)).toEqual([10, 0, -2, 0, 0]);
    expect(Array.from(tree.left)).toEqual([1, 0, 3, 0, 0]);
    expect(Array.from(tree.right)).toEqual([2, 0, 4, 0, 0]);
    expect(Array.from(tree.ctx)).toEqual([0, 0, 0, 1, 2]);
    expect(Array.from(tree.predictor)).toEqual([0, 1, 0, 2, 5]);
    expect(Array.from(tree.offset)).toEqual([0, 3, 0, 0, -1]);
    expect(Array.from(tree.multiplier)).toEqual([1, 1, 1, 1, 12]);
    expect(tree.numLeaves).toBe(3);
  });

  it("rejects unreachable N > 3 inside N > 5", () => {
    const data = Uint8Array.from([
      142, 104, 172, 73, 144, 32, 65, 130, 4, 137, 203, 19, 0, 174, 214, 204,
      36, 49, 85, 166, 68, 80, 210, 36, 72, 144, 72, 2, 0, 48, 1, 0,
    ]);
    expect(() => readMaTree(new JxlBitReader(data))).toThrow(/invalid MA tree/);
  });
  it("rejects predictor 14", () => {
    const data = Uint8Array.from([
      142, 104, 172, 73, 144, 32, 65, 130, 4, 137, 164, 115, 18, 0, 128, 9, 0,
      38, 17, 0, 128, 9, 0,
    ]);
    expect(() => readMaTree(new JxlBitReader(data))).toThrow(/predictor/);
  });
  it("rejects multiplier exponent 31", () => {
    const data = Uint8Array.from([
      142, 104, 172, 73, 144, 32, 65, 130, 4, 137, 36, 41, 39, 0, 0, 19, 0, 51,
      137, 0, 0, 76, 0, 0,
    ]);
    expect(() => readMaTree(new JxlBitReader(data))).toThrow(/multiplier/);
  });
  it("rejects multiplier overflow", () => {
    const data = Uint8Array.from([
      142, 104, 172, 73, 144, 32, 65, 130, 4, 137, 36, 41, 167, 0, 0, 152, 0,
      144, 73, 4, 0, 96, 2, 0,
    ]);
    expect(() => readMaTree(new JxlBitReader(data))).toThrow(/multiplier/);
  });
  it("rejects property 256", () => {
    const data = Uint8Array.from([
      142, 104, 172, 73, 144, 32, 65, 130, 4, 137, 108, 193, 170, 38, 201, 254,
      10, 32, 64, 96, 154, 4, 137, 4, 0, 96, 2, 0,
    ]);
    expect(() => readMaTree(new JxlBitReader(data))).toThrow(/property/);
  });
  it("checks the limit before reading the tree", () => {
    for (const limit of [0, NaN, -1, 1.5])
      expect(() =>
        readMaTree(new JxlBitReader(new Uint8Array()), limit),
      ).toThrow(/limit/);
  });
  it("reads a single leaf at the limit", () => {
    const data = Uint8Array.from([
      142, 104, 172, 73, 144, 32, 65, 130, 4, 137, 36, 73, 0, 0, 38, 0, 152, 68,
      0, 0, 38, 0, 0,
    ]);
    expect(readMaTree(new JxlBitReader(data), 1).tree.numLeaves).toBe(1);
  });
});

it("bounds filtering even for malformed externally supplied trees", () => {
  const tree: MaTree = {
    property: new Int32Array(1),
    splitVal: new Int32Array(1),
    left: new Int32Array(1),
    right: new Int32Array(1),
    ctx: new Int32Array(1),
    predictor: new Uint8Array(1),
    offset: new Int32Array(1),
    multiplier: new Int32Array(1),
    numLeaves: 1,
  };
  expect(() => filterTree(tree, 1, 0)).toThrow(/reference/);
  tree.property[0] = 256;
  expect(() => filterTree(tree, 1, 0)).toThrow(/property/);
});
