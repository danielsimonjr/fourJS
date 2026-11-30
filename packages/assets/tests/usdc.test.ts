import { crateValues } from "../src/usdc-values.js";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createUsdLoader } from "../src/usd.js";
import { ModelBudget } from "../src/model-package.js";
import { CrateReader } from "../src/usdc-reader.js";
const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(new URL("./fixtures/usd/" + name, import.meta.url)),
  );
const load = (b: Uint8Array<ArrayBuffer>, limit = 1 << 24) =>
  createUsdLoader({ maximumDecodedBytes: limit }).load(
    new Response(b),
    "model.usd",
  );
it.each(["quad.usdc", "quad-06.usdc", "quad-crate.usdz"])(
  "matches the OpenUSD ASCII layer for %s",
  async (name) => {
    const a = await load(fixture(name)),
      b = await load(fixture("quad.usda"));
    expect(a.metadata).toEqual(b.metadata);
    expect(a.roots).toEqual(b.roots);
    if (name.endsWith("usdz"))
      expect(await a.readFile(a.rootLayer)).toEqual(fixture("quad.usdc"));
  },
);
it("reads independently authored numeric types, dictionaries, arrays and sampled properties", async () => {
  const a = await load(fixture("values.usdc")),
    text = await load(fixture("values.usda"));
  const props = a.prims.get("/Data")!.properties;
  expect(a.metadata).toEqual(text.metadata);
  for (const [name, attr] of text.prims.get("/Data")!.properties) {
    const actual = props.get(name);
    expect(actual?.typeName, name).toBe(attr.typeName);
    if (name === "halfVec")
      expect(actual?.value).toEqual([0.39990234375, 0.75]);
    else if (name === "on") expect(actual?.value).toBe(true);
    else if (name === "bools") expect(actual?.value).toEqual([true, false]);
    else expect(actual?.value, name).toEqual(attr.value);
  }
  expect(props.get("links")?.value).toEqual(["/Data", "/Other"]);
  expect(props.get("input.connect")?.value).toBe("/Other.output");
});
it("rejects truncated, unbounded, duplicate and unsupported crate structures", async () => {
  const data = fixture("quad.usdc");
  const toc = new DataView(data.buffer).getUint32(16, true);
  for (const [at, value] of [
    [2, 0],
    [8, 4],
    [8, 0],
    [16, 0xffffffff],
    [toc, 0xffffffff],
    [toc + 8 + 16, 0xffffffff],
    [toc + 8 + 24, 0xffffffff],
  ]) {
    const b = data.slice();
    new DataView(b.buffer).setUint32(at, value, true);
    await expect(load(b)).rejects.toThrow();
  }
  const duplicate = data.slice();
  duplicate.copyWithin(toc + 8 + 32, toc + 8, toc + 8 + 16);
  await expect(load(duplicate)).rejects.toThrow(/section/);
  const missing = data.slice();
  missing[toc + 8] = 90;
  await expect(load(missing)).rejects.toThrow(/missing/);
  await expect(load(data.slice(0, 30))).rejects.toThrow();
  await expect(load(data, 256)).rejects.toThrow(/maximumDecodedBytes/);
});
it("bounds LZ4 literals, overlap copies and integer stream widths", () => {
  const reader = (data: number[]) =>
    new CrateReader(
      new Uint8Array([data.length, 0, 0, 0, 0, 0, 0, 0, ...data]),
      new ModelBudget(1000, "usd"),
    );
  expect([...reader([0, 16, 65, 1, 0, 0]).inflate(5)]).toEqual([
    65, 65, 65, 65, 65,
  ]);
  for (const block of [
    [1],
    [0, 240],
    [0, 32, 1],
    [0, 16, 65, 1],
    [0, 16, 65, 0, 0],
    [0, 16, 65, 3, 0],
    [0, 31, 65, 1, 0, 255],
  ])
    expect(() => reader(block).inflate(9)).toThrow();
  expect(() => reader([0, 80, 0, 0, 0, 0, 22]).ints(4)).toThrow();
  expect(() => reader([0, 80, 0, 0, 0, 0, 0]).ints(0)).toThrow();
  const r = new CrateReader(
    new Uint8Array(8).fill(255),
    new ModelBudget(80, "usd"),
  );
  expect(() => r.wide()).toThrow();
});

it("retains authored ordering, defaultPrim and explicit paths for references, payloads and sublayers", async () => {
  const a = await load(fixture("arcs.usdc")),
    m = a.roots[0].metadata;
  expect(a.metadata.get("subLayers")).toEqual(["quad.usda"]);
  expect(a.metadata.get("subLayerOffsets")).toEqual([[0, 1]]);
  expect(m.get("references")).toEqual([
    new Map([
      ["assetPath", "quad.usda"],
      ["primPath", "/World/Panel"],
    ]),
    "quad.usda",
    "/Base",
    new Map<string, unknown>([
      ["assetPath", "other.usdc"],
      ["primPath", ""],
      ["layerOffset", [2, 0.5]],
      ["customData", new Map([["purpose", "test"]])],
    ]),
  ]);
  expect(m.get("payload")).toEqual([
    new Map([
      ["assetPath", "quad.usda"],
      ["primPath", "/World"],
    ]),
    "other.usdc",
  ]);
});

