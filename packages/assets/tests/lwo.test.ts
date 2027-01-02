import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { createLwoLoader, parseLwoBuffer } from "../src/lwo.js";
const file = (name: string) =>
  new Uint8Array(
    readFileSync(new URL("./fixtures/lwo/" + name + ".lwo", import.meta.url)),
  );
const parse = (b: Uint8Array<ArrayBuffer>, options = {}) =>
  createLwoLoader(options).load(new Response(b), "test.lwo");
it("matches the ordered Three.js r187 polygon vertex stream on three independent Assimp fixtures", async () => {
  for (const [name, hashes] of Object.entries({
    boxuv: ["e5d9aff9b64f59f763b441ba47e92b544e0d56a24b2c6bb4b2d2607604e7da7c"],
    concave_polygon: [
      "d2d23a6c6c60bc34638346d0b0f258e1e9cd77b3ddd27bc8de0c2907c6a4e6d8",
    ],
    hierarchy: [
      "b0bae18f37ad656fb69b09e5a5bd8649493313fac63734bcc61987550ee2a0c8",
      "e59e52231e94ef7e764171368697b547ec20c8d12a2bc61321b133dfc0196564",
      "3a02a9b9dba2a282dc91bdec9907fe32ae1fa1c2a626c9c59ca7f710480435df",
      "491ac4fcf8e30302157f31f725d296977679d58ae5b1f60f2e152f62eb93809b",
    ],
  })) {
    const asset = await parse(file(name));
    expect(
      asset.layers.flatMap((l) =>
        l.primitives.map((p) => {
          const ordered = Float32Array.from(
            Array.from(p.indices).flatMap((i) =>
              Array.from(p.positions.slice(i * 3, i * 3 + 3)),
            ),
          );
          return createHash("sha256")
            .update(new Uint8Array(ordered.buffer))
            .digest("hex");
        }),
      ),
    ).toEqual(hashes);
  }
  const box = await parse(file("boxuv"));
  expect(box.layers[0].primitives[0].uvs?.length).toBeGreaterThan(16);
  expect(box.surfaces.get("boxSurface")?.[0]).toBeCloseTo(0.784314);
});
const ascii = (s: string) => Array.from(new TextEncoder().encode(s));
const u16 = (n: number) => [n >> 8, n & 255],
  u32 = (n: number) => [0, 0, ...u16(n)];
const chunk = (name: string, data: number[]) => [
  ...ascii(name),
  ...u32(data.length),
  ...data,
  ...(data.length % 2 ? [0] : []),
];
const pack = (...chunks: number[][]) =>
  new Uint8Array(chunk("FORM", [...ascii("LWO3"), ...chunks.flat()]));
const layer = (id: number, parent?: number) =>
  chunk("LAYR", [
    ...u16(id),
    0,
    0,
    ...Array<number>(12).fill(0),
    65,
    0,
    ...(parent === undefined ? [] : u16(parent)),
  ]);
const points = chunk("PNTS", Array<number>(36).fill(0));
const polys = (...sizes: number[]) =>
  chunk("POLS", [
    ...ascii("FACE"),
    ...sizes.flatMap((n) => [
      ...u16(n),
      ...Array.from({ length: n }, (_, i) => u16(i)).flat(),
    ]),
  ]);
it("reads LWO3 mesh, surface forms, points and lines with a forward parent", async () => {
  const asset = await parse(
    pack(
      layer(2, 1),
      points,
      polys(1, 2, 3),
      layer(1),
      chunk("FORM", [
        ...ascii("SURF"),
        ...Array<number>(8).fill(0),
        88,
        0,
        0,
        0,
      ]),
      chunk("UNKNOWN".slice(0, 4), [1]),
    ),
  );
  expect(asset.layers[0].primitives.map((p) => p.mode)).toEqual([
    "points",
    "lines",
    "triangles",
  ]);
  expect(asset.surfaces.has("X")).toBe(true);
});
it("rejects malformed geometry, hierarchy, lengths, indices and resource overruns", async () => {
  for (const b of [
    new Uint8Array(4),
    new Uint8Array(ascii("NOPE")),
    pack(points),
    pack(layer(1), layer(1)),
    pack(layer(1, 2)),
    pack(layer(1, 2), layer(2, 1)),
    pack(layer(1), points, points),
    pack(layer(1), points, polys(0)),
    pack(layer(1), points, polys(4)),
    pack(layer(1), chunk("PNTS", [0x7f, 0xc0, 0, 0])),
    pack(layer(1), chunk("PTAG", [...ascii("SURF"), 0, 0, 0, 5])),
    pack(layer(1), chunk("VMAP", [...ascii("TXUV"), 0, 1])),
    pack(
      layer(1),
      points,
      chunk("POLS", [...ascii("FACE"), 0, 1, 255, 0, 1, 0]),
    ),
    file("boxuv").slice(0, -1),
  ])
    await expect(parse(b)).rejects.toThrow();
  await expect(
    parse(file("hierarchy"), { maximumBytes: 10 }),
  ).rejects.toThrow();
  await expect(
    parse(file("hierarchy"), { maximumDecodedBytes: 10 }),
  ).rejects.toThrow();
});

