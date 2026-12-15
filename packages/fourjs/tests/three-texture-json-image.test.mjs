import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import * as T from "three";
import { Texture } from "@fourjs/render";
import { packThreeCubeFaces } from "../src/three-cube-faces.js";
import { parseThreeTextureResources, writeThreeTexture } from "../src/index.ts";

afterEach(() => vi.unstubAllGlobals());

/**
 * Image-table half of the r187 `Texture.toJSON` record (#1402b).
 *
 * Each row authors the same state twice — once on an r187 texture and
 * serialized with the real `toJSON()`, once on a native `Texture` and written
 * with `writeThreeTexture` — and compares the `image` source record and
 * `userData` the way the sampler suite compares its fields: field by field and
 * as `JSON.stringify` output, so a key fourJS drops or reorders fails even
 * though a key-by-key `toEqual` passes.
 *
 * `image` is an opaque identifier on both sides — fourJS mints `source-<n>`
 * per source object, r187 a random UUID per `TextureSource` — so a row checks
 * that the record's `image` is the UUID the document's image table actually
 * stores the source under, and compares the image records themselves, never
 * the UUID strings. The closing row reloads one written document through
 * r187's `ObjectLoader` and through `parseThreeTextureResources` and asserts
 * the decoded pixels match on both sides.
 */

/** Normalises the opaque UUIDs so two engines' texture records compare field by field, key order included. */
function normalized(record) {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      key,
      key === "uuid" ? "texture" : key === "image" ? "source" : value,
    ]),
  );
}

/** Asserts one fourJS texture record equals an r187 record, serialized key order included. */
function expectSameTexture(actual, reference) {
  expect(normalized(actual)).toEqual(normalized(reference));
  expect(JSON.stringify(normalized(actual))).toBe(
    JSON.stringify(normalized(reference)),
  );
}

/** Asserts one fourJS image record equals an r187 one; the UUIDs are opaque, the `url` is not. */
function expectSameImage(actual, reference) {
  expect(JSON.stringify(actual.url)).toBe(JSON.stringify(reference.url));
}

/** Aligns an r187 reference with an untagged fourJS texture (`srgb-linear` export). */
function linearR187DataTexture(...args) {
  const texture = new T.DataTexture(...args);
  texture.colorSpace = T.LinearSRGBColorSpace;
  return texture;
}

/** A native texture for the sampler state an r187 texture carries; RGBA8 unless `data` says otherwise. */
function nativeTexture({ width = 2, height = 2, data, ...source } = {}) {
  return new Texture({
    width,
    height,
    data: data ?? new Uint8Array(width * height * 4),
    ...source,
  });
}

/** Four distinct, non-constant RGBA8 texels. */
function texelBytes() {
  return Uint8Array.of(
    255,
    0,
    0,
    255,
    0,
    255,
    0,
    255,
    0,
    0,
    255,
    255,
    40,
    80,
    120,
    200,
  );
}

it("embeds a data texture's source pixels and resolves the image uuid", () => {
  const bytes = texelBytes();
  const reference = new T.DataTexture(bytes, 2, 2);
  reference.colorSpace = T.SRGBColorSpace;
  reference.wrapS = T.RepeatWrapping;
  reference.channel = 1;
  const refMeta = { textures: {}, images: {} };
  const refRecord = reference.toJSON(refMeta);
  const refImage = refMeta.images[refRecord.image];

  const native = nativeTexture({
    data: bytes,
    colorSpace: "srgb",
    wrapS: "repeat",
    filter: "nearest",
    minFilter: "nearest",
  });
  const meta = { textures: {}, images: {} };
  const actual = writeThreeTexture(native, meta, { channel: 1 });
  const actualImage = meta.images[actual.image];

  // The `image` value is the UUID the document's image table stores the
  // source under — on both engines, not a literal comparison of two opaque
  // identifiers.
  expect(actual.image).toBeTypeOf("string");
  expect(actual.image.length).toBeGreaterThan(0);
  expect(actualImage.uuid).toBe(actual.image);
  expect(refRecord.image).toBeTypeOf("string");
  expect(refImage.uuid).toBe(refRecord.image);
  expectSameTexture(actual, refRecord);
  expectSameImage(actualImage, refImage);
  // The embedded pixels are the authored texels.
  expect(actualImage.url.data).toEqual(Array.from(bytes));
  expect(actualImage.url.width).toBe(2);
  expect(actualImage.url.height).toBe(2);
  expect(actualImage.url.type).toBe("Uint8Array");

  // A root call writes the source UUID without an image table, as r187 does,
  // and the UUID belongs to the source, not to the document.
  const root = writeThreeTexture(native, undefined, { channel: 1 });
  expect(root.image).toBe(actual.image);
  expectSameTexture(root, reference.toJSON());
});

