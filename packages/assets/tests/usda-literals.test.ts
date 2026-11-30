import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { createUsdLoader } from "../src/index.js";
const load = (text: string) =>
  createUsdLoader().load(new Response(text), "literal.usda");
it("reads OpenUSD multiline strings, compact samples, escaped bytes and Unicode names", async () => {
  const text = await readFile(
    new URL("./fixtures/usd/literals.usda", import.meta.url),
    "utf8",
  );
  const s = await load(text),
    p = s.roots[0].properties;
  expect(s.metadata.get("documentation")).toBe("Two lines.\nSecond line.");
  expect(p.get("escaped")?.value).toBe("tab\tline\nhex!");
  expect(p.get("名称")?.value).toBe("bright");
  expect(p.get("lookup")?.value).toBe("chips@2.png");
  expect(p.get("attr.timeSamples")?.value).toEqual(
    new Map([
      ["0", 1],
      ["1", 2],
    ]),
  );
  expect(p.get("unlimited")?.value).toBe(-Infinity);
});
it("reads quoted escapes and special numeric tokens without applying numeric conversion to strings", async () => {
  const s = await load(String.raw`#usda 1.0
def "X" {
string x='''A\101\u0021\U0001f600\'\\'''
double a = +inf
double b = nan
string c = "nan"
}`),
    p = s.roots[0].properties;
  expect(p.get("x")?.value).toBe("AAu0021U0001f600'\\");
  expect(p.get("a")?.value).toBe(Infinity);
  expect(p.get("b")?.value).toBeNaN();
  expect(p.get("c")?.value).toBe("nan");
});
it("retains escaped asset delimiters, continued strings and reference custom data", async () => {
  const layer = await load(String.raw`#usda 1.0
def "Prim" ( references=@source.usda@</Target> (customData = { string label = "scene" }) ) {
asset a=@@@path\@@@name@@@
string continued="""one\
two"""
}`);
  const prim = layer.roots[0];
  expect(prim.properties.get("a")!.value).toBe("path@@@name");
  expect(prim.properties.get("continued")!.value).toBe("onetwo");
  expect(prim.metadata.get("references")).toEqual(
    new Map<string, unknown>([
      ["assetPath", "source.usda"],
      ["primPath", "/Target"],
      ["layerOffset", [0, 1]],
      ["customData", new Map([["label", "scene"]])],
    ]),
  );
});
