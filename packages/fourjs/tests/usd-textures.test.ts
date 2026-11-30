import { readFile } from "node:fs/promises";
import { createUsdLoader, createBoundedPngDecoder } from "@fourjs/assets";
import { expect, it } from "vitest";
import { createUsdSceneLoader, instantiateTexturedUsd } from "../src/index.js";
const fixture = (name: string) =>
  readFile(new URL("./fixtures/usd/" + name, import.meta.url));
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
const asset = (b: string | Buffer) =>
  createUsdLoader().load(
    new Response(typeof b === "string" ? b : Uint8Array.from(b).buffer),
    "painted.usda",
  );
it.each(["usda", "usdz"])(
  "loads an OpenUSD Preview Surface graph from %s",
  async (ext) => {
    let requests = 0;
    const x = await instantiateTexturedUsd(
      await asset(await fixture("painted." + ext)),
      {
        decode,
        readExternalImage: async (file) => {
          requests++;
          return fixture(file);
        },
      },
    );
    const material = x.meshes[0].material;
    expect(requests).toBe(ext === "usda" ? 1 : 0);
    expect(material.map!.wrapS).toBe("mirrored-repeat");
    expect(material.map!.wrapT).toBe("repeat");
    expect(material.map!.data![3]).toBe(32);
    expect([...material.metalRoughnessMap!.data!]).toEqual([
      255, 0, 128, 255, 255, 255, 0, 255,
    ]);
    expect(material.metalness).toBe(1);
    expect(material.roughness).toBe(1);
    expect(material.textureTransformRows![3]).toBe(1);
    expect(material.textureTransformRows![2]).toBeCloseTo(0.1);
    expect(material.textureTransformRows![4]).toBeCloseTo(1);
    expect(material.alphaCutoff).toBe(0.25);
    expect(material.transparent).toBe(false);
    const texture = material.map!;
    x.dispose();
    expect(texture.disposed).toBe(true);
  },
);
it.each([
  ["source", "Sample.outputs:rgb", "Missing.outputs:rgb"],
  ["rotation", "inputs:rotation = 90", 'inputs:rotation = "bad"'],
  ["coordinate", '"st1"', '"uvUnknown"'],
  ["file", "@chips.png@", "3"],
  ["channel", "Sample.outputs:rgb", "Sample.outputs:q"],
])("rejects invalid %s", async (_label, a, b) => {
  const layer = await fixture("painted.usda");
  await expect(
    instantiateTexturedUsd(await asset(layer.toString().replace(a, b)), {
      decode,
      readExternalImage: fixture,
    }),
  ).rejects.toThrow();
});
it("rejects absent external resolution and an aggregate image limit", async () => {
  const stage = await asset(await fixture("painted.usda"));
  await expect(instantiateTexturedUsd(stage, { decode })).rejects.toThrow(
    "resolver",
  );
  await expect(
    instantiateTexturedUsd(stage, {
      decode,
      readExternalImage: fixture,
      maximumDecodedBytes: 15,
    }),
  ).rejects.toThrow();
});

it("resolves texture paths against the layer that authored each asset value", async () => {
  const stage = await asset(await fixture("painted.usda"));
  const prim = stage.prims.get("/World/Paint/Sample")!,
    properties = new Map(prim.properties);
  const file = {
    ...properties.get("inputs:file")!,
    assetLayer: "models/materials.usda",
  };
  properties.set("inputs:file", file);
  const prims = new Map(stage.prims);
  prims.set(prim.path, { ...prim, properties });
  let source = "";
  const x = await instantiateTexturedUsd(
    { ...stage, prims },
    {
      decode,
      readExternalImage: async (path, layer) => {
        source = layer;
        return fixture(path);
      },
    },
  );
  expect(source).toBe("models/materials.usda");
  x.dispose();
});