it("writes a shared source once and keeps its uuid across documents", () => {
  const bytes = texelBytes();
  // Both fourJS textures hold the same source object, so both records carry
  // the same sampler state and differ only in their own UUID.
  const source = {
    width: 2,
    height: 2,
    data: bytes,
    filter: "nearest",
    minFilter: "nearest",
  };
  const first = new Texture(source);
  const second = new Texture(source);
  const meta = { textures: {}, images: {} };
  const firstRecord = writeThreeTexture(first, meta);
  const imageRecord = meta.images[firstRecord.image];
  const secondRecord = writeThreeTexture(second, meta);
  expect(secondRecord).not.toBe(firstRecord);
  expect(secondRecord.image).toBe(firstRecord.image);
  expect(Object.keys(meta.images)).toEqual([firstRecord.image]);
  // r187's `if (meta.images[this.uuid] !== undefined) return ...` hands the
  // cached record back, so the second texture's write does not replace the
  // image entry with a fresh object.
  expect(meta.images[firstRecord.image]).toBe(imageRecord);
  // The texture cache still holds: a second call returns the same object and
  // writes no further image records.
  expect(writeThreeTexture(first, meta)).toBe(firstRecord);
  expect(Object.keys(meta.images)).toHaveLength(1);
  // r187's source UUID is a property of the source, not of the document.
  expect(writeThreeTexture(first, { textures: {}, images: {} }).image).toBe(
    firstRecord.image,
  );

  const refTexture = linearR187DataTexture(bytes, 2, 2);
  const refMeta = { textures: {}, images: {} };
  const refFirst = refTexture.toJSON(refMeta);
  // `Texture.clone` shares the source, so the clone serialises to a second
  // texture record pointing at the same image entry.
  const refSecond = refTexture.clone().toJSON(refMeta);
  expect(refSecond.image).toBe(refFirst.image);
  expect(Object.keys(refMeta.images)).toEqual([refFirst.image]);
  expectSameTexture(firstRecord, refFirst);
  expectSameTexture(secondRecord, refSecond);
  expectSameImage(
    meta.images[firstRecord.image],
    refMeta.images[refFirst.image],
  );
});

it("embeds a cube texture as six face records in three's orientation", () => {
  const faceBytes = Array.from({ length: 6 }, (_, face) =>
    Uint8Array.of(
      face + 1,
      10,
      20,
      255,
      30,
      face + 2,
      40,
      255,
      50,
      60,
      face + 3,
      255,
      70,
      80,
      90,
      255,
    ),
  );
  const refFaces = faceBytes.map((bytes) => {
    const face = new T.DataTexture(bytes, 2, 2);
    face.colorSpace = T.LinearSRGBColorSpace;
    return face;
  });
  const reference = new T.CubeTexture(refFaces);
  reference.colorSpace = T.LinearSRGBColorSpace;
  const refMeta = { textures: {}, images: {} };
  const refRecord = reference.toJSON(refMeta);
  const refImage = refMeta.images[refRecord.image];
  expect(Array.isArray(refImage.url)).toBe(true);

  // The native texels are the authored faces converted into fourJS's native
  // cube orientation; the writer converts them back, so the embedded records
  // are the authored faces again.
  const packed = packThreeCubeFaces(
    faceBytes.map((data) => ({ width: 2, height: 2, data })),
  );
  const native = nativeTexture({
    dimension: "cube",
    data: packed,
    filter: "linear",
    minFilter: "linear-mipmap-linear",
    mipmaps: true,
  });
  const meta = { textures: {}, images: {} };
  const actual = writeThreeTexture(native, meta);
  const actualImage = meta.images[actual.image];
  expect(Array.isArray(actualImage.url)).toBe(true);
  expectSameTexture(actual, refRecord);
  actualImage.url.forEach((face, i) => {
    expect(JSON.stringify(face)).toBe(JSON.stringify(refImage.url[i]));
    expect(face.data).toEqual(Array.from(faceBytes[i]));
  });

  // The fourJS reader resolves the embedded source back to the native texels.
  const doc = { textures: [actual], images: [actualImage] };
  const resources = parseThreeTextureResources(doc);
  try {
    const reloaded = resources.resolveTexture(actual.uuid);
    expect(reloaded.dimension).toBe("cube");
    expect([...reloaded.source.data]).toEqual(Array.from(packed));
  } finally {
    resources.dispose();
  }
});

it("embeds binary16 texels as r187's Uint16Array image data", () => {
  // Two texels of distinct half-representable component values.
  const words = Uint16Array.of(
    0x3800,
    0x3c00,
    0x0000,
    0xbc00,
    0x3400,
    0xb800,
    0x4000,
    0x4900,
  );
  const bytes = new Uint8Array(
    words.buffer,
    words.byteOffset,
    words.byteLength,
  );
  const reference = new T.DataTexture(
    words,
    2,
    1,
    T.RGBAFormat,
    T.HalfFloatType,
  );
  reference.colorSpace = T.LinearSRGBColorSpace;
  const refMeta = { textures: {}, images: {} };
  const refRecord = reference.toJSON(refMeta);
  const native = nativeTexture({
    height: 1,
    format: "rgba16float",
    data: bytes,
    filter: "nearest",
    minFilter: "nearest",
  });
  const meta = { textures: {}, images: {} };
  const actual = writeThreeTexture(native, meta);
  expectSameTexture(actual, refRecord);
  expectSameImage(meta.images[actual.image], refMeta.images[refRecord.image]);
  expect(meta.images[actual.image].url.type).toBe("Uint16Array");
});

