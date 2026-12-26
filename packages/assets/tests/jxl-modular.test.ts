import { expect, it } from "vitest";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import { readMaTree } from "../src/jxl-ma-tree.js";
import {
  applyInverseTransforms,
  decodeModularGroup,
  decodeModularStream,
  modularStreamId,
} from "../src/jxl-modular.js";

// Encoded with hdrify 1c26f195's JxlEncEntropyCode.build, one distribution
// per context, default WP. Single-leaf streams use Left and residual +1.
const bits = (hex: string) => new JxlBitReader(Buffer.from(hex, "hex"));
const simple = "e288c6a6408102050a140888521842";
const reference = "e288c6a6408102050a14242882032e0020075cb0c44c81822104";
const plane = { width: 4, height: 3, hshift: 0, vshift: 0 };
const opts = { streamId: 0 };

it("decodes a local MA tree and restarts the left predictor with the previous row", () => {
  const img = decodeModularStream(
    bits(simple),
    [{ ...plane, width: 0 }, plane],
    opts,
  );
  expect(img.channels[0].data).toHaveLength(0);
  expect([...img.channels[1].data]).toEqual([
    1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6,
  ]);
  expect(img.bitDepth).toBe(8);
  expect(() =>
    decodeModularStream(bits(simple.slice(0, -2)), [plane], opts),
  ).toThrow();
});

it("selects a weighted leaf using property 17 on channels of matching geometry", () => {
  // Previous sample > 0 selects Weighted with zero residual. Without a
  // reference the zero predictor emits +1 at every position.
  const img = decodeModularStream(bits(reference), [plane, plane], opts);
  expect([...img.channels[0].data]).toEqual(Array(12).fill(1));
  expect([...img.channels[1].data]).toEqual(Array(12).fill(0));
  const other = decodeModularStream(
    bits(reference),
    [plane, { ...plane, hshift: 1 }],
    opts,
  );
  expect([...other.channels[1].data]).toEqual(Array(12).fill(1));
});

it("keeps the RCT until the caller completes the image", () => {
  const stream = bits("06c0118d4d8102050a14281010a53084");
  const row = { ...plane, height: 1 };
  const image = decodeModularStream(stream, [row, row, row], opts);
  expect(image.transforms).toEqual([{ kind: "rct", beginC: 0, rctType: 6 }]);
  applyInverseTransforms(image);
  expect(image.transforms).toEqual([]);
  expect([...image.channels[0].data]).toEqual([2, 2, 4, 4]);
});

it("defers large channels to groups and copies clipped regions from a shared tree", () => {
  const { tree, decoder } = readMaTree(bits("8e686c0a142850a040818028852104"));
  const options = { streamId: 19, globalTree: tree, globalDecoder: decoder };
  const full = decodeModularStream(
    bits("03"),
    [
      { ...plane, width: 1, height: 1 },
      plane,
      { ...plane, hshift: 1, vshift: 1 },
    ],
    { ...options, maxChanSize: 2, bitDepth: 16 },
  );
  expect(full.bitDepth).toBe(16);
  expect([...full.channels[0].data]).toEqual([1]);
  expect([...full.channels[1].data]).toEqual(Array(12).fill(0));
  const rect = { x0: 2, y0: 1, size: 3 };
  decodeModularGroup(bits("03"), full, rect, 2, 0, 0, options);
  expect([...full.channels[1].data]).toEqual([
    0, 0, 0, 0, 0, 0, 1, 2, 0, 0, 2, 3,
  ]);
  expect([...full.channels[2].data]).toEqual(Array(12).fill(0));
  const empty = bits("");
  decodeModularGroup(empty, full, { ...rect, x0: 10 }, 2, 0, 0, options);
  expect(empty.bitPosition).toBe(0);
  expect(() =>
    decodeModularGroup(empty, full, { ...rect, x0: -1 }, 2, 0, 0, options),
  ).toThrow(/rectangle/);
});

it("skips absent channels and requires requested global codes only for populated sections", () => {
  expect(decodeModularStream(bits(""), [], opts).channels).toHaveLength(0);
  expect(
    decodeModularStream(bits("03"), [plane], { ...opts, maxChanSize: 2 })
      .channels[0].data,
  ).toHaveLength(12);
  expect(() => decodeModularStream(bits("03"), [plane], opts)).toThrow(
    /global MA tree/,
  );
});

it("validates aggregate storage before allocating any pixels", () => {
  const large = { ...plane, width: 4096, height: 4096 };
  expect(() =>
    decodeModularStream(bits(""), [large, large, plane], opts),
  ).toThrow(/samples/);
  expect(() =>
    decodeModularStream(bits(""), [{ ...plane, height: -1 }], opts),
  ).toThrow(/dimensions/);
});

it("charges tree filtering, branch visits and reference properties across channels", () => {
  const decode = (maximumTreeWork: number) =>
    decodeModularStream(bits(reference), [plane, plane], {
      ...opts,
      maximumTreeWork,
    });
  // 3 nodes twice, 12 branch visits twice and 12 reference samples.
  for (const limit of [-1, 0, 3, 18, 41])
    expect(() => decode(limit)).toThrow(/work limit/);
  expect(decode(42).channels).toHaveLength(2);
});

it("assigns disjoint context ids to group and metadata streams", () => {
  const kinds = [
    "global",
    "vardctLf",
    "lfGroup",
    "hfMeta",
    "quantTable",
    "group",
  ] as const;
  expect(kinds.map((k) => modularStreamId(k, 1, 3, 8, 2))).toEqual([
    0, 2, 5, 8, 11, 44,
  ]);
  expect(modularStreamId("group", 0, 1)).toBe(21);
});