it("maps auxiliary Preview Surface channels, color spaces and wrapping defaults", async () => {
  const scene = (await fixture("painted.usda"))
    .toString()
    .replace('token inputs:wrapS = "mirror"', "")
    .replace(
      'token inputs:sourceColorSpace = "raw"',
      'token inputs:sourceColorSpace = "sRGB"',
    )
    .replace(
      "float inputs:opacityThreshold = 0.25",
      `
  color3f inputs:emissiveColor.connect = </World/Paint/Sample.outputs:rgb>
  normal3f inputs:normal.connect = </World/Paint/Sample.outputs:rgb>
  float inputs:clearcoat.connect = </World/Paint/Sample.outputs:r>
  float inputs:clearcoatRoughness.connect = </World/Paint/Sample.outputs:g>
  float inputs:occlusion.connect = </World/Paint/Sample.outputs:a>
`,
    );
  const x = await instantiateTexturedUsd(await asset(scene), {
      decode,
      readExternalImage: fixture,
    }),
    m = x.meshes[0].material;
  expect(m.emissive).toEqual([1, 1, 1]);
  expect(m.clearcoat).toBe(1);
  expect(m.clearcoatRoughness).toBe(1);
  expect(m.normalMap!.data![0]).toBe(128);
  expect(m.occlusionMap!.data![0]).toBe(32);
  expect(m.clearcoatRoughnessMap!.data![1]).toBeCloseTo(55, 0);
  expect(m.map!.wrapS).toBe("clamp-to-edge");
  expect(m.transparent).toBe(true);
  x.dispose();
});
it.each(["../outside.png", "/absolute.png"])(
  "refuses invalid package-relative image %s",
  async (file) => {
    const source = await asset(
      (await fixture("painted.usda")).toString().replace("chips.png", file),
    );
    await expect(
      instantiateTexturedUsd(
        { ...source, files: ["painted.usda"] },
        { decode },
      ),
    ).rejects.toThrow();
  },
);

it("loads packaged images through the native scene asset loader entry point", async () => {
  const bytes = await fixture("painted.usdz");
  const scene = await createUsdSceneLoader({ images: { decode } }).load(
    new Response(Uint8Array.from(bytes).buffer),
    "painted.usdz",
  );
  expect(scene.meshes[0].material.metalRoughnessMap!.data![2]).toBe(128);
  scene.dispose();
});
it("resolves the UVMap primvar reader to the primary native UV stream", async () => {
  const text = (await fixture("painted.usda"))
    .toString()
    .replaceAll("st1", "UVMap");
  const scene = await instantiateTexturedUsd(await asset(text), {
    decode,
    readExternalImage: fixture,
  });
  expect(scene.meshes[0].geometry.uvs![2]).toBe(1);
  expect(scene.meshes[0].material.textureTransformRows![3]).toBe(0);
  scene.dispose();
});
it.each(["linear", "nearest"] as const)(
  "packs independent image resolutions using %s sampling",
  async (filter) => {
    const layer = (await fixture("painted.usda"))
      .toString()
      .replace(
        "float inputs:metallic.connect = </World/Paint/Sample.outputs:g>",
        "float inputs:metallic.connect = </World/Paint/Other.outputs:r>",
      )
      .replace(
        'def Shader "Surface"',
        `def Shader "Other" {
 uniform token info:id = "UsdUVTexture"
 asset inputs:file = @wide.png@
 token inputs:wrapS = "mirror"
 token inputs:wrapT = "repeat"
 float2 inputs:st.connect = </World/Paint/Transform.outputs:result>
 float outputs:r
} def Shader "Surface"`,
      );
    const x = await instantiateTexturedUsd(await asset(layer), {
      decode: (bytes) => {
        const wide = new Uint8Array(bytes)[0] === 1;
        return wide
          ? {
              width: 2,
              height: 1,
              data: Uint8Array.from([0, 0, 0, 255, 255, 0, 0, 255]),
            }
          : {
              width: 4,
              height: 2,
              data: Uint8Array.from({ length: 32 }, (_, i) =>
                i < 16 ? 255 : 0,
              ),
            };
      },
      readExternalImage: (path) =>
        Promise.resolve(Uint8Array.of(path === "wide.png" ? 1 : 0)),
      filter,
      maximumExpansionRatio: 1000,
    });
    const map = x.meshes[0].material.metalRoughnessMap!;
    expect([map.width, map.height, map.filter]).toEqual([4, 2, filter]);
    expect([...map.data!].filter((_, i) => i % 4 === 1)).toEqual([
      0, 0, 0, 0, 255, 255, 255, 255,
    ]);
    const row = filter === "linear" ? [0, 64, 191, 255] : [0, 0, 255, 255];
    expect([...map.data!].filter((_, i) => i % 4 === 2)).toEqual([
      ...row,
      ...row,
    ]);
    x.dispose();
  },
);

it("selects an authored secondary UV channel by its custom primvar name", async () => {
  const text = (await fixture("painted.usda"))
    .toString()
    .replaceAll("st1", "paint:uv")
    .replace(
      "texCoord2f[] primvars:paint:uv",
      "texCoord2f[] primvars:st = [(0.2,0.3)]\ntexCoord2f[] primvars:paint:uv",
    );
  const scene = await instantiateTexturedUsd(await asset(text), {
    decode,
    readExternalImage: fixture,
  });
  const mesh = scene.meshes[0];
  expect(mesh.geometry.uvs![0]).toBeCloseTo(0.2);
  expect(mesh.geometry.uvs1![2]).toBe(1);
  expect(mesh.material.textureTransformRows![3]).toBe(1);
  scene.dispose();
});
