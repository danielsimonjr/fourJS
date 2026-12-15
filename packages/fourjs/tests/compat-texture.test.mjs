import * as T from "three";
import { it, expect } from "vitest";
import { Vector2, Vector3 } from "@fourjs/math";
import * as M from "../src/compat/texture.js";
import { MeshBasicMaterial } from "../src/compat/basic.js";
import {
  MeshStandardMaterial,
  MeshPhysicalMaterial,
} from "../src/compat/standard.js";

function compare(actual, ref) {
  const meta = { textures: {}, images: {} },
    expected = { textures: {}, images: {} };
  const doc = actual.toJSON(meta),
    json = ref.toJSON(expected);
  expect({ ...doc, uuid: ref.uuid, image: ref.source.uuid }).toEqual(json);
  expect(meta.textures[actual.uuid]).toBe(doc);
  expect(meta.images[actual.source.uuid].url).toEqual(
    expected.images[ref.source.uuid].url,
  );
  expect(actual.source.getSize(new Vector3()).toArray()).toEqual(
    ref.source.getSize(new T.Vector3()).toArray(),
  );
}
it("binds shared RGBA bytes with separate native samplers and publishes regional edits", () => {
  const pixels = Uint8Array.from({ length: 16 }, (_, i) => i);
  const ref = new T.DataTexture(pixels, 2, 2);
  const image = new M.DataTexture(pixels, 2, 2);
  const material = new MeshBasicMaterial({ map: image });
  const native = material.native.map;
  expect(native).toBe(image.native);
  compare(image, ref);
  const last = native.version;
  ref.addUpdateRange(5, 2);
  image.addUpdateRange(5, 2);
  pixels[5] = 111;
  ref.needsUpdate = image.needsUpdate = true;
  expect(image.version).toBe(ref.version);
  expect(native.getDirtyRegion(last)).toMatchObject({
    x: 1,
    y: 0,
    width: 1,
    height: 1,
  });
  expect(native.data[5]).toBe(111);
  ref.clearUpdateRanges();
  image.clearUpdateRanges();
  const clone = image.clone(),
    expected = ref.clone();
  compare(clone, expected);
  expect(clone.source).toBe(image.source);
  expect(clone.native).not.toBe(image.native);
  const options = {
    flipY: true,
    wrapS: T.RepeatWrapping,
    wrapT: T.MirroredRepeatWrapping,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    colorSpace: T.SRGBColorSpace,
    anisotropy: 2,
  };
  clone.setValues(options);
  expected.setValues(options);
  clone.needsUpdate = expected.needsUpdate = true;
  compare(clone, expected);
  expect(clone.native).toMatchObject({
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    minFilter: "linear",
    filter: "linear",
    colorSpace: "srgb",
    anisotropy: 2,
  });
  expect(clone.native.data.slice(0, 8)).toEqual(pixels.slice(8));
  expect(native.filter).toBe("nearest");
  for (const Mat of [MeshStandardMaterial, MeshPhysicalMaterial]) {
    const m = new Mat({ map: clone });
    expect(m.native.map).toBe(clone.native);
    expect(m.toJSON().map).toBe(clone.uuid);
    m.map = null;
    expect(m.native.map).toBeNull();
    m.dispose();
  }
  material.dispose();
  expect(native.disposed).toBe(false);
  for (const value of [clone, expected, image, ref]) value.dispose();
  expect(native.disposed).toBe(true);
});

it("matches direct texture transforms, including exact mirrored boundaries", () => {
  const pixels = {
    width: 2,
    height: 1,
    data: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8),
  };
  const image = new M.Texture(pixels);
  const ref = new T.Texture(pixels);
  compare(image, ref);
  image.wrapS = ref.wrapS = M.MirroredRepeatWrapping;
  image.wrapT = ref.wrapT = M.RepeatWrapping;
  for (const angle of [0, 0.31]) {
    image.rotation = ref.rotation = angle;
    image.updateMatrix();
    ref.updateMatrix();
    for (const x of [-3, -1, 0, 1, 1.5, 3]) {
      const a = image.transformUv(new Vector2(x, 1.75));
      const b = ref.transformUv(new T.Vector2(x, 1.75));
      expect(a.x).toBeCloseTo(b.x, 12);
      expect(a.y).toBeCloseTo(b.y, 12);
    }
  }
  expect(image.native).toMatchObject({
    mipmaps: true,
    filter: "linear",
    minFilter: "linear-mipmap-linear",
  });
  image.dispose();
  ref.dispose();
});

