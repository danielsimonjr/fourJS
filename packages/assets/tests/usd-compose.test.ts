import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { composeUsd, createUsdLoader } from "../src/index.js";
const load = (bytes: string | Uint8Array, url = "root.usda") =>
  createUsdLoader().load(
    new Response(
      typeof bytes === "string"
        ? "#usda 1.0\n" + bytes
        : Uint8Array.from(bytes).buffer,
    ),
    url,
  );
const fixture = (s: string) =>
  readFile(new URL("./fixtures/usd/composition/" + s, import.meta.url));
it.each(["scene.usda", "composed.usdz"])(
  "matches the independent OpenUSD composed stage from %s",
  async (file) => {
    const s = await composeUsd(await load(await fixture(file), "scene.usda"), {
      readExternalLayer: fixture,
    });
    expect(s.prims.get("/World")?.properties.get("order")?.value).toBe(2);
    const p = s.prims.get("/World/Instance/Panel");
    expect(p?.typeName).toBe("Mesh");
    expect(p?.properties.get("visibility")?.value).toBe("invisible");
    expect(p?.properties.get("links")?.value).toBe("/World/Instance");
    expect(p?.properties.get("faceVertexCounts")?.value).toEqual([3]);
  },
);
it("layers local opinions over inheritance, payloads and binary default-prim references", async () => {
  const s = await composeUsd(
    await load(
      'class "C" {int x=4 asset file=@image.png@} def "A" (inherits=</C> payload=@crate.usdc@) { int x=8 } def "B" (references=@crate.usdc@) {}',
    ),
    {
      readExternalLayer: () =>
        readFile(new URL("./fixtures/usd/quad.usdc", import.meta.url)),
    },
  );
  expect(s.prims.get("/A")?.properties.get("x")?.value).toBe(8);
  expect(s.prims.get("/A")?.properties.get("file")?.assetLayer).toBe(
    "root.usda",
  );
  expect(s.prims.has("/A/Panel")).toBe(true);
  expect(s.prims.has("/B/Panel")).toBe(true);
});
it.each([
  "(subLayers=[3])",
  "(subLayers=[@root.usda@])",
  'def "A" (references=</A>) {}',
  'def "A" (inherits=</B>) {}',
  'def "A" (payload=3) {}',
  "(subLayers=[@unknown.usda@])",
])("refuses invalid composition %s", async (body) => {
  await expect(composeUsd(await load(body))).rejects.toThrow();
});
