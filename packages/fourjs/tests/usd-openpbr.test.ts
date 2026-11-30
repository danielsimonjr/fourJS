import { readFile } from "node:fs/promises";
import { createUsdLoader, createBoundedPngDecoder } from "@fourjs/assets";
import { expect, it } from "vitest";
import { instantiateTexturedUsd, instantiateUsd } from "../src/index.js";
const get = (name: string) =>
  readFile(new URL("./fixtures/usd/" + name, import.meta.url));
const text = (await get("openpbr.usda")).toString();
const stage = (source: string) =>
  createUsdLoader().load(new Response(source), "openpbr.usda");
const decode = await createBoundedPngDecoder({
  wasmBinary: Uint8Array.from(
    await readFile(
      new URL(
        "../../assets/tests/fixtures/squoosh-png-3.1.1.wasm",
        import.meta.url,
      ),
    ),
  ),
});
it.each(["arnold:openpbr_surface", "ND_open_pbr_surface_surfaceshader"])(
  "maps optical parameters and connected image graphs for %s",
  async (id) => {
    const s = await instantiateTexturedUsd(
      await stage(text.replace("arnold:openpbr_surface", id)),
      { decode, readExternalImage: get },
    );
    const m = s.meshes[0].material;
    expect(m.ior).toBeCloseTo(1.6);
    expect(m.roughness).toBe(0.4);
    expect(m.metalness).toBe(0.2);
    expect(m.iridescenceThicknessRange).toEqual([450, 450]);
    expect(m.transmission).toBe(0.35);
    expect(m.thickness).toBe(2);
    expect(m.clearcoat).toBe(0.42);
    expect(m.anisotropy).toBe(0.3);
    expect(m.emissive[2]).toBeCloseTo(0.9);
    expect(m.map!.width).toBe(1);
    s.dispose();
  },
);
it("rejects cyclic surface or texture graphs and invalid scalar types", async () => {
  await expect(
    instantiateTexturedUsd(
      await stage(
        text.replace("Graph/Image.outputs:out", "Graph.outputs:albedo"),
      ),
      { decode, readExternalImage: get },
    ),
  ).rejects.toThrow("Cyclic");
  for (const body of [
    text.replace("Graph/PBR.outputs:out", "Graph.outputs:surface"),
    text.replace(
      "inputs:transmission_weight = 0.35",
      'inputs:transmission_weight = "bad"',
    ),
  ]) {
    const s = await stage(body);
    expect(() => instantiateUsd(s)).toThrow();
  }
});

it("keeps authored OpenPBR luminance when emission is image-driven", async () => {
  const source = text.replace(
    "color3f inputs:emission_color = (0.1,0.2,0.3)",
    "color3f inputs:emission_color.connect = </Scene/Paint/Graph.outputs:albedo>",
  );
  const x = await instantiateTexturedUsd(await stage(source), {
    decode,
    readExternalImage: get,
  });
  expect(x.meshes[0].material.emissive).toEqual([3, 3, 3]);
  expect(x.meshes[0].material.emissiveMap!.width).toBe(1);
  x.dispose();
});