it("writes non-empty userData and omits empty userData like r187", () => {
  const userData = { label: "albedo", revision: 3 };
  const reference = linearR187DataTexture(texelBytes(), 2, 2);
  reference.userData = userData;
  const native = nativeTexture({
    data: texelBytes(),
    filter: "nearest",
    minFilter: "nearest",
  });
  const meta = { textures: {}, images: {} };
  const actual = writeThreeTexture(native, meta, { userData });
  expect(actual.userData).toEqual(userData);
  // `userData` is the record's last key, after `unpackAlignment`.
  expectSameTexture(actual, reference.toJSON());
  // The record holds a copy: editing the caller's object afterwards cannot
  // change what the document carries.
  userData.label = "changed";
  expect(actual.userData).toEqual({ label: "albedo", revision: 3 });

  // An empty `userData` is omitted, whether absent or explicitly `{}`.
  const emptyReference = linearR187DataTexture(texelBytes(), 2, 2);
  emptyReference.userData = {};
  const emptyRecord = emptyReference.toJSON();
  expect(Object.hasOwn(emptyRecord, "userData")).toBe(false);
  const emptyActual = writeThreeTexture(native, undefined);
  expect(Object.hasOwn(emptyActual, "userData")).toBe(false);
  expectSameTexture(emptyActual, emptyRecord);
  expect(
    Object.hasOwn(
      writeThreeTexture(native, undefined, { userData: {} }),
      "userData",
    ),
  ).toBe(false);
});

it.each([
  ["rgba8uint", Uint8Array, T.UnsignedByteType],
  ["rgba8sint", Int8Array, T.ByteType],
])(
  "round-trips %s through r187 and native image tables",
  (format, ArrayType, type) => {
    vi.stubGlobal("HTMLImageElement", class {});
    const bytes = Uint8Array.of(42, 0, 127, 128, 255, 43).subarray(1, 5);
    const pixels = new ArrayType(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    );
    const reference = linearR187DataTexture(
      pixels,
      1,
      1,
      T.RGBAIntegerFormat,
      type,
    );
    const refMeta = { textures: {}, images: {} };
    const expected = reference.toJSON(refMeta);
    const meta = { textures: {}, images: {} };
    const actual = writeThreeTexture(
      nativeTexture({ width: 1, height: 1, format, data: bytes }),
      meta,
    );
    expectSameTexture(actual, expected);
    expectSameImage(meta.images[actual.image], refMeta.images[expected.image]);
    const loader = new T.ObjectLoader();
    const loaded = loader.parseTextures(
      [actual],
      loader.parseImages(Object.values(meta.images)),
    )[actual.uuid];
    expect(loaded.image.data).toEqual(pixels);
    expect(loaded.type).toBe(type);
    expect(loaded.format).toBe(T.RGBAIntegerFormat);
    const resources = parseThreeTextureResources({
      textures: [expected],
      images: Object.values(refMeta.images),
    });
    try {
      const native = resources.resolveTexture(expected.uuid);
      expect(native.format).toBe(format);
      expect(native.source.data).toEqual(bytes);
    } finally {
      resources.dispose();
      loaded.dispose();
      reference.dispose();
    }
  },
);

it("rejects invalid signed components and incompatible pixel formats", () => {
  const read = (value, format = T.RGBAIntegerFormat) =>
    parseThreeTextureResources({
      textures: [{ uuid: "t", image: "i", format, type: T.ByteType }],
      images: [
        {
          uuid: "i",
          url: {
            width: 1,
            height: 1,
            type: "Int8Array",
            data: [value, 0, 0, 0],
          },
        },
      ],
    });
  for (const value of [-129, 128, 0.5])
    expect(() => read(value)).toThrow(/component/);
  expect(() => read(0, T.RGBAFormat)).toThrow(/integer storage/);
});

it("preserves unaligned RGBA32F pixels across JSON and both r187 readers", () => {
  vi.stubGlobal("HTMLImageElement", class {});
  const pixels = Float32Array.of(
    1 + 2 ** -23,
    -(2 ** -149),
    1e30,
    1,
    -65505,
    3,
    0,
    1,
  );
  const bytes = new Uint8Array(pixels.byteLength + 2).subarray(1, -1);
  bytes.set(new Uint8Array(pixels.buffer));
  const native = nativeTexture({
    width: 1,
    height: 2,
    format: "rgba32float",
    data: bytes,
  });
  const reference = linearR187DataTexture(
    pixels,
    1,
    2,
    T.RGBAFormat,
    T.FloatType,
  );
  const refMeta = { textures: {}, images: {} };
  const expected = reference.toJSON(refMeta);
  const meta = { textures: {}, images: {} };
  const actual = writeThreeTexture(native, meta);
  expectSameTexture(actual, expected);
  const doc = JSON.parse(
    JSON.stringify({ textures: [actual], images: Object.values(meta.images) }),
  );
  const { fourJSFormat, ...url } = doc.images[0].url;
  expect(fourJSFormat).toBe("rgba32float");
  expectSameImage({ url }, refMeta.images[expected.image]);
  const loader = new T.ObjectLoader();
  const loaded = loader.parseTextures(
    doc.textures,
    loader.parseImages(doc.images),
  )[actual.uuid];
  expect(loaded.image.data).toEqual(pixels);
  expect(loaded.type).toBe(T.FloatType);
  const resources = parseThreeTextureResources(doc);
  const legacy = {
    textures: [{ ...expected, flipY: true }],
    images: Object.values(refMeta.images),
  };
  expect(() => parseThreeTextureResources(legacy)).toThrow(/binary16/);
  const preserved = parseThreeTextureResources(legacy, {
    preserveFloat32: true,
  });
  try {
    expect(resources.resolveTexture(actual.uuid).format).toBe("rgba32float");
    expect(resources.resolveTexture(actual.uuid).source.data).toEqual(bytes);
    const flipped = preserved.resolveTexture(expected.uuid);
    expect(flipped.format).toBe("rgba32float");
    expect(new Float32Array(flipped.source.data.buffer)).toEqual(
      Float32Array.of(...pixels.slice(4), ...pixels.slice(0, 4)),
    );
  } finally {
    resources.dispose();
    preserved.dispose();
    loaded.dispose();
    native.dispose();
    reference.dispose();
  }
});

