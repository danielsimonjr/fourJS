import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { composeUsd, createUsdLoader } from "../src/index.js";
const fixture = await readFile(
  new URL("./fixtures/usd/variants.usda", import.meta.url),
);
const load = (text: string | Uint8Array) =>
  createUsdLoader().load(
    new Response(
      typeof text === "string" ? text : Uint8Array.from(text).buffer,
    ),
    "root.usda",
  );
it("isolates authored choices, then selects the same shape as OpenUSD", async () => {
  const model = await load(fixture);
  expect(model.prims.has("/Model/Solid")).toBe(false);
  expect([...model.roots[0].variantSets!.get("shape")!.keys()]).toEqual([
    "box",
    "round",
  ]);
  expect((await composeUsd(model)).prims.get("/Model/Solid")?.typeName).toBe(
    "Cube",
  );
  const round = await composeUsd(model, {
    variantSelections: new Map([["/Model", new Map([["shape", "round"]])]]),
  });
  expect(round.prims.get("/Model/Solid")?.typeName).toBe("Sphere");
  expect(
    (
      await composeUsd(model, {
        variantSelections: new Map([["/Model", new Map([["shape", ""]])]]),
      })
    ).prims.has("/Model/Solid"),
  ).toBe(false);
});
it("uses stronger local selections across sublayers and external references", async () => {
  const choices = 'variants={ string shape="round" }';
  for (const [header, body, path] of [
    [
      "(subLayers=[@models/variants.usda@])",
      'over "Model" (' + choices + ") {}",
      "/Model/Solid",
    ],
    [
      "",
      'def "A" (references=@models/variants.usda@ ' + choices + ") {}",
      "/A/Solid",
    ],
  ]) {
    const s = await composeUsd(
      await load("#usda 1.0\n" + header + " " + body),
      { readExternalLayer: () => Promise.resolve(fixture) },
    );
    expect(s.prims.get(path)?.typeName).toBe("Sphere");
  }
});
it.each([
  "variantSet nope={}",
  'variantSet "x"={notQuoted {}}',
  'variantSet "x"={} variantSet "x"={}',
  'variantSet "x"={"a"{} "a"{}}',
])("rejects invalid authored variant declaration %s", async (body) => {
  await expect(load('#usda 1.0\ndef "A" {' + body + "}")).rejects.toThrow();
});
