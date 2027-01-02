import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";
import { createUsdLoader, parseUsdBuffer } from "../src/index.js";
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

it("keeps int64 time samples exact and checks signed and unsigned ranges", async () => {
  const a = await load(
    '#usda 1.0\ndef Points "P" { int64[] ids.timeSamples={0:[9007199254740993],1:[-9223372036854775808]} uint64 tag=18446744073709551615 }',
  );
  const props = a.prims.get("/P")!.properties;
  expect(props.get("ids.timeSamples")?.value).toEqual(
    new Map([
      ["0", [9007199254740993n]],
      ["1", [-9223372036854775808n]],
    ]),
  );
  expect(props.get("tag")?.value).toBe(18446744073709551615n);
  for (const record of [
    "uint64 tag=-1",
    "int64 tag=9223372036854775808",
    "uint64 tag=18446744073709551616",
    "int64 tag=1.5",
  ])
    await expect(
      load('#usda 1.0\ndef Xform "P" {' + record + "}"),
    ).rejects.toThrow();
});

it("preserves uint64 and int64 precision inside nested custom layer metadata", async () => {
  const a = await load(
    '#usda 1.0\n(customLayerData={int64 signedId=-9223372036854775808 uint64[] labels=[9007199254740993,18446744073709551615] dictionary extra={uint64 sequence=9007199254740995}}) def Xform "Scene" {}',
  );
  expect(a.metadata.get("customLayerData")).toEqual(
    new Map<string, unknown>([
      ["signedId", -9223372036854775808n],
      ["labels", [9007199254740993n, 18446744073709551615n]],
      ["extra", new Map([["sequence", 9007199254740995n]])],
    ]),
  );
});

it("reads OpenUSD's quoted, escaped and multiline string metadata", async () => {
  const bytes = await readFile(
    new URL("./fixtures/usd/string-metadata.usda", import.meta.url),
  );
  const a = await load(bytes);
  expect(a.metadata.get("customLayerData")).toEqual(
    new Map([
      ["label", "9007199254740993"],
      ["multiline", 'one\ntwo "q"\nthree'],
      ["control", "tab\tx\rx\bx\fx\vx\x07x"],
      ["quoted", '"quoted" and \\literal'],
    ]),
  );
});

it("decodes adjacent hexadecimal and octal UTF-8 bytes as OpenUSD strings", async () => {
  const layer = await load(
    '#usda 1.0\n(customLayerData={ string text="caf\\xc3\\251 / \\101 / \\q / \\u03bb" })',
  );
  expect(layer.metadata.get("customLayerData")).toEqual(
    new Map([["text", "café / A / q / u03bb"]]),
  );
});

it("parseUsdBuffer parses USDA synchronously and enforces size and decoder guards", () => {
  const bytes = new TextEncoder().encode('#usda 1.0\ndef Xform "Root" {}');
  expect(parseUsdBuffer(bytes).roots.length).toBe(1);
  expect(() => parseUsdBuffer(bytes, { maximumBytes: 4 })).toThrow(
    /maximumBytes/,
  );
  const origDecoder = globalThis.TextDecoder;
  try {
    // @ts-expect-error testing missing global TextDecoder guard
    globalThis.TextDecoder = undefined;
    expect(() => parseUsdBuffer(bytes)).toThrow(/UTF-8 decoder/);
  } finally {
    globalThis.TextDecoder = origDecoder;
  }
});
