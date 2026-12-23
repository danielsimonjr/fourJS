import { expect, it, vi } from "vitest";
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
    const native = new Texture({ dimension, width: 2, height: 3, depth: 4 });
    try {
      // Both r187 layered render targets resize to the same extents.
      native.source = { dimension, width: 7, height: 5, depth: 2 };
      expect([native.width, native.height, native.depth]).toEqual([7, 5, 2]);
    } finally {
      native.dispose();
    }
  },
);

it("clones framebuffer and depth storage independently of the original dimensions", () => {
  const target = new RenderTarget({
    width: 7,
    height: 4,
    depthTexture: true,
    filter: "nearest",
  });
  const copy = cloneRenderTarget(target);
  try {
    target.resize(3, 2);
    expect(copy.depthTexture).toBe(true);
    expect(copy.colorTexture).not.toBe(target.colorTexture);
    // Cloned r187 framebuffer and depth textures keep their original size.
    expect([copy.width, copy.height]).toEqual([7, 4]);
  } finally {
    target.dispose();
    copy.dispose();
  }
});

it("matches cube face storage across two square WebGLCubeRenderTarget sizes", () => {
  for (const size of [1, 5]) {
    const native = new CubeRenderTarget(size);
    try {
      // r187 allocates six square RGBA8 images of this size.
      expect(native.texture.depth).toBe(6);
      expect(native.texture.byteLength).toBe(6 * size * size * 4);
    } finally {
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
        // Copied r187 compressed textures hold the same bytes in face order.
        expect([...level]).toEqual(
          faces.flatMap((face) => [...face.mipmaps[i].data]),
        );
        expect(level).toBe(levels[i]);
      }
    } finally {
      native.dispose();
    }
  },
);

it.each([true, false])(
  "tracks sparse dirty array layers including duplicate and cleared edits (compressed: %s)",
  (compressed) => {
    const data = new Uint8Array(48);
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
        for (const index of edits) native.addLayerUpdate(index);
        const layers = [];
        if (compressed)
          native.visitDirtyBlocks(since, (_level, layer) => layers.push(layer));
        else layers.push(...native.getDirtyLayers(since).keys());
        // r187 layerUpdates holds each edited layer once, in the same order.
        expect(layers).toEqual([...new Set(edits)]);
      }
    } finally {
      native.dispose();
    }
  },
);

it("keeps external allocation ownership with the host across copied wrappers", () => {
  const owner = {},
    record = { destroy: vi.fn() };
  const texture = new ExternalTexture(1, 2, owner, record);
  const another = new ExternalTexture(
    1,
    2,
    owner,
    texture.externalRecord(owner),
  );
  texture.dispose();
  // A cloned r187 ExternalTexture also keeps the original record.
  expect(another.externalRecord(owner)).toBe(record);
  another.dispose();
  expect(record.destroy).not.toHaveBeenCalled();
});

it("tracks dimensions and repeated dirty updates on both TextureSource spellings and Texture", () => {
  const source = { width: 4, height: 3, depth: 2, dimension: "3d" };
  const native = new Texture(source);
  try {
    expect([native.width, native.height, native.depth]).toEqual([4, 3, 2]);
    // Versions of r187 Source, TextureSource and Texture after each assignment
    // of needsUpdate.
    for (const [update, version] of [
      [true, 1],
      [false, 1],
      [true, 2],
    ]) {
      if (update) native.markDirty();
      expect(native.version).toBe(version);
    }
  } finally {
    native.dispose();
  }
});

it("matches r187 initial canvas upload and explicit refresh revisions", () => {
  const canvas = {
    width: 2,
    height: 3,
    paint() {},
    readPixels(out) {
      out.fill(45);
    },
  };

  const native = new CanvasTexture(canvas);
  try {
    for (let i = 0; i < 3; i++) {
      if (i) native.invalidate();
      expect(native.update()).toBe(true);
      // r187 CanvasTexture starts at version 1 and adds one per refresh.
      expect(native.version).toBe(i + 1);
      expect(native.update()).toBe(false);
    }
  } finally {
    native.dispose();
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

  const native = new HTMLTexture(element);
  try {
    expect(host.requestPaint).toHaveBeenCalledTimes(1);
    for (let i = 1; i <= 2; i++) {
      for (const cb of callbacks) cb({});
      // r187 HTMLTexture also adds one version per paint event.
      expect(native.version).toBe(i);
    }
  } finally {
    native.dispose();
  }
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

  const native = new VideoFrameTexture({ surface });
  let version = 0;
  try {
    for (const displayWidth of [3, 3, 5]) {
      const frame = { displayWidth, displayHeight: 2 };
      native.setFrame(frame);
      expect([native.width, native.height]).toEqual([displayWidth, 2]);
      // r187 VideoFrameTexture adds one version per frame, repeated or not.
      expect(native.version).toBe(++version);
    }
  } finally {
    native.dispose();
  }
});