it("rejects a full precision marker on incompatible storage", () => {
  const url = {
    type: "Float32Array",
    width: 1,
    height: 1,
    data: [1, 0, 0, 1],
    fourJSFormat: "rgba32float",
  };
  for (const invalid of [
    { ...url, type: "Uint8Array" },
    { ...url, dimension: "array" },
    { ...url, depth: 2 },
    Array(6).fill(url),
  ]) {
    expect(() =>
      parseThreeTextureResources({
        textures: [{ uuid: "t", image: "i", type: T.FloatType }],
        images: [{ uuid: "i", url: invalid }],
      }),
    ).toThrow(/RGBA32F/);
  }
});

it("rejects RGBA32F values that JSON or typed arrays would silently change", () => {
  const meta = { textures: {}, images: {} };
  for (const value of [Infinity, -Infinity, NaN, -0]) {
    const data = new Uint8Array(Float32Array.of(value, 0, 0, 1).buffer);
    const texture = nativeTexture({
      width: 1,
      height: 1,
      format: "rgba32float",
      data,
    });
    expect(() => writeThreeTexture(texture, meta)).toThrow(/component/);
    texture.dispose();
  }
  expect(meta).toEqual({ textures: {}, images: {} });
  for (const value of [Infinity, NaN, null, 1e50, 1e-60, 1 + 2 ** -24]) {
    const doc = {
      textures: [{ uuid: "t", image: "i", type: T.FloatType }],
      images: [
        {
          uuid: "i",
          url: {
            type: "Float32Array",
            width: 1,
            height: 1,
            data: [value, 0, 0, 1],
            fourJSFormat: "rgba32float",
          },
        },
      ],
    };
    expect(() => parseThreeTextureResources(doc)).toThrow(/binary32/);
  }
});

it("refuses to embed sources neither reader restores with the same texels", () => {
  const meta = { textures: {}, images: {} };
  // r187's `meta.images[this.uuid]` assumes both tables exist; fourJS says so
  // instead of letting the lookup fail.
  expect(() => writeThreeTexture(nativeTexture(), { textures: {} })).toThrow(
    /images table/,
  );
  // A texture with no CPU-side texels has nothing to embed.
  expect(() =>
    writeThreeTexture(new Texture({ width: 2, height: 2 }), meta),
  ).toThrow(/external Three texture/);
  // Authored cube mip levels are outside the base-face record r187 writes for
  // a cube.
  expect(() =>
    writeThreeTexture(
      nativeTexture({
        dimension: "cube",
        data: new Uint8Array(96),
        cubeMips: [new Uint8Array(24)],
        mipmaps: true,
      }),
      meta,
    ),
  ).toThrow(/external Three texture/);
  // A refused source leaves the document untouched, as r187's own evaluation
  // order does.
  expect(Object.keys(meta.images)).toEqual([]);
  expect(Object.keys(meta.textures)).toEqual([]);
});

