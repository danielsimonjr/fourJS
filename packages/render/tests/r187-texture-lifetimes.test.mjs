import { expect, it, vi } from "vitest";
import * as T from "three";
import {
  ArrayTexture,
  Texture,
  CanvasTexture,
  HTMLTexture,
  VideoFrameTexture,
  RenderTarget,
  CubeRenderTarget,
  ExternalTexture,
  cloneRenderTarget,
  cloneDataTexture,
} from "../src/index.js";

it.each(["array", "3d"])(
  "resizes %s attachments and retains the new layer extent",
  (dimension) => {
    const Ref =
      dimension === "array" ? T.WebGLArrayRenderTarget : T.WebGL3DRenderTarget;
    const ref = new Ref(2, 3, 4),
      native = new Texture({ dimension, width: 2, height: 3, depth: 4 });
    try {
      ref.setSize(7, 5, 2);
      native.source = { dimension, width: 7, height: 5, depth: 2 };
      expect([native.width, native.height, native.depth]).toEqual([
        ref.texture.width,
        ref.texture.height,
        ref.texture.depth,
      ]);
      expect([
        ref.texture.width,
        ref.texture.height,
        ref.texture.depth,
      ]).toEqual([7, 5, 2]);
    } finally {
      ref.dispose();
      native.dispose();
    }
  },
);

it("clones framebuffer and depth storage independently of the original dimensions", () => {
  const ref = new T.FramebufferTexture(7, 4),
    depth = new T.DepthTexture(7, 4);
  const target = new RenderTarget({
    width: 7,
    height: 4,
    depthTexture: true,
    filter: "nearest",
  });
  const copy = cloneRenderTarget(target),
    refCopy = ref.clone(),
    depthCopy = depth.clone();
  try {
    target.resize(3, 2);
    ref.image.width = depth.image.width = 3;
    ref.image.height = depth.image.height = 2;
    expect(copy.depthTexture).toBe(true);
    expect(copy.colorTexture).not.toBe(target.colorTexture);
    for (const texture of [refCopy, depthCopy]) {
      expect([texture.width, texture.height]).toEqual([7, 4]);
      expect([copy.width, copy.height]).toEqual([
        texture.width,
        texture.height,
      ]);
    }
  } finally {
    for (const t of [target, copy, ref, refCopy, depth, depthCopy]) t.dispose();
  }
});

it("matches cube face storage across two square WebGLCubeRenderTarget sizes", () => {
  for (const size of [1, 5]) {
    const ref = new T.WebGLCubeRenderTarget(size),
      native = new CubeRenderTarget(size);
    try {
      expect(native.texture.depth).toBe(ref.texture.images.length);
      expect(native.texture.depth).toBe(6);
      expect(native.texture.byteLength).toBe(
        ref.texture.images.reduce(
          (bytes, image) => bytes + image.width * image.height * 4,
          0,
        ),
      );
    } finally {
      ref.dispose();
      native.dispose();
    }
  }
});

it.each(["2d", "cube"])(
  "preserves BC7 mip and face order when copying a %s source",
  (dimension) => {
    const cube = dimension === "cube",
      depth = cube ? 6 : 1;
    const faces = Array.from({ length: depth }, (_, i) => ({
      width: 8,
      height: 8,
      mipmaps: [8, 4].map((width) => ({
        width,
        height: width,
        data: new Uint8Array(width * width).fill(10 * i + width),
      })),
    }));
    const original = cube
      ? new T.CompressedCubeTexture(faces, T.RGBA_BPTC_Format)
      : new T.CompressedTexture(faces[0].mipmaps, 8, 8, T.RGBA_BPTC_Format);
    const ref = cube
      ? new T.CompressedCubeTexture(
          faces.slice().reverse(),
          T.RGBA_BPTC_Format,
        ).copy(original)
      : original.clone();
    const levels = [8, 4].map((width) =>
      Uint8Array.from(
        { length: width * width * depth },
        (_, i) => 10 * Math.floor(i / (width * width)) + width,
      ),
    );
    const native = cloneDataTexture({
      dimension,
      width: 8,
      height: 8,
      format: "bc7-rgba-unorm",
      levels,
    });
    try {
      for (const [i, level] of native.levels.entries()) {
        const reference = cube
          ? ref.image.flatMap((face) => [...face.mipmaps[i].data])
          : [...ref.mipmaps[i].data];
        expect([...level]).toEqual(reference);
        expect(level).toBe(levels[i]);
      }
    } finally {
      original.dispose();
      ref.dispose();
      native.dispose();
    }
  },
);

