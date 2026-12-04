import { afterEach, expect, it, vi } from "vitest";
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

it("refuses to embed sources neither reader restores with the same texels", () => {
  const meta = { textures: {}, images: {} };
  // r187's `meta.images[this.uuid]` assumes both tables exist; fourJS says so
  // instead of letting the lookup fail.
  expect(() => writeThreeTexture(nativeTexture(), { textures: {} })).toThrow(
    /images table/,
  );
  // r187's integer format constant has no pixel-format entry in the Three
  // reader's table, so an embedded record cannot reload.
  expect(() =>
    writeThreeTexture(nativeTexture({ format: "rgba8uint" }), meta),
  ).toThrow(/external Three texture/);
  expect(() =>
    writeThreeTexture(nativeTexture({ format: "rgba8sint" }), meta),
  ).toThrow(/external Three texture/);
  // The reader restores embedded float32 texels at binary16 precision, so an
  // embedded record would not reload as the same pixels.
  expect(() =>
    writeThreeTexture(
      nativeTexture({ format: "rgba32float", data: new Uint8Array(64) }),
      meta,
    ),
  ).toThrow(/external Three texture/);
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
