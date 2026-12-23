import { expect, it } from "vitest";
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
  const texture = new Texture({ width: 4, height: 3, data: bytes });
  const since = texture.version;
  // Records that r187 addUpdateRange(start, count) stores in updateRanges.
  markTextureUpdateRanges(texture, [
    { start: 4, count: 8 },
    { start: 24, count: 4 },
  ]);
  expect(texture.getDirtyRegion(since)).toMatchObject({
    x: 1,
    y: 0,
    width: 2,
    height: 2,
  });
  const next = texture.version;
  markTextureUpdateRanges(texture, [{ start: 31, count: 2 }]);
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
  markTextureUpdateRanges(texture, []);
  expect(texture.getDirtyRegion(since)).toBeNull();
  texture.dispose();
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
  // Copies of r187 Data3DTexture and DataArrayTexture keep the extents, wrapR
  // and data below, start without layer updates, and then list each edited
  // layer once.
  for (const dimension of ["3d", "array"]) {
    const clone = cloneDataTexture({
      data,
      width: 2,
      height: 1,
      depth: 3,
      dimension,
      wrapR: "repeat",
    });
    expect([clone.width, clone.height, clone.depth]).toEqual([2, 1, 3]);
    expect(clone.data).toBe(data);
    expect(clone.wrapR).toBe("repeat");
    if (dimension === "array") {
      for (const layers of [[2, 0, 2], [1]]) {
        const since = clone.version;
        for (const layer of layers) clone.addLayerUpdate(layer);
        expect([...clone.getDirtyLayers(since).keys()]).toEqual([
          ...new Set(layers),
        ]);
      }
    }
    clone.dispose();
  }
});
it("copies compressed array mips and clears selected layers between upload batches", () => {
  const mipmaps = [
    { width: 8, height: 8, data: new Uint8Array(192) },
    { width: 4, height: 4, data: new Uint8Array(48) },
  ];
  // A copied r187 CompressedArrayTexture keeps wrapR and shares the mip data.
  const texture = cloneDataTexture({
    width: 8,
    height: 8,
    dimension: "array",
    depth: 3,
    format: "bc7-rgba-unorm",
    levels: mipmaps.map((m) => m.data),
    wrapR: "mirrored-repeat",
  });
  expect(texture.wrapR).toBe("mirrored-repeat");
  for (const [i, level] of texture.levels.entries())
    expect(level).toBe(mipmaps[i].data);
  for (const layers of [[1, 2, 1], [0]]) {
    const since = texture.version;
    for (const layer of layers) texture.addLayerUpdate(layer);
    const actual = [];
    texture.visitDirtyBlocks(since, (level, layer, width, height) =>
      actual.push([level, layer, width, height]),
    );
    expect(actual).toEqual(
      mipmaps.flatMap(({ width, height }, i) =>
        [...new Set(layers)].map((layer) => [i, layer, width, height]),
      ),
    );
  }
  texture.dispose();
});
it("retains an external allocation across independent wrappers and disposals", () => {
  const owner = {},
    record = {};
  const texture = new ExternalTexture(3, 2, owner, record);
  const clone = texture.clone();
  texture.dispose();
  // A copied r187 ExternalTexture also keeps the original record.
  expect(clone.externalRecord(owner)).toBe(record);
  expect([clone.width, clone.height]).toEqual([3, 2]);
  expect(() => clone.externalRecord({})).toThrow(TypeError);
  expect(() => texture.clone()).toThrow(/disposed/);
  clone.dispose();
});
it("copies attachment dimensions separately from the original target", () => {
  // Copied r187 DepthTexture and FramebufferTexture objects stay at 6x4 when
  // the originals shrink, and the depth copy keeps its format.
  const target = new RenderTarget({ width: 6, height: 4, depthTexture: true });
  const clone = cloneRenderTarget(target);
  target.resize(3, 2);
  expect([clone.width, clone.height]).toEqual([6, 4]);
  expect([clone.colorTexture.width, clone.colorTexture.height]).toEqual([6, 4]);
  expect(clone.depthTexture).toBe(true);
  target.dispose();
  clone.dispose();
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
  // r187 VideoTexture and VideoFrameTexture clones behave the same way.
  const native = new VideoTexture(video, options);
  const texture = native.clone();
  native.dispose();
  expect(texture.update()).toBe(true);
  const frame = { displayWidth: 1, displayHeight: 1 };
  const sink = new VideoFrameTexture(options);
  sink.setFrame(frame);
  const revision = sink.version;
  const second = sink.clone();
  expect([second.width, second.height]).toEqual([1, 1]);
  expect(sink.version).toBe(revision);
  expect(second.data).toEqual(sink.data);
  expect(second.data).not.toBe(sink.data);
  for (const item of [texture, sink, second]) item.dispose();
});
