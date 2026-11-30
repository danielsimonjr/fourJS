import { readFileSync } from "node:fs";
import {
  readMtlxArchive,
  createArchiveResolver,
} from "three/addons/loaders/materialx/MaterialXArchive.js";
import { zipSync, strToU8 } from "three/addons/libs/fflate.module.js";
import { expect, it } from "vitest";
import { createMaterialXLoader } from "../src/index.js";
const independent = readFileSync(
  new URL("./fixtures/materialx-archive/swatch.mtlx.zip", import.meta.url),
);
const load = (
  bytes,
  options = {},
  name = "https://cdn.example/objects/paint.mtlx.zip",
) => createMaterialXLoader(options).load(new Response(bytes), name);
it("reads the same document and embedded PNG bytes as the pinned r187 archive reader", async () => {
  const reference = readMtlxArchive(independent),
    resolver = createArchiveResolver(reference.files);
  try {
    const asset = await load(independent, {}, "swatch.bin"),
      surface = asset.materials[0];
    expect(asset.documentPath).toBe(reference.mtlxPath);
    expect([surface.name, surface.category]).toEqual([
      "swatch",
      "surface_unlit",
    ]);
    const binding = surface.images.get("emission_color");
    expect(binding.url).toBe("author/textures/two colors.png");
    const [a, b] = await Promise.all([
      binding.readBytes(),
      binding.readBytes(),
    ]);
    expect(a).toBe(b);
    const upstream = await fetch(resolver.resolve("textures/two%20colors.png"));
    expect(a).toEqual(new Uint8Array(await upstream.arrayBuffer()));
    expect(
      new DataView(a.buffer, a.byteOffset, a.byteLength).getUint32(16),
    ).toBe(2);
  } finally {
    resolver.dispose();
  }
});
it("resolves root and unique suffix matches, retains external URLs and rejects ambiguity", async () => {
  const xml = readMtlxArchive(independent).text;
  const source = (uri, extra = {}) =>
    zipSync({
      "materials/a.mtlx": strToU8(
        xml.replace("textures/two%20colors.png", uri),
      ),
      ...extra,
    });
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
  for (const entries of [
    { a: Uint8Array.of(1) },
    { "a.mtlx": strToU8("a"), "b.MTLX": strToU8("b") },
  ])
    await expect(load(zipSync(entries))).rejects.toThrow(/exactly one/);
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
