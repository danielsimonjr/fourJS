import { expect, it } from "vitest";
import { Scene } from "@fourjs/scene";
import { Texture, setSceneTextureBackground } from "@fourjs/render";
import {
  parseThreeTextureResources,
  writeThreeObject,
  writeThreeTexture,
} from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";

// Three.js r187 records
const r187 = recorded(import.meta.url);

/**
 * Sampler and format half of the r187 `Texture.toJSON` record (#1402a).
 *
 * Each row authors a state on a native `Texture`, writes it with
 * `writeThreeTexture`, and compares every field with the record r187's
 * `toJSON()` wrote for the same state. The two
 * records are compared both field by field and as `JSON.stringify` output, so a
 * key fourJS drops or reorders fails even though a key-by-key `toEqual` passes.
 *
 * Two fields are compared by the companion image-table suite instead:
 * `image` (the embedded source record) and `userData` in
 * `three-texture-json-image.test.mjs`. `uuid` is an opaque identifier, so a
 * row checks whose identity it reports rather than the string — fourJS mints
 * `texture-<n>`, r187 a random UUID.
 */

/** The record fields the image-table suite compares; this file filters them out. */
const IGNORED = ["uuid", "image", "userData"];

/** The record under comparison, without the fields #1402a does not write. */
function comparable(record) {
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => !IGNORED.includes(key)),
  );
}

/** Assert one native record equals the r187 record, field by field and serialized. */
function expectSame(actual, record) {
  const expected = comparable(record);
  expect(comparable(actual)).toEqual(expected);
  expect(JSON.stringify(comparable(actual))).toBe(JSON.stringify(expected));
}

/** Bytes per texel for the uncompressed formats these rows author. */
const BYTES_PER_TEXEL = {
  r8unorm: 1,
  rg8unorm: 2,
  rgba8unorm: 4,
  rgba8uint: 4,
  rgba8sint: 4,
  rgba16float: 8,
  rgba32float: 16,
};

/**
 * A native texture for the sampler state an r187 texture carries.
 *
 * Defaults are r187 `DataTexture`'s: nearest magnification and minification,
 * no mip chain, flipY false, unpackAlignment 1. `filter` in fourJS is the
 * magnification filter — the union of the two values r187 accepts there — and
 * `minFilter` is the mip-choosing side, which fourJS keeps as its own field.
 */
function nativeTexture({
  width = 2,
  height = 1,
  format = "rgba8unorm",
  dimension,
  levels,
  wrapS = "clamp-to-edge",
  wrapT = "clamp-to-edge",
  filter = "nearest",
  minFilter = "nearest",
  mipmaps = false,
  anisotropy = 1,
  colorSpace,
  role,
  colorSpaceJson,
  premultiplyAlpha,
  mipmapsAutoUpdate,
  normalized,
} = {}) {
  const texels = width * height * (dimension === "cube" ? 6 : 1);
  return new Texture({
    width,
    height,
    data: levels ? undefined : new Uint8Array(texels * BYTES_PER_TEXEL[format]),
    format,
    dimension,
    levels,
    wrapS,
    wrapT,
    filter,
    minFilter,
    mipmaps,
    anisotropy,
    colorSpace,
    role,
    colorSpaceJson,
    premultiplyAlpha,
    mipmapsAutoUpdate,
    normalized,
  });
}

it("matches every r187 sampler and format field for an authored DataTexture", () => {
  const native = nativeTexture({
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    filter: "linear",
    minFilter: "linear-mipmap-nearest",
    mipmaps: true,
    anisotropy: 4,
    colorSpace: "srgb",
  });
  const actual = writeThreeTexture(native, undefined, {
    uv: {
      offset: [0.25, -0.5],
      repeat: [3, -2],
      center: [0.1, 0.8],
      rotation: 0.9,
    },
    channel: 2,
  });
  expect(actual.uuid).toBe(native.id);
  expectSame(actual, r187("authored"));
});

