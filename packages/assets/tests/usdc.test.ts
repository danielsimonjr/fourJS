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
it.each(["quad.usdc", "quad-crate.usdz"])(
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
