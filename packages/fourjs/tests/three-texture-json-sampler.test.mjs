import { expect, it } from "vitest";
import * as T from "three";
import { Scene } from "@fourjs/scene";
import { Texture, setSceneTextureBackground } from "@fourjs/render";
import {
  parseThreeTextureResources,
  writeThreeObject,
  writeThreeTexture,
} from "../src/index.ts";

/**
 * Sampler and format half of the r187 `Texture.toJSON` record (#1402a).
 *
 * Each row authors the same state twice — once on an r187 texture and
 * serialized with the real `toJSON()`, once on a native `Texture` and written
 * with `writeThreeTexture` — and compares every field r187 writes. The two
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
function expectSame(actual, reference) {
  const expected = comparable(reference.toJSON());
  expect(comparable(actual)).toEqual(expected);
  expect(JSON.stringify(comparable(actual))).toBe(JSON.stringify(expected));
}

/** Aligns an r187 reference with an untagged fourJS texture (`srgb-linear` export). */
function linearR187DataTexture(...args) {
  const texture = new T.DataTexture(...args);
  texture.colorSpace = T.LinearSRGBColorSpace;
  return texture;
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

/** r187's authored offset/repeat/center/rotation as the writer's `uv` argument. */
function uvOf(texture) {
  return {
    offset: [texture.offset.x, texture.offset.y],
    repeat: [texture.repeat.x, texture.repeat.y],
    center: [texture.center.x, texture.center.y],
    rotation: texture.rotation,
  };
}

it("matches every r187 sampler and format field for an authored DataTexture", () => {
  const reference = new T.DataTexture(
    new Uint8Array(8),
    2,
    1,
    T.RGBAFormat,
    T.UnsignedByteType,
  );
  reference.offset.set(0.25, -0.5);
  reference.repeat.set(3, -2);
  reference.center.set(0.1, 0.8);
  reference.rotation = 0.9;
  reference.channel = 2;
  reference.wrapS = T.RepeatWrapping;
  reference.wrapT = T.MirroredRepeatWrapping;
  reference.colorSpace = T.SRGBColorSpace;
  reference.minFilter = T.LinearMipmapNearestFilter;
  reference.magFilter = T.LinearFilter;
  reference.generateMipmaps = true;
  reference.anisotropy = 4;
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
    uv: uvOf(reference),
    channel: 2,
  });
  expect(actual.uuid).toBe(native.id);
  expectSame(actual, reference);
});

it.each([
  ["nearest", T.NearestFilter, T.NearestFilter],
  ["nearest-mipmap-nearest", T.NearestMipmapNearestFilter, T.NearestFilter],
  ["nearest-mipmap-linear", T.NearestMipmapLinearFilter, T.NearestFilter],
  ["linear", T.LinearFilter, T.LinearFilter],
  ["linear-mipmap-nearest", T.LinearMipmapNearestFilter, T.LinearFilter],
  ["linear-mipmap-linear", T.LinearMipmapLinearFilter, T.LinearFilter],
])(
  "writes the %s minification filter and its r187 magnification partner",
  (minFilter, constant, magFilter) => {
    const reference = linearR187DataTexture(new Uint8Array(8), 2, 1);
    reference.minFilter = constant;
    reference.magFilter = magFilter;
    reference.generateMipmaps = minFilter.includes("-mipmap-");
    const native = nativeTexture({
      minFilter,
      mipmaps: reference.generateMipmaps,
      filter: magFilter === T.NearestFilter ? "nearest" : "linear",
    });
    const actual = writeThreeTexture(native, undefined);
    expect(actual.minFilter).toBe(constant);
    expect(actual.magFilter).toBe(magFilter);
    expectSame(actual, reference);
  },
);

it.each([
  ["r8unorm", T.RedFormat, T.UnsignedByteType, 1028, 1009],
  ["rg8unorm", T.RGFormat, T.UnsignedByteType, 1030, 1009],
  ["rgba8unorm", T.RGBAFormat, T.UnsignedByteType, 1023, 1009],
  ["rgba8uint", T.RGBAIntegerFormat, T.UnsignedByteType, 1033, 1009],
  ["rgba8sint", T.RGBAIntegerFormat, T.ByteType, 1033, 1010],
  ["rgba16float", T.RGBAFormat, T.HalfFloatType, 1023, 1016],
  ["rgba32float", T.RGBAFormat, T.FloatType, 1023, 1015],
])(
  "maps %s storage to r187's format and type constants",
  (format, r187Format, r187Type, expectedFormat, expectedType) => {
    const reference = linearR187DataTexture(
      new Uint8Array(8),
      2,
      1,
      r187Format,
      r187Type,
    );
    const actual = writeThreeTexture(nativeTexture({ format }), undefined);
    expect([actual.format, actual.type]).toEqual([
      expectedFormat,
      expectedType,
    ]);
    expectSame(actual, reference);
  },
);

it("writes wrap as the two-element r187 array rather than two keys", () => {
  const reference = linearR187DataTexture(new Uint8Array(8), 2, 1);
  reference.wrapS = T.MirroredRepeatWrapping;
  reference.wrapT = T.ClampToEdgeWrapping;
  const actual = writeThreeTexture(
    nativeTexture({ wrapS: "mirrored-repeat", wrapT: "clamp-to-edge" }),
    undefined,
  );
  expect(actual.wrap).toEqual([1002, 1001]);
  expect(Array.isArray(actual.wrap)).toBe(true);
  expect(actual).not.toHaveProperty("wrapS");
  expect(actual).not.toHaveProperty("wrapT");
  expectSame(actual, reference);
});

