import { expect, it, vi } from "vitest";
import { liveTextureCount } from "@fourjs/render";
import * as T from "../src/compat/three.js";
import * as GPU from "../src/compat/webgpu.js";

function canvas() {
  const listeners = new Set();
  const close = vi.fn();
  return {
    listeners,
    close,
    requestPaint: vi.fn(),
    getElementImageDefaultSize: (element) => ({
      width: element.offsetWidth,
      height: element.offsetHeight,
    }),
    captureElementImage: () => ({ close }),
    addEventListener: (_, handler) => listeners.add(handler),
    removeEventListener: (_, handler) => listeners.delete(handler),
    update(...elements) {
      for (const listener of listeners) listener({ changedElements: elements });
    },
  };
}
it("captures repaints in cloned views, follows reparenting and releases only owned snapshots", () => {
  const before = liveTextureCount();
  const a = canvas(),
    b = canvas();
  const node = { parentElement: a, offsetWidth: 3, offsetHeight: 4 };
  const map = new T.HTMLTexture(node, {
    filter: "nearest",
    minFilter: "nearest",
    mipmaps: false,
  });
  const other = map.clone();
  try {
    expect(map).toBeInstanceOf(GPU.HTMLTexture);
    expect(map.image).toBe(node);
    expect(map.source).toBe(other.source);
    expect(map.native).not.toBe(other.native);
    expect(map.native.filter).toBe("nearest");
    expect(a.listeners.size).toBe(2);
    const revision = map.version;
    a.update(node);
    expect(map.version).toBeGreaterThan(revision);
    expect(other.native.width).toBe(3);
    const current = map.version;
    a.update({});
    expect(map.version).toBe(current);
    map.dispose();
    expect(a.close).toHaveBeenCalledTimes(1);
    expect(map.image).toBeNull();
    expect(a.listeners.size).toBe(1);
    node.parentElement = b;
    other.needsUpdate = true;
    expect(a.listeners.size).toBe(0);
    expect(b.listeners.size).toBe(1);
    node.offsetWidth = 6;
    b.update(node);
    expect(other.width).toBe(6);
    expect(other.native.element).toBe(node);
    expect(() => other.toJSON()).toThrow(/live elements/);
  } finally {
    map.dispose();
    other.dispose();
  }
  expect(b.listeners.size).toBe(0);
  expect(liveTextureCount()).toBe(before);
});

it("refuses unsupported paint hosts and retains the last snapshot on an oversized repaint", () => {
  const before = liveTextureCount();
  const canvasHost = canvas();
  const node = { parentElement: canvasHost, offsetWidth: 2, offsetHeight: 2 };
  expect(() => new T.HTMLTexture({ ...node, parentElement: null })).toThrow(
    /parent canvas/,
  );
  const texture = new T.HTMLTexture(node, { maximumBytes: 16 });
  try {
    canvasHost.update(node);
    const image = texture.native.drawable;
    node.offsetWidth = 4;
    canvasHost.update(node);
    expect(texture.native.captureError).toBeInstanceOf(RangeError);
    expect(texture.native.drawable).toBe(image);
    texture.image = null;
    expect(canvasHost.listeners.size).toBe(0);
    expect(() => texture.native).toThrow(/child/);
  } finally {
    texture.dispose();
  }
  expect(liveTextureCount()).toBe(before);
});

it("translates pixel formats with the active WebGL context and installed extensions", () => {
  const supported = new Set();
  const { convert } = T.WebGLUtils(
    {
      UNSIGNED_SHORT: 5123,
      DEPTH_COMPONENT: 6402,
      RED_INTEGER: 36244,
      UNSIGNED_INT_5_9_9_9_REV: 35902,
    },
    { get: (name) => (supported.has(name) ? {} : null) },
  );
  expect(convert(T.UnsignedShortType)).toBe(5123);
  expect(convert(T.DepthFormat)).toBe(6402);
  expect(convert(T.RedIntegerFormat)).toBe(36244);
  expect(convert(T.UnsignedInt5999Type)).toBe(35902);
  expect(convert(T.RGBA_S3TC_DXT1_Format)).toBeNull();
  supported.add("WEBGL_compressed_texture_s3tc");
  expect(convert(T.RGBA_S3TC_DXT1_Format)).toBe(33777);
  expect(convert(T.RGBA_S3TC_DXT1_Format, T.SRGBColorSpace)).toBeNull();
  supported.add("WEBGL_compressed_texture_s3tc_srgb");
  expect(convert(T.RGBA_S3TC_DXT1_Format, T.SRGBColorSpace)).toBe(0x8c4d);
  expect(convert(T.RGB_S3TC_DXT1_Format, T.SRGBColorSpace)).toBe(0x8c4c);
  supported.add("WEBGL_compressed_texture_astc");
  expect(convert(T.RGBA_ASTC_6x5_Format, T.SRGBColorSpace)).toBe(0x93d3);
  expect(convert(T.RGB_PVRTC_2BPPV1_Format)).toBeNull();
  expect(convert(-1)).toBeNull();
  expect(convert(NaN)).toBeNull();
});
