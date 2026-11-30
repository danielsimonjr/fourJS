import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { composeUsd, createUsdLoader } from "../src/index.js";
const read = (name: string) =>
  readFile(new URL("./fixtures/usd/timing/" + name, import.meta.url));
const asset = (text: string | Uint8Array) =>
  createUsdLoader().load(
    new Response(
      typeof text === "string" ? text : Uint8Array.from(text).buffer,
    ),
    "arcs.usda",
  );
it("matches OpenUSD sample times through sublayers, file references and internal references", async () => {
  const s = await composeUsd(await asset(await read("arcs.usda")), {
    readExternalLayer: read,
  });
  for (const [path, keys] of [
    ["/Pose", ["3", "51"]],
    ["/Ref", ["5", "53"]],
    ["/Local", ["5", "53"]],
  ] as const) {
    const value = s.prims
      .get(path)
      ?.properties.get("xformOp:translate.timeSamples")?.value;
    expect(value instanceof Map && [...value.keys()]).toEqual(keys);
  }
});
it.each([
  ["scale = 2", "scale = 0"],
  ["scale = 2", 'scale = "bad"'],
  ["timeCodesPerSecond = 24", "timeCodesPerSecond = 0"],
])("rejects invalid timing %s", async (a, b) => {
  await expect(
    composeUsd(
      await asset((await read("arcs.usda")).toString().replace(a, b)),
      { readExternalLayer: read },
    ),
  ).rejects.toThrow();
});

it("composes nested layer offsets with internal and file reference clocks", async () => {
  const s = await composeUsd(
    await createUsdLoader().load(
      new Response(Uint8Array.from(await read("nested.usda")).buffer),
      "nested.usda",
    ),
    { readExternalLayer: read },
  );
  for (const [p, expected] of [
    ["/Pose", ["25", "313"]],
    ["/Ref", ["37", "325"]],
    ["/Local", ["27", "315"]],
  ] as const) {
    const x = s.prims
      .get(p)
      ?.properties.get("xformOp:translate.timeSamples")?.value;
    const times = x instanceof Map ? [...x.keys()].map(Number) : [];
    expect(times).toHaveLength(2);
    for (const [i, t] of times.entries())
      expect(t).toBeCloseTo(Number(expected[i]), 8);
  }
});

it("retains custom reference data alongside a default layer clock", async () => {
  const layer = await asset(
    '#usda 1.0\ndef "Prim" ( references=@source.usda@</Target> (customData = { string label = "scene" }) ) {}',
  );
  expect(layer.roots[0].metadata.get("references")).toEqual(
    new Map<string, unknown>([
      ["assetPath", "source.usda"],
      ["primPath", "/Target"],
      ["layerOffset", [0, 1]],
      ["customData", new Map([["label", "scene"]])],
    ]),
  );
});