it.each([
  // r187 minFilter and magFilter numbers: 1003 is NearestFilter, 1006 LinearFilter.
  ["nearest", 1003, 1003],
  ["nearest-mipmap-nearest", 1004, 1003],
  ["nearest-mipmap-linear", 1005, 1003],
  ["linear", 1006, 1006],
  ["linear-mipmap-nearest", 1007, 1006],
  ["linear-mipmap-linear", 1008, 1006],
])(
  "writes the %s minification filter and its r187 magnification partner",
  (minFilter, constant, magFilter) => {
    const native = nativeTexture({
      minFilter,
      mipmaps: minFilter.includes("-mipmap-"),
      filter: magFilter === 1003 ? "nearest" : "linear",
    });
    const actual = writeThreeTexture(native, undefined);
    expect(actual.minFilter).toBe(constant);
    expect(actual.magFilter).toBe(magFilter);
    expectSame(actual, r187(`${minFilter} filter`));
  },
);

it.each([
  ["r8unorm", 1028, 1009], // RedFormat, UnsignedByteType
  ["rg8unorm", 1030, 1009], // RGFormat, UnsignedByteType
  ["rgba8unorm", 1023, 1009], // RGBAFormat, UnsignedByteType
  ["rgba8uint", 1033, 1009], // RGBAIntegerFormat, UnsignedByteType
  ["rgba8sint", 1033, 1010], // RGBAIntegerFormat, ByteType
  ["rgba16float", 1023, 1016], // RGBAFormat, HalfFloatType
  ["rgba32float", 1023, 1015], // RGBAFormat, FloatType
])(
  "maps %s storage to r187's format and type constants",
  (format, expectedFormat, expectedType) => {
    const actual = writeThreeTexture(nativeTexture({ format }), undefined);
    expect([actual.format, actual.type]).toEqual([
      expectedFormat,
      expectedType,
    ]);
    expectSame(actual, r187(`${format} storage`));
  },
);

it("writes wrap as the two-element r187 array rather than two keys", () => {
  const actual = writeThreeTexture(
    nativeTexture({ wrapS: "mirrored-repeat", wrapT: "clamp-to-edge" }),
    undefined,
  );
  expect(actual.wrap).toEqual([1002, 1001]);
  expect(Array.isArray(actual.wrap)).toBe(true);
  expect(actual).not.toHaveProperty("wrapS");
  expect(actual).not.toHaveProperty("wrapT");
  expectSame(actual, r187("wrap modes"));
});

it("keeps internalFormat as an explicit null and rotation in radians", () => {
  const actual = writeThreeTexture(nativeTexture(), undefined, {
    uv: {
      offset: [0.3, -0.4],
      repeat: [-2, 0],
      center: [0, 0],
      rotation: 1.25,
    },
  });
  expect(Object.hasOwn(actual, "internalFormat")).toBe(true);
  expect(actual.internalFormat).toBeNull();
  expect(actual.rotation).toBe(1.25);
  // 1.25 radians is neither 1.25 degrees nor the degree value of that angle.
  expect(actual.rotation).not.toBeCloseTo((1.25 * 180) / Math.PI, 3);
  // A signed repeat survives: it is one of the reasons the writer takes the
  // authored parameters rather than decomposing the affine matrix.
  expect(actual.repeat).toEqual([-2, 0]);
  expect(actual.offset).toEqual([0.3, -0.4]);
  expectSame(actual, r187("signed transform"));
});

it("writes the metadata header r187 writes, including on a document call", () => {
  const native = nativeTexture();
  const metadata = r187("metadata");
  expect(writeThreeTexture(native).metadata).toEqual(metadata);
  const meta = { textures: {}, images: {} };
  expect(writeThreeTexture(native, meta).metadata).toEqual(metadata);
  // A string is r187's other root form, so it writes a fresh record too.
  expect(writeThreeTexture(native, "scene.json").metadata).toEqual(metadata);
});

it("returns the cached texture record on a second document call", () => {
  const meta = { textures: {}, images: {} };
  const native = nativeTexture();
  const first = writeThreeTexture(native, meta);
  const second = writeThreeTexture(native, meta);
  // r187's `if (meta.textures[this.uuid] !== undefined) return ...` hands back
  // the exact object, so two material slots sharing a map share one record.
  expect(second).toBe(first);
  expect(Object.keys(meta.textures)).toEqual([native.id]);
  expect(meta.textures[native.id]).toBe(first);
  // A different document is a different cache, and a root call never caches.
  expect(writeThreeTexture(native, { textures: {}, images: {} })).not.toBe(
    first,
  );
  expect(writeThreeTexture(native)).not.toBe(writeThreeTexture(native));
});

