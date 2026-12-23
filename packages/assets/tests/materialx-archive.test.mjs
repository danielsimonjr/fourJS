import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createMaterialXLoader } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);
const independent = readFileSync(
  new URL("./fixtures/materialx-archive/swatch.mtlx.zip", import.meta.url),
);
const load = (
  bytes,
  options = {},
  name = "https://cdn.example/objects/paint.mtlx.zip",
) => createMaterialXLoader(options).load(new Response(bytes), name);
it("reads the same document and embedded PNG bytes as the r187 archive reader", async () => {
  const reference = recording("swatch archive");
  const asset = await load(independent, {}, "swatch.bin"),
    surface = asset.materials[0];
  expect(asset.documentPath).toBe(reference.path);
  expect([surface.name, surface.category]).toEqual(["swatch", "surface_unlit"]);
  const binding = surface.images.get("emission_color");
  expect(binding.url).toBe("author/textures/two colors.png");
  const [a, b] = await Promise.all([binding.readBytes(), binding.readBytes()]);
  expect(a).toBe(b);
  expect(a).toEqual(reference.image);
  expect(new DataView(a.buffer, a.byteOffset, a.byteLength).getUint32(16)).toBe(
    2,
  );
});
it("resolves root and unique suffix matches, retains external URLs and rejects ambiguity", async () => {
  // Archives written by the fflate copy in three r187. Each holds
  // materials/a.mtlx, which refers to `uri`, and the listed images.
  const source = (uri, extra = {}) =>
    recording(`${uri} with ${Object.keys(extra).join(" and ") || "no image"}`);
  for (const [uri, entry] of [
    ["/maps/a.png", "maps/a.png"],
    ["a.png", "icons/a.png"],
    ["../A.png", "A.png"],
    ["maps/a.png", "maps/a.png"],
    ["maps\\a.png", "materials/maps/a.png"],
  ]) {
    const asset = await load(source(uri, { [entry]: Uint8Array.of(1, 2, 3) }));
    const image = asset.materials[0].images.get("emission_color");
    expect(image.url).toBe(entry);
    expect(await image.readBytes()).toEqual(Uint8Array.of(1, 2, 3));
  }
  for (const [uri, url] of [
    ["https://example.test/a", "https://example.test/a"],
    ["missing.png", "https://cdn.example/objects/missing.png"],
  ]) {
    const asset = await load(source(uri));
    const image = asset.materials[0].images.get("emission_color");
    expect(image.url).toBe(url);
    expect(image.readBytes).toBeUndefined();
  }
  await expect(
    load(
      source("a.png", {
        "x/a.png": Uint8Array.of(1),
        "y/a.png": Uint8Array.of(2),
      }),
    ),
  ).rejects.toThrow(/Ambiguous/);
  await expect(load(source("%!!"))).rejects.toThrow(/encoded/);
});
it("bounds compressed and decoded bytes and requires one MaterialX document", async () => {
  for (const count of ["none", "two"])
    await expect(
      load(recording(`${count} of the entries is MaterialX`)),
    ).rejects.toThrow(/exactly one/);
  await expect(load(new Uint8Array(4), {}, "a.MTLX.ZIP?v=1")).rejects.toThrow(
    /ZIP/,
  );
  await expect(load(independent, { maximumDecodedBytes: 10 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
  await expect(load(independent, { maximumBytes: 10 })).rejects.toThrow(
    /maximumBytes/,
  );
});
