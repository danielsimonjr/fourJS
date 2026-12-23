import { expect, it, vi } from "vitest";
import { AssetManager } from "@fourjs/assets";
import { Texture, float16Words } from "@fourjs/render";
import {
  createThreeTextureLoader,
  parseThreeTextureResources,
  writeThreeTexture,
} from "../src/three-texture.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/** The document r187 writes for new DataTexture(data, width, height) with these fields. */
function dataTexture(
  data: Uint8Array | Uint16Array | Float32Array,
  width: number,
  height: number,
  fields: Record<string, unknown> = {},
) {
  const texture = { ...reference("DataTexture record"), ...fields };
  return {
    textures: [texture],
    images: [
      {
        uuid: texture.image,
        url: {
          data: Array.from(data),
          width,
          height,
          type: data.constructor.name,
        },
      },
    ],
  };
}
it("rebuilds r187 DataTexture sampling and centered transforms, sharing source data and UUIDs", async () => {
  const pixels = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8);
  const doc = dataTexture(pixels, 1, 2, {
      channel: 1,
      repeat: [3, -2],
      offset: [0.2, -0.4],
      center: [0.1, 0.8],
      rotation: 0.9,
      wrap: [1002, 1000], // MirroredRepeatWrapping, RepeatWrapping
      colorSpace: "srgb",
      minFilter: 1007, // LinearMipmapNearestFilter
      magFilter: 1006, // LinearFilter
      anisotropy: 2,
      generateMipmaps: true,
    }),
    [t] = doc.textures;
  // A clone shares the image and gets its own identifier.
  const other = { ...t, uuid: "clone" };
  const source = { ...doc, textures: [t, other] };
  const manager = new AssetManager({
    fetch: () => Promise.resolve(new Response(JSON.stringify(source))),
  });
  const r = await manager.load("/texture.json", createThreeTextureLoader());
  const a = r.resolveTexture(t.uuid) as Texture,
    b = r.textures.get(other.uuid) as Texture;
  expect(a).toBe(r.resolveTexture(t.uuid));
  expect(a).not.toBe(b);
  expect(a.data!.buffer).toBe(b.data!.buffer);
  expect(a.data).toEqual(pixels);
  expect([
    a.wrapS,
    a.wrapT,
    a.filter,
    a.minFilter,
    a.mipmaps,
    a.anisotropy,
    a.colorSpace,
  ]).toEqual([
    "mirrored-repeat",
    "repeat",
    "linear",
    "linear-mipmap-nearest",
    true,
    2,
    "srgb",
  ]);
  const bind = r.bindings.get(t.uuid)!;
  expect(bind.channel).toBe(1);
  const matrix = reference("centered matrix");
  bind.matrix.toArray().forEach((n, i) => expect(n).toBeCloseTo(matrix[i], 14));
  r.dispose();
  expect(a.disposed && b.disposed).toBe(true);
  expect(r.resolveTexture(t.uuid)).toBeUndefined();
  manager.dispose();
});
it("resolves URL images once, flips row order per binding, and leaves borrowed textures and pixels with the host", () => {
  const def = reference("image Texture record");
  const img = { uuid: def.image, url: "texture.png" };
  const data = Uint8ClampedArray.of(12, 2, 3, 4, 21, 6, 7, 8);
  const resolveImage = vi.fn(() => ({ width: 1, height: 2, data }));
  const borrowed = new Texture({ width: 1, height: 1 });
  const resolveTexture = vi.fn((id: string) =>
    id === "borrowed" || id === "external" ? borrowed : null,
  );
  const r = parseThreeTextureResources(
    {
      images: [img],
      textures: [
        def,
        { ...def, uuid: "straight", flipY: false },
        { ...def, uuid: "borrowed", image: "unused" },
      ],
    },
    { resolveImage, resolveTexture },
  );
  expect(resolveImage).toHaveBeenCalledTimes(1);
  expect(r.resolveTexture(def.uuid)?.data).toEqual(
    Uint8Array.of(21, 6, 7, 8, 12, 2, 3, 4),
  );
  expect(r.resolveTexture("straight")?.data).toEqual(new Uint8Array(data));
  expect(r.resolveTexture("external")).toBe(borrowed);
  expect(r.resolveTexture("borrowed")).toBe(borrowed);
  r.dispose();
  expect(borrowed.disposed).toBe(false);
  expect(data[0]).toBe(12);
  borrowed.dispose();
});
it("expands RGB, preserves normalized narrow textures and imports linear floating point radiance", () => {
  for (const [format, components, native] of [
    [1028, 1, "r8unorm"], // RedFormat
    [1030, 2, "rg8unorm"], // RGFormat
    [1022, 3, "rgba8unorm"], // RGBFormat
  ] as const) {
    const data = Uint8Array.from([10, 20, 30].slice(0, components));
    const doc = dataTexture(data, 1, 1, { format });
    const r = parseThreeTextureResources(doc),
      map = r.resolveTexture(doc.textures[0].uuid)!;
    expect(map.format).toBe(native);
    expect(Array.from(map.data!)).toEqual(
      components === 3 ? [10, 20, 30, 255] : [10, 20].slice(0, components),
    );
    r.dispose();
  }
  for (const [type, data] of [
    [1016, Uint16Array.of(0x3c00, 0x4200, 0, 0x3c00)], // HalfFloatType
    [1015, Float32Array.of(1, 3, 0, 1)], // FloatType
  ] as const) {
    const doc = dataTexture(data, 1, 1, { type, flipY: true });
    const r = parseThreeTextureResources(doc);
    const map = r.resolveTexture(doc.textures[0].uuid)!;
    expect(map.format).toBe("rgba16float");
    expect(Array.from(float16Words(map.data!))).toEqual([
      0x3c00, 0x4200, 0, 0x3c00,
    ]);
    r.dispose();
  }
});
it("rejects malformed tables, unresolved references, unsupported layouts and invalid state", () => {
  const {
    textures: [d],
    images: [img],
  } = dataTexture(new Uint8Array(4), 1, 1);
  const invalid = [
    null,
    { images: {} },
    { textures: [{}] },
    { textures: [d, d] },
    { textures: [d] },
    { textures: [{ ...d, image: 0 }] },
    ...[
      { wrap: [] },
      { center: [0, NaN] },
      { magFilter: 1007 },
      { colorSpace: "p3" },
      { channel: -1 },
      { mapping: 306 },
      { flipY: 2 },
      { format: 1011 },
      { type: 1016 },
      { minFilter: 77 },
      { wrap: [0, 0] },
    ].map((change) => ({ images: [img], textures: [{ ...d, ...change }] })),
    ...[
      {},
      { width: 1, height: 1, type: "Uint8Array", data: [510] },
      { width: 1, height: 1, type: "Float32Array", data: [Infinity] },
      { width: 1, height: 1, type: "Int32Array", data: [1] },
      { width: 1, height: 1, data: [] },
    ].map((url) => ({ textures: [d], images: [{ ...img, url }] })),
    { textures: [d], images: [{ ...img, url: "missing" }] },
  ];
  for (const input of invalid)
    expect(() => parseThreeTextureResources(input)).toThrow();
  const empty = parseThreeTextureResources({});
  expect(empty.resolveTexture("x")).toBeUndefined();
  empty.dispose();
  expect(() =>
    parseThreeTextureResources(
      { textures: [d], images: [{ ...img, url: "bad" }] },
      {
        resolveImage: () => ({ width: 2, height: 2, data: new Uint8Array(4) }),
      },
    ),
  ).toThrow(/RGBA8/);
});