it("keeps internalFormat as an explicit null and rotation in radians", () => {
  const reference = linearR187DataTexture(new Uint8Array(8), 2, 1);
  reference.rotation = 1.25;
  reference.offset.set(0.3, -0.4);
  reference.repeat.set(-2, 0);
  const actual = writeThreeTexture(nativeTexture(), undefined, {
    uv: uvOf(reference),
  });
  expect(Object.hasOwn(actual, "internalFormat")).toBe(true);
  expect(actual.internalFormat).toBeNull();
  expect(Object.hasOwn(reference.toJSON(), "internalFormat")).toBe(true);
  expect(actual.rotation).toBe(1.25);
  // 1.25 radians is neither 1.25 degrees nor the degree value of that angle.
  expect(actual.rotation).not.toBeCloseTo((1.25 * 180) / Math.PI, 3);
  // A signed repeat survives: it is one of the reasons the writer takes the
  // authored parameters rather than decomposing the affine matrix.
  expect(actual.repeat).toEqual([-2, 0]);
  expect(actual.offset).toEqual([0.3, -0.4]);
  expectSame(actual, reference);
});

it("writes the metadata header r187 writes, including on a document call", () => {
  const native = nativeTexture();
  const template = new T.DataTexture(new Uint8Array(8), 2, 1).toJSON();
  expect(writeThreeTexture(native).metadata).toEqual(template.metadata);
  const meta = { textures: {}, images: {} };
  expect(writeThreeTexture(native, meta).metadata).toEqual(template.metadata);
  // A string is r187's other root form, so it writes a fresh record too.
  expect(writeThreeTexture(native, "scene.json").metadata).toEqual(
    template.metadata,
  );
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
  ["srgb", T.SRGBColorSpace, { colorSpace: "srgb" }, "srgb"],
  [
    "srgb-linear",
    T.LinearSRGBColorSpace,
    { colorSpace: "linear" },
    "srgb-linear",
  ],
  ["no colour space", T.NoColorSpace, { colorSpaceJson: "" }, ""],
  ["colour role", T.SRGBColorSpace, { role: "color" }, "srgb"],
  ["data role", T.NoColorSpace, { role: "data" }, ""],
])(
  "writes the %s colour space as r187's string",
  (_name, r187Space, options, expected) => {
    const reference = new T.DataTexture(new Uint8Array(8), 2, 1);
    reference.colorSpace = r187Space;
    const actual = writeThreeTexture(nativeTexture(options), undefined);
    expect(actual.colorSpace).toBe(expected);
    expectSame(actual, reference);
  },
);

it("writes a cube texture with r187's cube mapping and sampler defaults", () => {
  const faces = Array.from(
    { length: 6 },
    () => new T.DataTexture(new Uint8Array(4), 1, 1),
  );
  const reference = new T.CubeTexture(faces);
  reference.colorSpace = T.LinearSRGBColorSpace;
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
  expect([actual.magFilter, actual.minFilter]).toEqual([
    T.LinearFilter,
    T.LinearMipmapLinearFilter,
  ]);
  expectSame(actual, reference);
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
  const reference = new T.Scene();
  const backdrop = new T.DataTexture(
    Uint8Array.of(11, 99, 24, 55, 7, 8, 9, 10),
    2,
    1,
    T.RGBAFormat,
    T.UnsignedByteType,
  );
  backdrop.colorSpace = T.SRGBColorSpace;
  backdrop.wrapS = T.RepeatWrapping;
  backdrop.wrapT = T.MirroredRepeatWrapping;
  reference.background = backdrop;
  // `Object3D.toJSON`'s extractFromCache strips `metadata` from every cached
  // texture, so the document table's entry has no header.
  const expected = reference.toJSON().textures[0];
  expect(expected.metadata).toBeUndefined();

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
  const host = new T.Texture().toJSON();
  const actual = writeThreeTexture(nativeTexture(), undefined);
  expect([host.flipY, host.unpackAlignment, host.minFilter]).toEqual([
    true,
    4,
    T.LinearMipmapLinearFilter,
  ]);
  expect([actual.flipY, actual.unpackAlignment]).toEqual([false, 1]);
});

it("writes a non-default mapping constant the caller supplies", () => {
  // The reader accepts 300, 303 and 304 for a 2D texture, so a caller can
  // hand the writer an equirect mapping for an environment-style 2D source.
  const reference = linearR187DataTexture(new Uint8Array(8), 2, 1);
  reference.mapping = T.EquirectangularReflectionMapping;
  const actual = writeThreeTexture(nativeTexture(), undefined, {
    mapping: T.EquirectangularReflectionMapping,
  });
  expect(actual.mapping).toBe(303);
  expectSame(actual, reference);
});

it("re-exports parseThreeTextureResources sampler flags without changing omitted colour space", () => {
  const reference = linearR187DataTexture(new Uint8Array(8), 2, 1);
  reference.premultiplyAlpha = true;
  reference.mipmapsAutoUpdate = false;
  reference.normalized = true;
  const resources = parseThreeTextureResources({
    textures: [reference.toJSON()],
    images: [reference.source.toJSON()],
  });
  const imported = resources.resolveTexture(reference.uuid);
  expectSame(writeThreeTexture(imported, undefined), reference);
  resources.dispose();
});

it("matches r187's non-default premultiplyAlpha, mipmapsAutoUpdate and normalized", () => {
  // r187 serialises each flag from the instance; fourJS carries the same three
  // fields on `TextureSource` so a non-default value survives import and export.
  const reference = linearR187DataTexture(new Uint8Array(8), 2, 1);
  reference.premultiplyAlpha = true;
  reference.mipmapsAutoUpdate = false;
  reference.normalized = true;
  expectSame(
    writeThreeTexture(
      nativeTexture({
        premultiplyAlpha: true,
        mipmapsAutoUpdate: false,
        normalized: true,
      }),
      undefined,
    ),
    reference,
  );
});