it("reloads one written document through r187 ObjectLoader and the fourJS reader with matching pixels", () => {
  const bytes = texelBytes();
  const faceBytes = Array.from({ length: 6 }, (_, face) =>
    Uint8Array.of(
      200 - face,
      5,
      25,
      255,
      45,
      200 - face,
      65,
      255,
      85,
      105,
      125 - face,
      255,
      145,
      165,
      185,
      255,
    ),
  );
  const packed = packThreeCubeFaces(
    faceBytes.map((data) => ({ width: 2, height: 2, data })),
  );
  const source = {
    width: 2,
    height: 2,
    data: bytes,
    filter: "nearest",
    minFilter: "nearest",
  };
  const first = new Texture(source);
  const second = new Texture(source);
  const cube = nativeTexture({
    dimension: "cube",
    data: packed,
    filter: "linear",
    minFilter: "linear-mipmap-linear",
    mipmaps: true,
  });
  const meta = { textures: {}, images: {} };
  const firstRecord = writeThreeTexture(first, meta, {
    userData: { slot: "diffuse" },
  });
  const secondRecord = writeThreeTexture(second, meta);
  const cubeRecord = writeThreeTexture(cube, meta);
  expect(Object.keys(meta.images)).toHaveLength(2);

  const doc = {
    metadata: { version: 4.7, type: "Object", generator: "fourJS" },
    object: {
      uuid: "root",
      type: "Group",
      children: [
        { uuid: "mesh-a", type: "Mesh", geometry: "geo", material: "mat-a" },
        { uuid: "mesh-b", type: "Mesh", geometry: "geo", material: "mat-b" },
      ],
    },
    geometries: [
      {
        uuid: "geo",
        type: "BufferGeometry",
        data: {
          attributes: {
            position: {
              itemSize: 3,
              type: "Float32Array",
              array: [-1, -1, 0, 1, -1, 0, 0, 1, 0],
              normalized: false,
            },
          },
        },
      },
    ],
    materials: [
      { uuid: "mat-a", type: "MeshBasicMaterial", map: firstRecord.uuid },
      {
        uuid: "mat-b",
        type: "MeshStandardMaterial",
        map: secondRecord.uuid,
        envMap: cubeRecord.uuid,
      },
    ],
    textures: Object.values(meta.textures),
    images: Object.values(meta.images),
  };

  // `ObjectLoader.parseImages` touches the DOM `HTMLImageElement` global even
  // for embedded pixel tables; the host here has no DOM, and a stub keeps the
  // data-image branch.
  vi.stubGlobal("HTMLImageElement", class {});
  const loaded = new T.ObjectLoader().parse(doc);
  const rA = loaded.children[0].material.map;
  const rB = loaded.children[1].material.map;
  const rCube = loaded.children[1].material.envMap;
  expect(rA.userData).toEqual({ slot: "diffuse" });
  expect(rB.userData).toEqual({});
  // r187 resolves both texture records to one shared source instance.
  expect(rB.source).toBe(rA.source);
  expect([...rA.source.data.data]).toEqual(Array.from(bytes));
  expect([...rB.source.data.data]).toEqual(Array.from(bytes));
  expect(rCube.source.data).toHaveLength(6);
  rCube.source.data.forEach((face, i) =>
    expect([...face.image.data]).toEqual(Array.from(faceBytes[i])),
  );

  const resources = parseThreeTextureResources(doc);
  try {
    const fA = resources.resolveTexture(firstRecord.uuid);
    const fB = resources.resolveTexture(secondRecord.uuid);
    const fCube = resources.resolveTexture(cubeRecord.uuid);
    expect([...fA.source.data]).toEqual(Array.from(bytes));
    expect([...fB.source.data]).toEqual(Array.from(bytes));
    expect(fCube.dimension).toBe("cube");
    expect([...fCube.source.data]).toEqual(Array.from(packed));

    // The decoded pixels match across engines: r187's reloaded face texels
    // are the three-oriented form of fourJS's reloaded native texels, and the
    // conversion between the two is the writer's own face swap and reflection.
    const nativeFaces = Array.from({ length: 6 }, (_, i) => ({
      width: 2,
      height: 2,
      data: fCube.source.data.subarray(i * 16, (i + 1) * 16),
    }));
    const threeFaces = packThreeCubeFaces(nativeFaces);
    rCube.source.data.forEach((face, i) => {
      const converted = threeFaces.subarray(i * 16, (i + 1) * 16);
      expect([...face.image.data]).toEqual([...converted]);
    });
  } finally {
    resources.dispose();
  }
});

/**
 * Challenger rows (#1402b review). Each one attacks a claim the PR makes — in
 * its description, in `docs/R187-TEXTURES.md`, or in the writer's own
 * comments — rather than re-testing a row the packet already covers. A row
 * that fails names a defect; a row that passes is the evidence that the claim
 * holds under a state the packet's own fixture does not author.
 */

it("holds the shared-source contract when a second texture is built from the first's source object", () => {
  // The packet's shared-source row builds both textures from one source
  // literal. `new Texture(other.source)` is the engine's own way to share a
  // source by reference, so the same promise has to hold when the pairing
  // comes from the API rather than from the test's literal.
  const bytes = texelBytes();
  const original = new Texture({ width: 2, height: 2, data: bytes });
  const cloned = new Texture(original.source);
  expect(cloned.source).toBe(original.source);
  const meta = { textures: {}, images: {} };
  const first = writeThreeTexture(original, meta);
  const second = writeThreeTexture(cloned, meta);
  expect(second.image).toBe(first.image);
  expect(Object.keys(meta.images)).toEqual([first.image]);

  // r187's reference: `clone()` keeps `this.source`, so one image entry.
  const reference = linearR187DataTexture(bytes, 2, 2);
  const refMeta = { textures: {}, images: {} };
  const refFirst = reference.toJSON(refMeta);
  const refSecond = reference.clone().toJSON(refMeta);
  expect(refSecond.image).toBe(refFirst.image);
  expect(Object.keys(refMeta.images)).toEqual([refFirst.image]);
  expectSameImage(meta.images[first.image], refMeta.images[refFirst.image]);
});

