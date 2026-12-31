import { expect, it } from "vitest";
import { liveTextureCount, ArrayTexture } from "@fourjs/render";
import * as F from "../src/compat/three.js";
import * as WebGPU from "../src/compat/webgpu.js";

it.each([
  [F.Data3DTexture, "3d", "isData3DTexture"],
  [F.DataArrayTexture, "array", "isDataArrayTexture"],
])(
  "keeps storage shared and upload state independent for %s",
  (Constructor, dimension, tag) => {
    const before = liveTextureCount();
    const data = Uint8Array.from({ length: 24 }, (_, i) => i);
    const view = new Constructor(data, 2, 2, 3);
    view.format = F.RGFormat;
    view.wrapR = F.RepeatWrapping;
    expect(view).toBeInstanceOf(F.Texture);
    expect(view[tag]).toBe(true);
    expect(view).toMatchObject({
      width: 2,
      height: 2,
      depth: 3,
      magFilter: F.NearestFilter,
      minFilter: F.NearestFilter,
      generateMipmaps: false,
      flipY: false,
      unpackAlignment: 1,
    });
    expect(view.source.getSize(new F.Vector3()).toArray()).toEqual([2, 2, 3]);
    const clone = view.clone();
    try {
      expect(clone.source).toBe(view.source);
      expect(clone.image.data).toBe(data);
      expect(clone.uuid).not.toBe(view.uuid);
      expect(clone.wrapR).toBe(F.RepeatWrapping);
      expect(view.nativeCube).toBeNull();
      const texture = view.native;
      expect(texture).toMatchObject({
        dimension,
        width: 2,
        height: 2,
        depth: 3,
        format: "rg8unorm",
        wrapR: "repeat",
      });
      expect(texture.data.buffer).toBe(data.buffer);
      expect(clone.native).not.toBe(texture);
      const prev = texture.version,
        other = clone.native.version;
      view.needsUpdate = false;
      expect(texture.version).toBe(prev);
      view.needsUpdate = true;
      expect(texture.version).toBeGreaterThan(prev);
      expect(clone.native.version).toBe(other);
      const meta = { images: {}, textures: {} };
      const json = view.toJSON(meta);
      expect(meta.textures[json.uuid].wrapR).toBe(F.RepeatWrapping);
      expect(meta.images[json.image].url).toMatchObject({
        width: 2,
        height: 2,
        depth: 3,
        data: Array.from(data),
      });
      view.flipY = true;
      view.needsUpdate = true;
      expect([...texture.data.slice(0, 12)]).toEqual([
        4, 5, 6, 7, 0, 1, 2, 3, 12, 13, 14, 15,
      ]);
    } finally {
      clone.dispose();
      view.dispose();
    }
    expect(liveTextureCount()).toBe(before);
  },
);

it("deduplicates layer updates, isolates upload revisions and validates every layer before advancing", () => {
  const view = new WebGPU.DataArrayTexture(
    new Uint8Array([1, 2, 3, 4, 5, 6]),
    2,
    1,
    3,
  );
  view.format = F.RedFormat;
  const native = view.native;
  expect(native).toBeInstanceOf(ArrayTexture);
  try {
    const previous = native.version;
    view.image.data.set([42, 43], 4);
    for (const i of [2, 0, 2]) view.addLayerUpdate(i);
    expect([...view.layerUpdates]).toEqual([2, 0]);
    view.needsUpdate = true;
    const first = native.getDirtyLayers(previous);
    expect([...first.keys()]).toEqual([2, 0]);
    expect([...first.get(2)]).toEqual([42, 43]);
    const current = native.version;
    expect(() => view.addLayerUpdate(3)).toThrow();
    view.layerUpdates.add(-1);
    expect(() => (view.needsUpdate = true)).toThrow();
    expect(native.version).toBe(current);
    expect(() => view.copy(new F.Data3DTexture())).toThrow();
    view.clearLayerUpdates();
    view.addLayerUpdate(1);
    const copy = view.clone();
    expect(copy.layerUpdates.size).toBe(0);
    copy.dispose();
    view.needsUpdate = true;
    expect([...native.getDirtyLayers(current).keys()]).toEqual([1]);
    expect([...native.getDirtyLayers(previous).keys()]).toEqual([2, 0, 1]);
    view.clearLayerUpdates();
    const next = native.version;
    view.needsUpdate = true;
    expect(native.getDirtyLayers(next)).toBeNull();
  } finally {
    view.dispose();
  }
});

it("validates the decoded depth budget, restricts sampler settings and keeps placeholders unallocated", () => {
  const before = liveTextureCount();
  const empty = new F.Data3DTexture(null, 4, 4, 2);
  try {
    expect(empty.native.data).toBeNull();
    empty.image.data = new Uint8Array(128);
    empty.needsUpdate = true;
    expect(empty.native.data).toHaveLength(128);
    expect(() => empty.copy(new F.Texture())).toThrow();
    expect(() =>
      new F.Data3DTexture(null, 128, 128, 1025).validate(),
    ).toThrow();
    expect(() => new F.Data3DTexture(null, 1, 1, 0).validate()).toThrow();
    expect(() =>
      new F.Data3DTexture(new Uint8Array(4), 1, 1, 2).validate(),
    ).toThrow();
    expect(() => new F.Data3DTexture(new Float32Array(4)).validate()).toThrow();
    for (const settings of [
      { format: 77 },
      { wrapR: 1003 },
      { mapping: F.CubeReflectionMapping },
    ]) {
      const invalid = new F.Data3DTexture();
      invalid.setValues(settings);
      Object.assign(invalid, settings);
      expect(() => invalid.native).toThrow();
    }
    empty.image.depth = Infinity;
    expect(() => empty.source.toJSON()).toThrow();
  } finally {
    empty.dispose();
  }
  expect(liveTextureCount()).toBe(before);
});
