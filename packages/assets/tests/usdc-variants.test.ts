import { CrateReader } from "../src/usdc-reader.js";
import { ModelBudget } from "../src/model-package.js";
import { composeUsd } from "../src/usd-compose.js";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createUsdLoader } from "../src/usd.js";
const load = (name: string) =>
  createUsdLoader().load(
    new Response(
      new Uint8Array(
        readFileSync(new URL("./fixtures/usd/" + name, import.meta.url)),
      ),
    ),
    name,
  );
it("keeps variant-only objects out of the authored prim index and reproduces OpenUSD's two alternatives", async () => {
  const binary = await load("variants.usdc"),
    ascii = await load("variants.usda");
  expect(binary.roots).toEqual(ascii.roots);
  expect([...binary.prims.keys()]).toEqual(["/Model"]);
  const choices = binary.roots[0].variantSets!.get("shape")!;
  expect(choices.get("box")!.children[0].typeName).toBe("Cube");
  expect(choices.get("round")!.children[0].typeName).toBe("Sphere");
});

it("attaches nested sets and same-path properties to their authored branch", async () => {
  const a = await load("variants-nested.usdc"),
    text = await load("variants-nested.usda");
  expect(a.roots).toEqual(text.roots);
  expect([...a.prims.keys()]).toEqual(["/World", "/World/Always"]);
  const red = a.roots[0].variantSets!.get("model")!.get("red")!;
  expect(
    red.variantSets?.get("details")?.get("heavy")?.properties.get("count")
      ?.value,
  ).toBe(5);
  expect(red.properties.get("color")?.value).toEqual([1, 0, 0]);
  expect(red.children[0].path).toBe("/World/Panel");
  expect(a.prims.has(red.children[0].path)).toBe(false);
});

it("composes the same binary Cube and Sphere alternatives as OpenUSD", async () => {
  const layer = await load("variants.usdc");
  expect((await composeUsd(layer)).prims.get("/Model/Solid")?.typeName).toBe(
    "Cube",
  );
  const override = await composeUsd(layer, {
    variantSelections: new Map([["/Model", new Map([["shape", "round"]])]]),
  });
  expect(override.prims.get("/Model/Solid")?.typeName).toBe("Sphere");
  expect(
    override.prims.get("/Model/Solid")?.properties.get("radius")?.value,
  ).toBe(3);
});

// Keep every other table from OpenUSD's crate intact and re-encode the spec types as literals.
function changeSpecTypes(map: (kind: number, i: number) => number) {
  const bytes = new Uint8Array(
    readFileSync(new URL("./fixtures/usd/variants.usdc", import.meta.url)),
  );
  const view = new DataView(bytes.buffer),
    toc = view.getUint32(16, true);
  let dir = toc + 8;
  while (new TextDecoder().decode(bytes.subarray(dir, dir + 5)) !== "SPECS")
    dir += 32;
  const start = view.getUint32(dir + 16, true),
    size = view.getUint32(dir + 24, true);
  const r = new CrateReader(
    bytes.subarray(start, start + size),
    new ModelBudget(1 << 20, "usd"),
  );
  const n = r.wide();
  r.ints(n);
  r.ints(n);
  const prefix = r.bytes.subarray(0, r.at),
    types = r.ints(n);
  const codes = Math.ceil(n / 4),
    raw = new Uint8Array(4 + codes + n * 4),
    rawView = new DataView(raw.buffer);
  raw.fill(255, 4, 4 + codes);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const next = map(types[i], i);
    rawView.setInt32(4 + codes + 4 * i, next - prev, true);
    prev = next;
  }
  const compressed = new Uint8Array(3 + raw.length);
  compressed.set([0, 240, raw.length - 15]);
  compressed.set(raw, 3);
  const section = new Uint8Array(prefix.length + 8 + compressed.length);
  section.set(prefix);
  new DataView(section.buffer).setUint32(
    prefix.length,
    compressed.length,
    true,
  );
  section.set(compressed, prefix.length + 8);
  const result = new Uint8Array(bytes.length + section.length);
  result.set(bytes);
  result.set(section, bytes.length);
  const dst = new DataView(result.buffer);
  dst.setUint32(dir + 16, bytes.length, true);
  dst.setUint32(dir + 24, section.length, true);
  return result;
}
it("rejects mismatched variant paths, orphaned overlays and orphaned properties", async () => {
  for (const [map, error] of [
    [(t: number) => (t === 10 ? 11 : t), /variant spec path/],
    [(t: number) => (t === 11 ? 10 : t), /variant spec path/],
    [(t: number) => (t === 6 ? 2 : t), /variant owner/],
    [
      (t: number, i: number) => (i > 2 && t === 6 ? 9 : t),
      /missing property parent/,
    ],
  ] as const) {
    await expect(
      createUsdLoader().load(new Response(changeSpecTypes(map)), "bad.usdc"),
    ).rejects.toThrow(error);
  }
});