it("uses r187 DataTexture and image Texture defaults when optional fields are omitted", () => {
  const pixels = Uint8Array.of(7, 15, 88, 255, 9, 18, 111, 255);
  for (const host of [false, true]) {
    const image = {
      uuid: "i",
      url: host
        ? "relative.png"
        : {
            width: 1,
            height: 2,
            type: "Uint8ClampedArray",
            data: Array.from(pixels),
          },
    };
    const asset = parseThreeTextureResources(
      { images: [image], textures: [{ uuid: "t", image: "i" }] },
      {
        resolveImage: () => ({ width: 1, height: 2, data: pixels }),
      },
    );
    const tex = asset.resolveTexture("t") as Texture;
    expect(tex.filter).toBe(host ? "linear" : "nearest");
    expect(tex.minFilter).toBe(host ? "linear-mipmap-linear" : "nearest");
    expect(tex.mipmaps).toBe(host);
    expect(tex.colorSpace).toBe("linear");
    expect(tex.source.colorSpaceJson).toBeUndefined();
    expect(writeThreeTexture(tex).colorSpace).toBe("srgb-linear");
    expect(tex.wrapS).toBe("clamp-to-edge");
    expect(tex.data![0]).toBe(host ? 9 : 7);
    expect(asset.bindings.get("t")?.matrix.toArray()).toEqual([
      1, -0, 0, 0, 1, 0, 0, 0, 1,
    ]);
    asset.dispose();
  }
});
it("round-trips explicit NoColorSpace and sampler flags through parse and write", () => {
  const doc = dataTexture(Uint8Array.of(1, 2, 3, 255), 1, 1, {
    normalized: true,
    colorSpace: "", // NoColorSpace
    mipmapsAutoUpdate: false,
    premultiplyAlpha: true,
  });
  const r = parseThreeTextureResources(doc);
  const map = r.resolveTexture(doc.textures[0].uuid) as Texture;
  expect(map.premultiplyAlpha).toBe(true);
  expect(map.mipmapsAutoUpdate).toBe(false);
  expect(map.normalized).toBe(true);
  expect(map.source.colorSpaceJson).toBe("");
  expect(map.colorSpace).toBe("linear");
  const written = writeThreeTexture(map);
  expect(written.colorSpace).toBe("");
  expect(written.premultiplyAlpha).toBe(true);
  expect(written.mipmapsAutoUpdate).toBe(false);
  expect(written.normalized).toBe(true);
  r.dispose();
});

it("accepts externally stored texture definitions without an embedded image", () => {
  const map = new Texture({ width: 1, height: 1 });
  const resources = parseThreeTextureResources(
    { textures: [{ uuid: "host" }] },
    { resolveTexture: () => map },
  );
  expect(resources.resolveTexture("host")).toBe(map);
  expect(resources.bindings.get("host")?.image).toBeUndefined();
  resources.dispose();
  expect(map.disposed).toBe(false);
  map.dispose();
});
