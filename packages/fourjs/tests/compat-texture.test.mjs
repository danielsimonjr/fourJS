import { it, expect } from "vitest";
import { Vector2, Vector3 } from "@fourjs/math";
import * as M from "../src/compat/texture.js";
import { MeshBasicMaterial } from "../src/compat/basic.js";
import {
  MeshStandardMaterial,
  MeshPhysicalMaterial,
} from "../src/compat/standard.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function compare(actual, { json, url, size }) {
  const meta = { textures: {}, images: {} };
  const doc = actual.toJSON(meta);
  expect({ ...doc, uuid: json.uuid, image: json.image }).toEqual(json);
  expect(meta.textures[actual.uuid]).toBe(doc);
  expect(meta.images[actual.source.uuid].url).toEqual(url);
  expect(actual.source.getSize(new Vector3()).toArray()).toEqual(size);
}
it("binds shared RGBA bytes with separate native samplers and publishes regional edits", () => {
  const r187 = recording.inOrder("shared bytes");
  const pixels = Uint8Array.from({ length: 16 }, (_, i) => i);
  const image = new M.DataTexture(pixels, 2, 2);
  const material = new MeshBasicMaterial({ map: image });
  const native = material.native.map;
  expect(native).toBe(image.native);
  compare(image, r187("texture"));
  const last = native.version;
  image.addUpdateRange(5, 2);
  pixels[5] = 111;
  image.needsUpdate = true;
  expect(image.version).toBe(1);
  expect(native.getDirtyRegion(last)).toMatchObject({
    x: 1,
    y: 0,
    width: 1,
    height: 1,
  });
  expect(native.data[5]).toBe(111);
  image.clearUpdateRanges();
  const clone = image.clone();
  compare(clone, r187("texture"));
  expect(clone.source).toBe(image.source);
  expect(clone.native).not.toBe(image.native);
  const options = {
    flipY: true,
    wrapS: M.RepeatWrapping,
    wrapT: M.MirroredRepeatWrapping,
    minFilter: M.LinearFilter,
    magFilter: M.LinearFilter,
    colorSpace: M.SRGBColorSpace,
    anisotropy: 2,
  };
  clone.setValues(options);
  clone.needsUpdate = true;
  compare(clone, r187("texture"));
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
  for (const value of [clone, image]) value.dispose();
  expect(native.disposed).toBe(true);
});

it("matches direct texture transforms, including exact mirrored boundaries", () => {
  const r187 = recording.inOrder("direct transforms");
  const pixels = {
    width: 2,
    height: 1,
    data: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8),
  };
  const image = new M.Texture(pixels);
  compare(image, r187("texture"));
  image.wrapS = M.MirroredRepeatWrapping;
  image.wrapT = M.RepeatWrapping;
  for (const angle of [0, 0.31]) {
    image.rotation = angle;
    image.updateMatrix();
    for (const x of [-3, -1, 0, 1, 1.5, 3]) {
      const a = image.transformUv(new Vector2(x, 1.75));
      const b = r187("transformUv");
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
      new M.DataTexture(
        new Uint8Array(4),
        1,
        1,
        M.RGBAFormat,
        1015 /* FloatType */,
      ).native,
  ).toThrow(/byte/);
});

it("defers native allocation for empty textures and serializes a shared source once", () => {
  const image = new M.Texture();
  expect([image.width, image.height, image.depth]).toEqual([0, 0, 0]);
  expect(image.source.getSize(new Vector3()).toArray()).toEqual([0, 0, 0]);
  expect(image.source.toJSON()).toEqual({ uuid: image.source.uuid, url: "" });
  expect(image.toJSON().image).toBe(image.source.uuid);
  expect(image.native).toMatchObject({ width: 1, height: 1, data: null });
  image.needsUpdate = false;
  image.source.needsUpdate = false;
  expect(image.version).toBe(0);
  expect(image.source.version).toBe(0);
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
  for (const value of [image, empty, clone]) value.dispose();
  expect(image.native).toBe(handle);
  expect(handle.disposed).toBe(true);
});

it("preserves out-of-range UVs without UV mapping and mirrors Y before the optional flip", () => {
  const r187 = recording.inOrder("preserves out-of-range UVs without UV");

  const actual = new M.DataTexture();
  actual.wrapT = M.MirroredRepeatWrapping;
  for (const mapping of [
    M.UVMapping,
    303 /* EquirectangularReflectionMapping */,
  ]) {
    actual.mapping = mapping;
    for (const y of [-3, -1, 0, 1, 3, 3.5]) {
      const uv = new Vector2(1.1, y);
      expect(actual.transformUv(uv)).toBe(uv);
      expect(uv.toArray()).toEqual(r187("transformUv"));
    }
  }
  actual.dispose();
});