it("rejects invalid value references and unsupported compressed value codecs", () => {
  const bytes = new Uint8Array(48),
    v = new DataView(bytes.buffer);
  v.setUint32(8, 20, true);
  const d = crateValues(
    new CrateReader(bytes, new ModelBudget(10000, "usd")),
    8,
    ["t"],
    [],
    [],
  );
  const flags = (type: number, extra: number = 0) => (type << 16) | extra;
  expect(() => d(8, flags(3, 0x10000000))).toThrow(/array edit/);
  expect(() => d(49, flags(9))).toThrow(/offset/);
  expect(() => d(0, flags(99))).toThrow(/unsupported/);
  expect(() => d(99, flags(11, 0x40000000))).toThrow(/index/);
  expect(() => d(8, flags(11, 0xa0000000))).toThrow(/compressed/);
  expect(() => d(8, flags(8, 0xa0000000))).toThrow(/codec/);
  expect(d(8, flags(35))).toEqual([]);
  v.setUint8(8, 128);
  expect(() => d(8, flags(34))).toThrow(/list edit flags/);
  v.setBigInt64(8, -99n, true);
  expect(() => d(8, flags(46))).toThrow(/relative/);
  v.setBigInt64(8, 8n, true);
  v.setUint32(16, 8, true);
  v.setUint32(20, flags(46), true);
  expect(() => d(8, flags(46))).toThrow(/nesting/);
});

it("validates compressed topology tables even when all offsets fit within the file", async () => {
  const u32 = (v: number) => [
    v & 255,
    (v >>> 8) & 255,
    (v >>> 16) & 255,
    v >>> 24,
  ];
  const u64 = (v: number) => [...u32(v), 0, 0, 0, 0];
  const packed = (values: number[]) => {
    const block = [0, Math.min(15, values.length) << 4];
    if (values.length >= 15) block.push(values.length - 15);
    block.push(...values);
    return [...u64(block.length), ...block];
  };
  const ints = (values: number[]) => {
    const codes = Array(Math.ceil(values.length / 4)).fill(255);
    return packed([
      ...u32(0),
      ...codes,
      ...values.flatMap((v, i) => u32(v - (values[i - 1] ?? 0))),
    ]);
  };
  async function replace(name: string, payload: number[]) {
    const original = fixture("quad.usdc"),
      b = new Uint8Array(original.length + payload.length);
    b.set(original);
    b.set(payload, original.length);
    const view = new DataView(b.buffer),
      toc = view.getUint32(16, true);
    for (let i = 0; i < view.getUint32(toc, true); i++) {
      const at = toc + 8 + i * 32;
      if (
        new TextDecoder().decode(b.subarray(at, at + 16)).split("\0")[0] ===
        name
      ) {
        view.setUint32(at + 16, original.length, true);
        view.setUint32(at + 24, payload.length, true);
        break;
      }
    }
    return load(b);
  }
  await expect(
    replace("TOKENS", [...u64(1), ...u64(2), ...packed([65])]),
  ).rejects.toThrow(/payload/);
  await expect(
    replace("TOKENS", [...u64(1), ...u64(1), ...packed([65])]),
  ).rejects.toThrow(/terminator/);
  await expect(
    replace("FIELDS", [...u64(1), ...ints([0]), ...packed([0])]),
  ).rejects.toThrow(/representations/);
  await expect(replace("PATHS", [...u64(0), ...u64(1)])).rejects.toThrow(
    /count/,
  );
  const paths = (ids: number[], jumps: number[]) => [
    ...u64(ids.length),
    ...u64(ids.length),
    ...ints(ids),
    ...ints(ids.map(() => 0)),
    ...ints(jumps),
  ];
  await expect(replace("PATHS", paths([0, 1], [8, -2]))).rejects.toThrow(
    /traversal/,
  );
  await expect(replace("PATHS", paths([0, 0], [-1, -2]))).rejects.toThrow(
    /index/,
  );
  await expect(replace("PATHS", paths([0], [-5]))).rejects.toThrow(/jump/);
  await expect(replace("PATHS", paths([0, 1], [-2, -2]))).rejects.toThrow(
    /unreachable/,
  );
  await expect(
    replace("SPECS", [...u64(1), ...ints([0]), ...ints([0]), ...ints([12])]),
  ).rejects.toThrow(/unsupported spec/);
});
