import { expect, it } from "vitest";
import { JxlBitReader } from "../src/jxl-bit-reader.js";
import {
  JxlEntropyDecoder,
  readAnsHistogram,
  readContextMap,
  readHybridUint,
  readHybridUintConfig,
  readPermutation,
} from "../src/jxl-entropy.js";

// Recorded with hdrify's writeEntropyStream and writeAnsHistogram at 1c26f195.
// The encoder is only used to prepare these fixtures.
const plain = [
  129, 194, 76, 130, 196, 227, 15, 112, 48, 22, 214, 189, 66, 236, 11,
];
const special = [
  129, 194, 52, 9, 18, 220, 255, 141, 0, 16, 131, 111, 5, 84, 169, 82, 165, 74,
  213, 114, 1, 48, 15, 210, 6, 128, 28, 37, 1,
];
const mtf = [
  100, 10, 199, 0, 64, 32, 4, 152, 0, 147, 32, 65, 130, 59, 35, 198, 24, 17,
  131, 16, 131, 128, 136, 153, 51, 103, 206, 228, 78, 136, 136, 65, 136, 65,
  136, 49, 2, 51, 103, 206, 156, 201, 157, 224, 24, 29, 163, 99, 116, 140, 142,
  209, 54, 50, 51, 51, 51, 51, 51, 51, 51, 239, 3, 35, 13, 202, 158, 98, 201,
  114, 211, 188, 32, 6,
];
const single = [76, 162, 9, 0, 48, 1, 0];
const two = [76, 226, 89, 104, 166, 166, 125, 137, 0];
const bad = [76, 162, 25, 0, 48, 1, 0];
const wide = [
  146, 122, 111, 216, 128, 91, 214, 121, 195, 4, 173, 116, 7, 128, 255, 255,
  255, 15,
];
const perm = [146, 196, 8, 7, 0, 39, 135];
const empty = [146, 4];
const rle = [220, 149, 27, 140, 0, 36, 18];
function reader(bytes: number[]) {
  return new JxlBitReader(Uint8Array.from(bytes));
}

function decode(bytes: number[], count: number, width = 0) {
  const br = reader(bytes);
  const dec = JxlEntropyDecoder.read(br, 1);
  const values = Array.from({ length: count }, () =>
    dec.readUint(br, 0, width),
  );
  dec.finish();
  return values;
}

it("expands prefix-coded hybrid integers through the full uint32 range", () => {
  expect(decode(wide, 6)).toEqual([0, 5, 14, 32, 1024, 0xffffffff]);
});

it("decodes single-symbol and two-symbol ANS distributions and checks the final state", () => {
  expect(decode([64, 177, 200, 2, 37, 248, 151, 4], 46)).toEqual([
    0,
    ...Array<number>(45).fill(1),
  ]);
  expect(decode(single, 1)).toEqual([3]);
  expect(decode(two, 5)).toEqual([3, 4, 3, 3, 4]);
  expect(() => decode(bad, 1)).toThrow(/final state/);
});

it("shares immutable histogram data between independent ANS groups", () => {
  const br = reader(mtf);
  const dec = JxlEntropyDecoder.read(br, 4);
  expect([...dec.clusterMap]).toEqual([2, 0, 2, 1]);
  const start = br.bitPosition;
  for (const group of [dec, dec.clone()]) {
    const stream = reader(mtf);
    stream.skip(start);
    group.begin(stream);
    group.begin(stream);
    for (let i = 0; i < 20; i++)
      expect(group.readUint(stream, i % 4)).toBe((i * 17) % 31);
    group.finish();
  }
});

it("copies overlapping LZ77 runs across window growth and maps modular distances", () => {
  expect(decode(plain, 1053)).toEqual(
    Array.from({ length: 1053 }, (_, i) => 1 + (i % 3)),
  );
  expect(decode(special, 11, 4)).toEqual([1, 2, 3, 4, 1, 2, 3, 4, 3, 4, 3]);
});

