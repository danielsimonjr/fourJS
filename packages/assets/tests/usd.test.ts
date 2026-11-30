import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";
import { createUsdLoader } from "../src/index.js";
import { zip } from "./model-zip.js";
const load = (
  text: string | Buffer,
  options?: Parameters<typeof createUsdLoader>[0],
) =>
  createUsdLoader(options).load(
    new Response(
      typeof text === "string" ? text : Uint8Array.from(text).buffer,
    ),
    "scene.usda",
  );
it.each(["usda", "usdz"])(
  "reads an independently authored mesh from %s",
  async (ext) => {
    const bytes = await readFile(
      new URL("./fixtures/usd/quad." + ext, import.meta.url),
    );
    const asset = await load(bytes);
    expect(asset.metadata.get("defaultPrim")).toBe("World");
    expect(asset.roots[0].children[0]).toBe(asset.prims.get("/World/Panel"));
    expect(asset.roots[0].properties.get("xformOp:translate")?.value).toEqual([
      3, 2, 1,
    ]);
    expect(
      asset.prims
        .get("/World/Panel")
        ?.properties.get("primvars:st")
        ?.metadata.get("interpolation"),
    ).toBe("faceVarying");
    if (ext === "usdz")
      expect(await asset.readFile(asset.rootLayer)).toHaveLength(
        (await readFile(new URL("./fixtures/usd/quad.usda", import.meta.url)))
          .length,
      );
    else await expect(asset.readFile("other.png")).rejects.toThrow();
  },
);
it("retains dictionaries, relationship targets, assets, unvalued declarations and time samples", async () => {
  const asset = await load(`#usda 1.0
(customLayerData={ bool active=true; string other=None })
over "A" { custom asset file = @a.png@; rel targets = [</B>, </C>]
token output
double x.timeSamples = { 0: 5, 1: 1e-3 }
}`);
  const a = asset.roots[0].properties;
  expect(a.get("x.timeSamples")?.value).toEqual(
    new Map([
      ["0", 5],
      ["1", 0.001],
    ]),
  );
  expect(a.get("targets")?.value).toEqual(["/B", "/C"]);
  expect(a.get("file")?.value).toBe("a.png");
  expect(a.get("output")?.value).toBeUndefined();
  expect(asset.metadata.get("customLayerData")).toEqual(
    new Map<string, unknown>([
      ["active", true],
      ["other", null],
    ]),
  );
});
it.each([
  "bad",
  "def",
  "def Xform no",
  'def Xform "A" {',
  'def "A" {} over "A" {}',
  'def "A/B" {}',
  "(a)",
  "(a = ])",
  'def "A" { float = }',
  'def "A" { float[] a=[',
  'def "A" { string a="',
  'def "A" { float a=' + "(".repeat(130),
])("rejects malformed layer %s", async (body) => {
  await expect(load("#usda 1.0\n" + body)).rejects.toThrow();
});
it("enforces the file and decoded limits and requires a USD root", async () => {
  await expect(load("PXR-USDC")).rejects.toThrow();
  await expect(load("#usda 1.0", { maximumBytes: 1 })).rejects.toThrow();
  await expect(load("#usda 1.0", { maximumDecodedBytes: 1 })).rejects.toThrow();
  await expect(
    load(zip([["preview.png", "image"]], false, false)),
  ).rejects.toThrow();
});
