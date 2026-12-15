import { expect, it } from "vitest";
import * as T from "three";
import {
  ArrayTexture,
  ExternalTexture,
  RenderTarget,
  Texture,
  VideoTexture,
  VideoFrameTexture,
  cloneRenderTarget,
  cloneDataTexture,
  markTextureUpdateRanges,
} from "../src/index.js";

it("accepts r187 update ranges in components and keeps independent upload revisions", () => {
  const bytes = new Uint8Array(4 * 4 * 3);
  const ref = new T.DataTexture(bytes, 4, 3);
  const texture = new Texture({ width: 4, height: 3, data: bytes });
  const since = texture.version;
  ref.addUpdateRange(4, 8);
  ref.addUpdateRange(24, 4);
  markTextureUpdateRanges(texture, ref.updateRanges);
  expect(texture.getDirtyRegion(since)).toMatchObject({
    x: 1,
    y: 0,
    width: 2,
    height: 2,
  });
  const next = texture.version;
  ref.clearUpdateRanges();
  ref.addUpdateRange(31, 2);
  markTextureUpdateRanges(texture, ref.updateRanges);
  expect(texture.getDirtyRegion(next)).toMatchObject({
    x: 0,
    y: 1,
    width: 4,
    height: 2,
  });
  expect(texture.getDirtyRegion(since)).toMatchObject({
    x: 0,
    y: 0,
    width: 4,
    height: 3,
  });
  ref.clearUpdateRanges();
  markTextureUpdateRanges(texture, ref.updateRanges);
  expect(texture.getDirtyRegion(since)).toBeNull();
  texture.dispose();
  ref.dispose();
});