it("keeps a shared source's cached image entry when the texels change between textures", () => {
  // r187's `TextureSource.toJSON` early-returns on `meta.images[uuid]`, so the
  // document's first image record wins even though the second texture now
  // holds different bytes. The writer has to do the same: a re-serialise that
  // overwrote the entry would make the first texture reload as the second's
  // pixels, which no pixel comparison of the packet's own rows would catch
  // because both sides author identical sources.
  const bytes = texelBytes();
  const source = { width: 2, height: 2, data: bytes };
  const first = new Texture(source);
  const second = new Texture(source);
  const meta = { textures: {}, images: {} };
  const firstRecord = writeThreeTexture(first, meta);
  const image = meta.images[firstRecord.image];
  const written = [...image.url.data];
  bytes[0] = 200;
  writeThreeTexture(second, meta);
  expect(meta.images[firstRecord.image]).toBe(image);
  expect(meta.images[firstRecord.image].url.data).toEqual(written);
  // r187 does the same with a mutated shared image.
  const reference = linearR187DataTexture(bytes, 2, 2);
  const refMeta = { textures: {}, images: {} };
  const refRecord = reference.toJSON(refMeta);
  const refImage = refMeta.images[refRecord.image];
  const refWritten = [...refImage.url.data];
  reference.source.data.data[0] = 7;
  reference.clone().toJSON(refMeta);
  expect(refMeta.images[refRecord.image]).toBe(refImage);
  expect(refMeta.images[refRecord.image].url.data).toEqual(refWritten);
});

it("leaves an already-populated document untouched when a later source is refused", () => {
  // The packet's refusal row only inspects an empty document. r187 evaluates
  // `this.source.toJSON(meta)` before caching, so a refusal cannot disturb
  // records an earlier texture already wrote either — that is the failure mode
  // a partial write would create and an empty-document assertion cannot see.
  const meta = { textures: {}, images: {} };
  const good = writeThreeTexture(nativeTexture({ data: texelBytes() }), meta);
  const before = JSON.stringify(meta);
  const refused = [
    new Texture({ width: 2, height: 2, format: "rgba8uint" }),
    new Texture({ width: 2, height: 2, format: "rgba32float" }),
    new Texture({ width: 2, height: 2 }),
  ];
  for (const texture of refused)
    expect(() => writeThreeTexture(texture, meta)).toThrow();
  expect(JSON.stringify(meta)).toBe(before);
  expect(Object.keys(meta.textures)).toEqual([good.uuid]);
  expect(Object.keys(meta.images)).toEqual([good.image]);
});

it("round-trips userData as a deep copy that a nested mutation cannot reach", () => {
  // The packet mutates only a top-level key, which a shallow `{ ...userData }`
  // would also survive. r187 assigns `this.userData` by reference, so its
  // record shares structure with the texture; fourJS has to copy instead, and
  // only a nested edit proves the copy is deep.
  const userData = { nested: { a: [1, { b: 2 }] }, list: [3] };
  const texture = nativeTexture({ data: texelBytes() });
  const actual = writeThreeTexture(texture, undefined, { userData });
  userData.nested.a[1].b = 99;
  userData.list.push(4);
  expect(actual.userData).toEqual({ nested: { a: [1, { b: 2 }] }, list: [3] });
  // `JSON.stringify` cannot distinguish a reference from a copy, so assert
  // identity separately.
  expect(actual.userData).not.toBe(userData);
  expect(actual.userData.nested).not.toBe(userData.nested);
});

it("embeds a 3x3 cube's six faces in face order, not only a square one", () => {
  // Both packet cube rows are 2x2, where a face is 16 bytes and a stride bug
  // that happened to be a power of two would still land on a boundary. A 3x3
  // face is 36 bytes and a marker texel at a distinct offset per face pins
  // which face went where and which orientation survived the swap.
  const stride = 3 * 3 * 4;
  const faces = Array.from({ length: 6 }, (_, face) => {
    const data = new Uint8Array(stride);
    data[face * 4] = 200 + face;
    data[stride - 1] = 255;
    return data;
  });
  const packed = packThreeCubeFaces(
    faces.map((data) => ({ width: 3, height: 3, data })),
  );
  const cube = nativeTexture({
    width: 3,
    height: 3,
    dimension: "cube",
    data: packed,
  });
  const meta = { textures: {}, images: {} };
  const actual = writeThreeTexture(cube, meta);
  const url = meta.images[actual.image].url;
  expect(Array.isArray(url)).toBe(true);
  expect(url).toHaveLength(6);
  url.forEach((face, i) => {
    expect(face.width).toBe(3);
    expect(face.height).toBe(3);
    expect(Object.keys(face)).toEqual(["data", "width", "height", "type"]);
    expect(face.data).toEqual(Array.from(faces[i]));
  });
  // And the fourJS reader restores the native texels, so the face order is not
  // only self-consistent.
  const resources = parseThreeTextureResources({
    textures: [actual],
    images: [meta.images[actual.image]],
  });
  try {
    expect([...resources.resolveTexture(actual.uuid).source.data]).toEqual(
      Array.from(packed),
    );
  } finally {
    resources.dispose();
  }
});

it("embeds all uncompressed formats and restores their storage", () => {
  const texelBytesFor = {
    r8unorm: (n) => new Uint8Array(n),
    rg8unorm: (n) => new Uint8Array(n * 2),
    rgba8unorm: (n) => new Uint8Array(n * 4),
    rgba8uint: (n) => new Uint8Array(n * 4),
    rgba8sint: (n) => new Uint8Array(n * 4),
    rgba16float: (n) => new Uint8Array(n * 8),
    rgba32float: (n) => new Uint8Array(n * 16),
  };
  for (const [format, bytes] of Object.entries(texelBytesFor)) {
    const texture = new Texture({
      width: 2,
      height: 2,
      format,
      ...(format === "rgba16float" || format === "rgba32float"
        ? { colorSpace: "linear" }
        : {}),
      filter: "nearest",
      minFilter: "nearest",
      data: bytes(4),
    });
    const meta = { textures: {}, images: {} };
    const record = writeThreeTexture(texture, meta);
    const resources = parseThreeTextureResources({
      textures: [record],
      images: Object.values(meta.images),
    });
    try {
      expect(resources.resolveTexture(record.uuid).format).toBe(format);
    } finally {
      resources.dispose();
      texture.dispose();
    }
  }
});