it("validates byte channels on upload and keeps the bound texture alive across image replacement", () => {
  for (const [format, channels, expected] of [
    [M.RedFormat, 1, "r8unorm"],
    [M.RGFormat, 2, "rg8unorm"],
    [M.RGBFormat, 3, "rgba8unorm"],
    [M.RGBAFormat, 4, "rgba8unorm"],
  ]) {
    const tex = new M.DataTexture(new Uint8Array(channels), 1, 1, format);
    const native = tex.native;
    expect(native.format).toBe(expected);
    tex.image = { data: new Uint8Array(2 * channels), width: 2, height: 1 };
    tex.needsUpdate = true;
    expect(native.width).toBe(2);
    expect(tex.native).toBe(native);
    if (channels === 3) expect(native.data[3]).toBe(255);
    tex.dispose();
  }
  expect(() => new M.DataTexture(new Uint8Array(3), 1, 1).native).toThrow();
  expect(
    () =>
      new M.DataTexture(new Uint8Array(4), 1, 1, M.RGBAFormat, T.FloatType)
        .native,
  ).toThrow(/byte/);
});

it("defers native allocation for empty textures and serializes a shared source once", () => {
  const image = new M.Texture();
  const ref = new T.Texture();
  expect([image.width, image.height, image.depth]).toEqual([
    ref.width,
    ref.height,
    ref.depth,
  ]);
  expect(image.source.getSize(new Vector3()).toArray()).toEqual(
    ref.source.getSize(new T.Vector3()).toArray(),
  );
  expect(image.source.toJSON()).toEqual({ uuid: image.source.uuid, url: "" });
  expect(image.toJSON().image).toBe(image.source.uuid);
  expect(image.native).toMatchObject({ width: 1, height: 1, data: null });
  image.needsUpdate = false;
  image.source.needsUpdate = false;
  expect(image.version).toBe(ref.version);
  expect(image.source.version).toBe(ref.source.version);
  image.userData = { custom: { name: "albedo" } };
  image.image = { width: 2, height: 3, data: new Uint8Array(24) };
  image.needsUpdate = true;
  expect([image.native.width, image.native.height]).toEqual([
    image.width,
    image.height,
  ]);
  const clone = image.clone();
  expect(clone.uuid).not.toBe(image.uuid);
  const meta = { images: {}, textures: {} };
  const doc = image.toJSON(meta);
  expect(image.toJSON(meta)).toBe(doc);
  expect(doc.userData).toEqual(image.userData);
  const second = clone.toJSON(meta);
  expect(doc.image).toBe(second.image);
  expect(Object.keys(meta.images)).toEqual([image.source.uuid]);
  expect(image.source.toJSON(meta)).toBe(meta.images[doc.image]);
  clone.userData.custom.name = "clone";
  expect(image.userData.custom.name).toBe("albedo");
  const empty = new M.DataTexture(null, 4, 2);
  expect(empty.native).toMatchObject({ width: 4, height: 2, data: null });
  const disposed = new M.Texture();
  disposed.dispose();
  expect(() => disposed.native).toThrow(/disposed/);
  expect(() => new M.DataTexture(new Float32Array(4)).native).toThrow(
    /Uint8Array/,
  );
  const handle = image.native;
  for (const value of [image, ref, empty, clone]) value.dispose();
  expect(image.native).toBe(handle);
  expect(handle.disposed).toBe(true);
});

it("preserves out-of-range UVs without UV mapping and mirrors Y before the optional flip", () => {
  const actual = new M.DataTexture();
  const ref = new T.DataTexture();
  ref.wrapT = actual.wrapT = T.MirroredRepeatWrapping;
  for (const mapping of [T.UVMapping, T.EquirectangularReflectionMapping]) {
    ref.mapping = actual.mapping = mapping;
    for (const y of [-3, -1, 0, 1, 3, 3.5]) {
      const uv = new Vector2(1.1, y);
      expect(actual.transformUv(uv)).toBe(uv);
      expect(uv.toArray()).toEqual(
        ref.transformUv(new T.Vector2(1.1, y)).toArray(),
      );
    }
  }
  ref.dispose();
  actual.dispose();
});