it("keeps per-polygon UV seam overrides and fills absent UVs on the same surface", async () => {
  const uv = (name: string, data: number[]) =>
    chunk(name, [...ascii("TXUV"), 0, 2, 85, 0, ...data]);
  const { layers } = await parse(
    pack(
      layer(0, 65535),
      points,
      chunk("POLS", [...ascii("BONE"), 0, 1, 0, 0]),
      polys(3, 3),
      uv("VMAP", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      uv("VMAD", [0, 0, 0, 1, 63, 128, 0, 0, 63, 128, 0, 0]),
    ),
  );
  expect(layers[0].parent).toBeUndefined();
  const mesh = layers[0].primitives[0];
  expect(Array.from(mesh.indices)).toEqual([0, 1, 2, 3, 1, 2]);
  expect(Array.from(mesh.uvs!)).toEqual([0, 0, 0, 0, 0, 0, 1, 1]);
  const tooLong = new Uint8Array([...pack(), 0, 0]);
  await expect(parse(tooLong)).rejects.toThrow(/FORM/);
  const legacy = new Uint8Array(chunk("FORM", ascii("LWOB")));
  await expect(parse(legacy)).rejects.toThrow(/FORM/);
});

it("resolves the output node, authored scalar values and image connections of the independent LWO3 Demo surfaces", async () => {
  const asset = await parse(file("demo-surfaces"));
  const materials = asset.surfaceNodes!;
  expect(materials.get("BSDF_Metalic_75")).toMatchObject({
    metalness: 0.75,
    roughness: 0.1,
    opacity: 1,
  });
  expect(materials.get("BSDF_Transparency_50")?.opacity).toBe(0.5);
  expect(materials.get("BSDF_Luminous_Color_75")?.emissive[1]).toBeCloseTo(
    0.7843138 * 0.75,
  );
  const mapped = materials.get("LWPrincipledBSDFTextureExample")!;
  expect([...mapped.maps.keys()]).toEqual([
    "Color",
    "Roughness",
    "Metallic",
    "Normal",
    "Bump",
  ]);
  expect(mapped.maps.get("Normal")).toMatchObject({
    path: "Images/material-PBR-abstract/Abstract_008_normal.jpg",
    uvMap: "Texture",
    wrapS: 1,
    wrapT: 1,
  });
  expect(
    asset.layers[0].primitives.find(
      (p) => p.surface === "LWPrincipledBSDFTextureExample",
    )?.uvs,
  ).toEqual(Float32Array.of(0, 0, 1, 0, 0, 1));
});

it("rejects nonfinite authored shader values before material construction", async () => {
  const data = file("demo-surfaces");
  const typeAt = Buffer.from(data).indexOf("vparam3");
  expect(typeAt).toBeGreaterThan(0);
  new DataView(data.buffer).setFloat64(typeAt + 8 + 24, Infinity);
  await expect(parse(data)).rejects.toThrow(/surface value/);
});

it("parseLwoBuffer decodes synchronously and enforces maximumBytes", () => {
  const data = file("boxuv");
  const buf = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  );
  expect(parseLwoBuffer(buf).layers.length).toBeGreaterThan(0);
  expect(() => parseLwoBuffer(buf, { maximumBytes: 4 })).toThrow(
    /maximumBytes/,
  );
});

it("snapshots LightWave loader settings at construction", async () => {
  const options = { maximumBytes: 1000000, maximumDecodedBytes: 1000000 };
  const loader = createLwoLoader(options);
  options.maximumDecodedBytes = 1;
  const asset = await loader.load(new Response(file("boxuv")), "test.lwo");
  expect(asset.layers.length).toBeGreaterThan(0);
});