it("reads flat and run-length encoded histograms", () => {
  expect([...readAnsHistogram(reader([0, 0]), 5).slice(0, 3)]).toEqual([
    3072, 512, 512,
  ]);
  expect([...readAnsHistogram(reader([14]), 5).slice(0, 4)]).toEqual([
    1366, 1365, 1365, 0,
  ]);
  expect([...readAnsHistogram(reader(rle), 5).slice(0, 8)]).toEqual([
    400, 200, 200, 200, 200, 200, 200, 2496,
  ]);
});

it("rejects malformed ANS histograms and truncated streams", () => {
  expect(() => readAnsHistogram(reader([128, 32]), 5)).toThrow(/histogram/);
  expect(() => readAnsHistogram(reader([1]), 31)).toThrow(/alphabet/);
  expect(() => readAnsHistogram(reader([3]), 5)).toThrow(/histogram/);
  expect(() => readAnsHistogram(reader([253, 255]), 5)).toThrow(/range/);
  expect(() => readAnsHistogram(reader([254, 255]), 5)).toThrow(/alphabet/);
  // The omitted symbol must have a positive count. These totals are
  // exactly 4096 and greater than 4096 before the omitted count is added.
  expect(() => readAnsHistogram(reader([220, 2, 129, 0, 0, 0, 0]), 5)).toThrow(
    /count/,
  );
  expect(() =>
    readAnsHistogram(reader([220, 2, 129, 192, 255, 255, 15]), 5),
  ).toThrow(/count/);
  expect(() => readAnsHistogram(reader([248, 255]), 5)).toThrow(/alphabet/);
  expect(() => readAnsHistogram(reader([252]), 5)).toThrow(/shift/);
  for (const [bytes, count] of [
    [plain, 1053],
    [single, 1],
    [wide, 6],
    [special, 11],
  ] as const) {
    for (let length = 0; length < bytes.length; length++) {
      expect(() => decode(bytes.slice(0, length), count)).toThrow();
    }
  }
});

it("bounds hybrid integers and rejects malformed configurations", () => {
  expect(() => readHybridUintConfig(reader([7]), 5)).toThrow(/split/);
  expect(() => readHybridUintConfig(reader([50]), 8)).toThrow(/config/);
  expect(() => readHybridUintConfig(reader([194]), 8)).toThrow(/config/);
  const cfg = readHybridUintConfig(reader([0]), 8);
  expect(() => readHybridUint(reader([0, 0, 0, 0]), cfg, 33)).toThrow(/large/);
  expect(() => readHybridUint(reader([]), cfg, 34)).toThrow(/large/);
});

it("bounds context maps, context lookup and recursion", () => {
  for (const n of [0, -1, 1.5, Number.MAX_SAFE_INTEGER])
    expect(() => readContextMap(reader([]), n)).toThrow(/count/);
  expect(() => readContextMap(reader([27]), 2)).toThrow(/holes/);
  expect(() => readContextMap(reader([4]), 2)).toThrow(/LZ77/);
  expect(() => JxlEntropyDecoder.read(reader([254, 255, 255, 255]), 1)).toThrow(
    /alphabet/,
  );
  expect(() => JxlEntropyDecoder.read(reader([]), 0)).toThrow(/count/);
  const br = reader(plain);
  const dec = JxlEntropyDecoder.read(br, 1);
  expect(() => dec.readUint(br, 1)).toThrow(/index/);
});

it("applies Lehmer codes after the skipped prefix and checks ranks and extents", () => {
  function permutation(bytes: number[], size: number, skip: number) {
    const br = reader(bytes);
    return readPermutation(br, JxlEntropyDecoder.read(br, 8), size, skip);
  }
  expect(permutation(perm, 5, 1)).toEqual([0, 3, 1, 4, 2]);
  expect(permutation(empty, 0, 0)).toEqual([]);
  expect(() => permutation(perm, 3, 1)).toThrow(/size/);
  expect(() => permutation(perm, 4, 1)).toThrow(/Lehmer/);
  for (const [size, skip] of [
    [-1, 0],
    [5, 6],
    [1 << 25, 0],
    [0, -1],
    [2, 0.5],
  ])
    expect(() => permutation(empty, size, skip)).toThrow(/extent/);
});