it("names a radiance cube's authored mip chain as a refusal instead of dropping it", () => {
  // `threeImageURL` refuses `source.cubeMips` because the base-face record
  // would silently drop the chain. A GGX-prefiltered environment keeps its
  // chain in `radianceMips` instead, and `Texture.cubeMips` reports it — the
  // refusal has to see it too, or a prefiltered environment writes six base
  // faces and reloads with no roughness levels at all.
  const texture = new Texture({
    width: 2,
    height: 2,
    dimension: "cube",
    format: "rgba16float",
    colorSpace: "linear",
    data: new Uint8Array(192).fill(1),
    radianceMips: [new Uint8Array(48).fill(2)],
    filter: "linear",
    minFilter: "linear-mipmap-linear",
    mipmaps: true,
  });
  expect(texture.cubeMips).toHaveLength(1);
  expect(texture.source.cubeMips).toBeUndefined();
  const meta = { textures: {}, images: {} };
  expect(() => writeThreeTexture(texture, meta)).toThrow(
    /external Three texture/,
  );
  expect(Object.keys(meta.images)).toEqual([]);
});

it("round-trips a narrow-channel cube through both readers at the alignment it writes", () => {
  // `unpackAlignment: 4` is justified in the source by "a fourJS cube is
  // always RGBA8 or RGBA16F". Narrow channels are native cube formats too, so
  // pin what a 2x2 R8 cube actually produces: six faces in three's order,
  // r187 decoding them to the written bytes, and the fourJS reader restoring
  // the native texels. A row-alignment regression would move one of those.
  const nativeBytes = Uint8Array.from({ length: 24 }, (_, i) => i + 1);
  const narrow = new Texture({
    width: 2,
    height: 2,
    dimension: "cube",
    format: "r8unorm",
    colorSpace: "linear",
    data: nativeBytes,
    filter: "nearest",
    minFilter: "nearest",
  });
  const meta = { textures: {}, images: {} };
  const actual = writeThreeTexture(narrow, meta);
  const url = meta.images[actual.image].url;
  expect(url).toHaveLength(6);
  const nativeFaces = Array.from({ length: 6 }, (_, face) => ({
    width: 2,
    height: 2,
    data: nativeBytes.subarray(face * 4, (face + 1) * 4),
  }));
  const threeOrdered = packThreeCubeFaces(nativeFaces);
  url.forEach((face, i) =>
    expect(face.data).toEqual([...threeOrdered.subarray(i * 4, (i + 1) * 4)]),
  );

  vi.stubGlobal("HTMLImageElement", class {});
  const doc = {
    metadata: { version: 4.7, type: "Object", generator: "fourJS" },
    object: {
      uuid: "root",
      type: "Scene",
      children: [
        { uuid: "mesh", type: "Mesh", geometry: "geo", material: "mat" },
      ],
    },
    geometries: [
      {
        uuid: "geo",
        type: "BufferGeometry",
        data: {
          attributes: {
            position: {
              itemSize: 3,
              type: "Float32Array",
              array: [0, 0, 0, 1, 0, 0, 0, 1, 0],
              normalized: false,
            },
          },
        },
      },
    ],
    materials: [
      { uuid: "mat", type: "MeshBasicMaterial", envMap: actual.uuid },
    ],
    textures: [actual],
    images: [meta.images[actual.image]],
  };
  const loaded = new T.ObjectLoader().parse(doc);
  const cube = loaded.children[0].material.envMap;
  expect(cube.isCubeTexture).toBe(true);
  cube.image.forEach((face, i) =>
    expect([...face.image.data]).toEqual([
      ...threeOrdered.subarray(i * 4, (i + 1) * 4),
    ]),
  );

  const resources = parseThreeTextureResources({
    textures: [actual],
    images: [meta.images[actual.image]],
  });
  try {
    const back = resources.resolveTexture(actual.uuid);
    expect(back.format).toBe("r8unorm");
    expect([...back.source.data]).toEqual([...nativeBytes]);
  } finally {
    resources.dispose();
  }
});