it("bounds ranges by channels, rejects invalid batches atomically and refuses non-2D data", () => {
  for (const [format, bytes, count] of [
    ["r8unorm", 1, 1],
    ["rg8unorm", 2, 2],
    ["rgba16float", 8, 4],
    ["rgba32float", 16, 4],
  ]) {
    const texture = new Texture({
      width: 3,
      height: 1,
      format,
      data: new Uint8Array(bytes * 3),
    });
    const before = texture.version;
    for (const [start, n] of [
      [0, 0],
      [1.5, 1],
      [0, 2.5],
      [-1, 1],
      [3 * count, 1],
    ])
      expect(() =>
        markTextureUpdateRanges(texture, [
          { start: 0, count: 1 },
          { start, count: n },
        ]),
      ).toThrow(RangeError);
    expect(texture.version).toBe(before);
    markTextureUpdateRanges(texture, [{ start: count, count }]);
    expect(texture.getDirtyRegion(before)).toMatchObject({
      x: 1,
      y: 0,
      width: 1,
      height: 1,
    });
    texture.dispose();
    expect(() => markTextureUpdateRanges(texture, [])).toThrow(RangeError);
  }
  const arr = new ArrayTexture({
    width: 1,
    height: 1,
    depth: 2,
    data: new Uint8Array(8),
  });
  expect(() => markTextureUpdateRanges(arr, [])).toThrow(RangeError);
  arr.dispose();
});
it("copies array and volume sampler state, sharing data without copying layer edits", () => {
  const data = new Uint8Array(24);
  const volume = new T.Data3DTexture(data, 2, 1, 3),
    array = new T.DataArrayTexture(data, 2, 1, 3);
  volume.wrapR = array.wrapR = T.RepeatWrapping;
  const refVolume = new T.Data3DTexture(),
    refArray = new T.DataArrayTexture();
  refVolume.copy(volume);
  array.addLayerUpdate(0);
  refArray.copy(array);
  for (const [ref, dimension] of [
    [refVolume, "3d"],
    [refArray, "array"],
  ]) {
    const clone = cloneDataTexture({
      data,
      width: 2,
      height: 1,
      depth: 3,
      dimension,
      wrapR: "repeat",
    });
    expect([clone.width, clone.height, clone.depth]).toEqual([
      ref.width,
      ref.height,
      ref.depth,
    ]);
    expect(clone.data).toBe(ref.image.data);
    expect(clone.wrapR).toBe(
      ref.wrapR === T.RepeatWrapping ? "repeat" : "clamp-to-edge",
    );
    if (dimension === "array") {
      for (const layers of [[2, 0, 2], [1]]) {
        const since = clone.version;
        for (const layer of layers) {
          refArray.addLayerUpdate(layer);
          clone.addLayerUpdate(layer);
        }
        expect([...clone.getDirtyLayers(since).keys()]).toEqual([
          ...refArray.layerUpdates,
        ]);
        refArray.clearLayerUpdates();
      }
    }
    clone.dispose();
    ref.dispose();
  }
  volume.dispose();
  array.dispose();
});
it("copies compressed array mips and clears selected layers between upload batches", () => {
  const mipmaps = [
    { width: 8, height: 8, data: new Uint8Array(192) },
    { width: 4, height: 4, data: new Uint8Array(48) },
  ];
  const ref = new T.CompressedArrayTexture(
    mipmaps,
    8,
    8,
    3,
    T.RGBA_BPTC_Format,
  );
  ref.wrapR = T.MirroredRepeatWrapping;
  const copy = new T.CompressedArrayTexture();
  copy.copy(ref);
  const texture = cloneDataTexture({
    width: 8,
    height: 8,
    dimension: "array",
    depth: 3,
    format: "bc7-rgba-unorm",
    levels: mipmaps.map((m) => m.data),
    wrapR: "mirrored-repeat",
  });
  expect(texture.wrapR).toBe(
    copy.wrapR === T.MirroredRepeatWrapping
      ? "mirrored-repeat"
      : "clamp-to-edge",
  );
  for (const [i, level] of texture.levels.entries())
    expect(level).toBe(copy.mipmaps[i].data);
  for (const layers of [[1, 2, 1], [0]]) {
    const since = texture.version;
    for (const layer of layers) {
      copy.addLayerUpdate(layer);
      texture.addLayerUpdate(layer);
    }
    const actual = [];
    texture.visitDirtyBlocks(since, (level, layer, width, height) =>
      actual.push([level, layer, width, height]),
    );
    expect(actual).toEqual(
      copy.mipmaps.flatMap(({ width, height }, i) =>
        [...copy.layerUpdates].map((layer) => [i, layer, width, height]),
      ),
    );
    copy.clearLayerUpdates();
  }
  texture.dispose();
  ref.dispose();
  copy.dispose();
});
it("retains an external allocation across independent wrappers and disposals", () => {
  const owner = {},
    record = {};
  const source = new T.ExternalTexture(record),
    copy = new T.ExternalTexture();
  copy.copy(source);
  const texture = new ExternalTexture(3, 2, owner, record);
  const clone = texture.clone();
  texture.dispose();
  source.dispose();
  expect(clone.externalRecord(owner)).toBe(copy.sourceTexture);
  expect([clone.width, clone.height]).toEqual([3, 2]);
  expect(() => clone.externalRecord({})).toThrow(TypeError);
  expect(() => texture.clone()).toThrow(/disposed/);
  clone.dispose();
  copy.dispose();
});
it("copies attachment dimensions separately from the original target", () => {
  const depth = new T.DepthTexture(6, 4, T.FloatType),
    color = new T.FramebufferTexture(6, 4);
  const depthCopy = new T.DepthTexture(),
    colorCopy = new T.FramebufferTexture();
  depthCopy.copy(depth);
  colorCopy.copy(color);
  const target = new RenderTarget({ width: 6, height: 4, depthTexture: true });
  const clone = cloneRenderTarget(target);
  target.resize(3, 2);
  depth.image.width = color.image.width = 3;
  depth.image.height = color.image.height = 2;
  expect([clone.width, clone.height]).toEqual([
    depthCopy.width,
    depthCopy.height,
  ]);
  expect([clone.colorTexture.width, clone.colorTexture.height]).toEqual([
    colorCopy.width,
    colorCopy.height,
  ]);
  // The source is a live attachment. Serialize its descriptor with external image identity.
  const json = depthCopy.toJSON({
    images: { [depthCopy.source.uuid]: {} },
    textures: {},
  });
  expect(clone.depthTexture).toBe(
    json.format === T.DepthFormat && json.type === T.FloatType,
  );
  expect(json.compareFunction).toBeNull();
  for (const item of [target, clone, depth, color, depthCopy, colorCopy])
    item.dispose();
});
it("clones polling video sources and keeps explicit video frames unchanged between deliveries", () => {
  const video = {
    videoWidth: 1,
    videoHeight: 1,
    readyState: 2,
    HAVE_CURRENT_DATA: 2,
    currentTime: 0,
  };
  const options = {
    surface: {
      width: 1,
      height: 1,
      getContext: () => ({
        clearRect() {},
        drawImage() {},
        getImageData: () => ({ data: Uint8Array.of(1, 2, 3, 4) }),
      }),
    },
  };
  const ref = new T.VideoTexture(video),
    native = new VideoTexture(video, options);
  const cloned = ref.clone(),
    texture = native.clone();
  ref.dispose();
  native.dispose();
  const before = cloned.version;
  cloned.update();
  expect(texture.update()).toBe(cloned.version > before);
  const frame = { displayWidth: 1, displayHeight: 1 };
  const upstream = new T.VideoFrameTexture(),
    sink = new VideoFrameTexture(options);
  upstream.setFrame(frame);
  sink.setFrame(frame);
  const copied = upstream.clone(),
    second = sink.clone();
  expect([second.width, second.height]).toEqual([
    copied.image.displayWidth,
    copied.image.displayHeight,
  ]);
  const version = upstream.version,
    revision = sink.version;
  upstream.update();
  expect(sink.version - revision).toBe(upstream.version - version);
  expect(second.data).toEqual(sink.data);
  expect(second.data).not.toBe(sink.data);
  for (const item of [texture, cloned, upstream, sink, copied, second])
    item.dispose();
});