it.each([true, false])(
  "tracks sparse dirty array layers including duplicate and cleared edits (compressed: %s)",
  (compressed) => {
    const data = new Uint8Array(48);
    const ref = compressed
      ? new T.CompressedArrayTexture(
          [{ data, width: 4, height: 4 }],
          4,
          4,
          3,
          T.RGBA_BPTC_Format,
        )
      : new T.DataArrayTexture(data, 4, 4, 3);
    const native = new ArrayTexture({
      width: 4,
      height: 4,
      depth: 3,
      ...(compressed
        ? { format: "bc7-rgba-unorm", levels: [data] }
        : { format: "r8unorm", data }),
    });
    try {
      for (const edits of [
        [2, 0, 2],
        [1, 1],
      ]) {
        const since = native.version;
        ref.clearLayerUpdates();
        for (const index of edits) {
          ref.addLayerUpdate(index);
          native.addLayerUpdate(index);
        }
        const layers = [];
        if (compressed)
          native.visitDirtyBlocks(since, (_level, layer) => layers.push(layer));
        else layers.push(...native.getDirtyLayers(since).keys());
        expect(layers).toEqual([...ref.layerUpdates]);
        expect(layers).toEqual([...new Set(edits)]);
      }
    } finally {
      native.dispose();
      ref.dispose();
    }
  },
);

it("keeps external allocation ownership with the host across copied wrappers", () => {
  const owner = {},
    record = { destroy: vi.fn() };
  const ref = new T.ExternalTexture(record),
    copy = ref.clone();
  const texture = new ExternalTexture(1, 2, owner, record);
  const another = new ExternalTexture(
    1,
    2,
    owner,
    texture.externalRecord(owner),
  );
  texture.dispose();
  ref.dispose();
  expect(another.externalRecord(owner)).toBe(copy.sourceTexture);
  expect(copy.sourceTexture).toBe(record);
  another.dispose();
  copy.dispose();
  expect(record.destroy).not.toHaveBeenCalled();
});

it("tracks dimensions and repeated dirty updates on both TextureSource spellings and Texture", () => {
  const source = { width: 4, height: 3, depth: 2, dimension: "3d" };
  const native = new Texture(source);
  const refs = [
    new T.Source(source),
    new T.TextureSource(source),
    new T.Texture(source),
  ];
  try {
    for (const ref of refs.slice(0, 2))
      expect(ref.getSize(new T.Vector3()).toArray()).toEqual([
        native.width,
        native.height,
        native.depth,
      ]);
    for (const update of [true, false, true]) {
      if (update) native.markDirty();
      for (const ref of refs) {
        ref.needsUpdate = update;
        expect(native.version).toBe(ref.version);
      }
    }
  } finally {
    native.dispose();
    refs[2].dispose();
  }
});

it("matches initial canvas upload and explicit refresh revisions", () => {
  const canvas = {
    width: 2,
    height: 3,
    paint() {},
    readPixels(out) {
      out.fill(45);
    },
  };
  const ref = new T.CanvasTexture(canvas),
    native = new CanvasTexture(canvas);
  try {
    for (let i = 0; i < 3; i++) {
      if (i) {
        native.invalidate();
        ref.needsUpdate = true;
      }
      expect(native.update()).toBe(true);
      expect(native.version).toBe(ref.version);
      expect(native.update()).toBe(false);
    }
  } finally {
    native.dispose();
    ref.dispose();
  }
});

it("matches parent paint subscriptions, invalidation and detachment", () => {
  const callbacks = new Set();
  const host = {
    requestPaint: vi.fn(),
    addEventListener: (_, fn) => callbacks.add(fn),
    removeEventListener: (_, fn) => callbacks.delete(fn),
    captureElementImage: () => ({ close() {} }),
    getElementImageDefaultSize: () => ({ width: 1, height: 2 }),
  };
  const element = { parentElement: host, parentNode: host };
  const ref = new T.HTMLTexture(element),
    native = new HTMLTexture(element);
  try {
    expect(host.requestPaint).toHaveBeenCalledTimes(2);
    const start = ref.version;
    for (let i = 1; i <= 2; i++) {
      host.onpaint();
      for (const cb of callbacks) cb({});
      expect(native.version).toBe(ref.version - start);
      expect(native.version).toBe(i);
    }
  } finally {
    native.dispose();
    ref.dispose();
  }
  expect(host.onpaint).toBeNull();
  expect(callbacks.size).toBe(0);
});

it("updates a frame sink on repeated and resized decoded frames", () => {
  const surface = {
    width: 1,
    height: 1,
    getContext: () => ({
      clearRect() {},
      drawImage() {},
      getImageData: (_, __, w, h) => ({ data: new Uint8Array(w * h * 4) }),
    }),
  };
  const native = new VideoFrameTexture({ surface }),
    ref = new T.VideoFrameTexture();
  try {
    for (const displayWidth of [3, 3, 5]) {
      const frame = { displayWidth, displayHeight: 2 };
      native.setFrame(frame);
      ref.setFrame(frame);
      expect([native.width, native.height]).toEqual([
        ref.image.displayWidth,
        ref.image.displayHeight,
      ]);
      expect(native.version).toBe(ref.version);
    }
  } finally {
    native.dispose();
    ref.dispose();
  }
});