it("matches r187 DataArrayTexture and Data3DTexture JSON and still loads in ObjectLoader", () => {
  // r187 `serializeImage` writes `{ data, width, height, type }` and drops
  // `depth`. fourJS keeps those four keys identical, then adds `depth` so
  // `readImage` can accept `width×height×depth×channels` bytes and a
  // fourJS-only `dimension` so array and 3D reload as the right kind. Extra
  // keys must not break r187 `ObjectLoader`: `deserializeImage` copies only
  // `data`/`width`/`height`/`type`.
  const layers = 2;
  const bytes = Uint8Array.from(
    { length: 2 * 2 * layers * 4 },
    (_, i) => (i * 17) % 251,
  );
  const Reference = {
    array: T.DataArrayTexture,
    "3d": T.Data3DTexture,
  };
  for (const dimension of ["array", "3d"]) {
    const reference = new Reference[dimension](bytes, 2, 2, layers);
    reference.colorSpace = T.LinearSRGBColorSpace;
    const refMeta = { textures: {}, images: {} };
    const refRecord = reference.toJSON(refMeta);
    const refUrl = refMeta.images[refRecord.image].url;
    expect(Object.keys(refUrl)).toEqual(["data", "width", "height", "type"]);

    const texture = new Texture({
      width: 2,
      height: 2,
      dimension,
      depth: layers,
      data: bytes,
      colorSpace: "linear",
      filter: "nearest",
      minFilter: "nearest",
    });
    const meta = { textures: {}, images: {} };
    const record = writeThreeTexture(texture, meta);
    const url = meta.images[record.image].url;
    expectSameTexture(record, refRecord);
    expect(url.data).toEqual(refUrl.data);
    expect(url.width).toBe(refUrl.width);
    expect(url.height).toBe(refUrl.height);
    expect(url.type).toBe(refUrl.type);
    expect(url.depth).toBe(layers);
    expect(url.dimension).toBe(dimension);
    expect(Object.keys(url)).toEqual([
      "data",
      "width",
      "height",
      "type",
      "depth",
      "dimension",
    ]);

    vi.stubGlobal("HTMLImageElement", class {});
    const doc = {
      metadata: { version: 4.7, type: "Object", generator: "fourJS" },
      object: {
        uuid: "root",
        type: "Scene",
        children: [
          { uuid: "mesh", type: "Mesh", geometry: "geo", material: "mat" },
        ],
      },
      geometries: [
        {
          uuid: "geo",
          type: "BufferGeometry",
          data: {
            attributes: {
              position: {
                itemSize: 3,
                type: "Float32Array",
                array: [0, 0, 0, 1, 0, 0, 0, 1, 0],
                normalized: false,
              },
            },
          },
        },
      ],
      materials: [{ uuid: "mat", type: "MeshBasicMaterial", map: record.uuid }],
      textures: [record],
      images: [meta.images[record.image]],
    };
    const loaded = new T.ObjectLoader().parse(doc);
    const map = loaded.children[0].material.map;
    expect(map.isDataTexture).toBe(true);
    expect([...map.source.data.data]).toEqual(Array.from(bytes));

    const resources = parseThreeTextureResources({
      textures: [record],
      images: [meta.images[record.image]],
    });
    try {
      const back = resources.resolveTexture(record.uuid);
      expect(back.dimension).toBe(dimension);
      expect(back.depth).toBe(layers);
      expect([...back.source.data]).toEqual(Array.from(bytes));
    } finally {
      resources.dispose();
      texture.dispose();
    }
  }
});

it("matches r187's texture `name`, or names the omission in R187-TEXTURES.md", () => {
  // The PR's close condition, in its own words: "every key r187 `Texture.toJSON`
  // writes is either matched or named in docs/R187-TEXTURES.md". `name` is one
  // of those keys. The default case holds — r187's own default is `""` and the
  // writer emits `""` — but a texture that carries an authored name serialises
  // as unnamed, and the docs' Divergences section lists `flipY`,
  // `unpackAlignment`, the min filter and the refused storages without ever
  // mentioning `name`. So an importer loses an authored name and nothing warns
  // them, which is the one thing the close condition rules out.
  const reference = linearR187DataTexture(texelBytes(), 2, 2);
  const refDefault = reference.toJSON();
  const native = nativeTexture({
    data: texelBytes(),
    filter: "nearest",
    minFilter: "nearest",
  });
  const actual = writeThreeTexture(native);
  // Field-complete: the record has every key r187 writes.
  expect(Object.keys(actual)).toEqual(Object.keys(refDefault));
  // Unnamed textures agree with r187.
  expect(actual.name).toBe(refDefault.name);

  // A named one must either survive or be documented as lost. The docs already
  // use the word "name" once, in "written after `name` in r187's key order", so
  // the check is scoped to the section that documents lost fields — a passing
  // mention elsewhere is not documentation of the omission.
  reference.name = "albedo-map";
  const namedRef = reference.toJSON();
  const namedNative = nativeTexture({
    data: texelBytes(),
    name: "albedo-map",
    filter: "nearest",
    minFilter: "nearest",
  });
  const namedActual = writeThreeTexture(namedNative);
  expect(namedActual.name).toBe("albedo-map");
  const namedMeta = { textures: {}, images: {} };
  const namedDoc = writeThreeTexture(namedNative, namedMeta);
  const namedResources = parseThreeTextureResources({
    textures: [namedDoc],
    images: [namedMeta.images[namedDoc.image]],
  });
  try {
    expect(namedResources.resolveTexture(namedDoc.uuid).name).toBe(
      "albedo-map",
    );
  } finally {
    namedResources.dispose();
  }
  const docs = readFileSync(
    new URL("../../../docs/R187-TEXTURES.md", import.meta.url),
    "utf8",
  );
  const divergences = docs.slice(docs.indexOf("### Divergences"));
  expect(divergences).not.toBe("");
  // Field names in this doc are quoted in backticks (`flipY`, `userData`); the
  // bare word "name" also appears as a verb, so match the quoted form only.
  const documented = /`name`/.test(divergences);
  expect(namedActual.name === namedRef.name || documented).toBe(true);
});