it.each([
  ["srgb", { colorSpace: "srgb" }, "srgb"],
  ["srgb-linear", { colorSpace: "linear" }, "srgb-linear"],
  ["no colour space", { colorSpaceJson: "" }, ""],
  ["colour role", { role: "color" }, "srgb"],
  ["data role", { role: "data" }, ""],
])("writes the %s colour space as r187's string", (name, options, expected) => {
  const actual = writeThreeTexture(nativeTexture(options), undefined);
  expect(actual.colorSpace).toBe(expected);
  expectSame(actual, r187(`${name} colour`));
});

it("writes a cube texture with r187's cube mapping and sampler defaults", () => {
  const native = nativeTexture({
    width: 1,
    height: 1,
    dimension: "cube",
    filter: "linear",
    minFilter: "linear-mipmap-linear",
    mipmaps: true,
  });
  const actual = writeThreeTexture(native, undefined);
  expect([actual.mapping, actual.wrap, actual.flipY]).toEqual([
    301,
    [1001, 1001],
    false,
  ]);
  // r187's `CubeTexture` subclasses the base `Texture`, not `DataTexture`, so
  // its sampler defaults are linear magnification and a trilinear min filter.
  expect([actual.magFilter, actual.minFilter]).toEqual([1006, 1008]);
  expectSame(actual, r187("cube"));
});

it("refuses storage r187 has no sampler constants for", () => {
  const native = nativeTexture({
    width: 4,
    height: 4,
    format: "bc7-rgba-unorm",
    levels: [new Uint8Array(16)],
  });
  expect(() => writeThreeTexture(native, undefined)).toThrow(
    /cannot represent/,
  );
});

it("writes the same sampler record for a scene backdrop the object writer generates", () => {
  // `Object3D.toJSON`'s extractFromCache strips `metadata` from every cached
  // texture, so the document table's entry has no header.
  const expected = r187("scene backdrop");

  const scene = new Scene();
  const native = new Texture({
    width: 2,
    height: 1,
    data: Uint8Array.of(11, 99, 24, 55, 7, 8, 9, 10),
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    filter: "nearest",
    minFilter: "nearest",
    colorSpace: "srgb",
  });
  try {
    setSceneTextureBackground(scene, native, { intensity: 1 });
    const actual = writeThreeObject(scene).textures[0];
    expect(actual).not.toHaveProperty("metadata");
    expect(comparable(actual)).toEqual(comparable(expected));
    expect(JSON.stringify(comparable(actual))).toBe(
      JSON.stringify(comparable(expected)),
    );
  } finally {
    native.dispose();
  }
});

it("documents the host-image Texture defaults fourJS does not hold", () => {
  // A bare r187 `Texture` wraps a host image: flipY true, unpackAlignment 4 and
  // a mip-aware default min filter. Every fourJS texture is CPU-backed, so the
  // writer emits the DataTexture shape the rows above pin — flipY false and
  // unpackAlignment 1. Recorded in docs/R187-TEXTURES.md; do not invent a
  // host-image branch only to match a shape fourJS cannot create.
  const actual = writeThreeTexture(nativeTexture(), undefined);
  expect([actual.flipY, actual.unpackAlignment]).toEqual([false, 1]);
});

it("writes a non-default mapping constant the caller supplies", () => {
  // The reader accepts 300, 303 and 304 for a 2D texture, so a caller can
  // hand the writer an equirect mapping for an environment-style 2D source.
  const actual = writeThreeTexture(nativeTexture(), undefined, {
    mapping: 303, // EquirectangularReflectionMapping
  });
  expect(actual.mapping).toBe(303);
  expectSame(actual, r187("equirectangular"));
});

it("re-exports parseThreeTextureResources sampler flags without changing omitted colour space", () => {
  const doc = r187("sampler flags");
  const resources = parseThreeTextureResources(doc);
  const imported = resources.resolveTexture(doc.textures[0].uuid);
  expectSame(writeThreeTexture(imported, undefined), doc.textures[0]);
  resources.dispose();
});

it("matches r187's non-default premultiplyAlpha, mipmapsAutoUpdate and normalized", () => {
  // r187 serialises each flag from the instance; fourJS carries the same three
  // fields on `TextureSource` so a non-default value survives import and export.
  expectSame(
    writeThreeTexture(
      nativeTexture({
        premultiplyAlpha: true,
        mipmapsAutoUpdate: false,
        normalized: true,
      }),
      undefined,
    ),
    r187("sampler flags").textures[0],
  );
});
