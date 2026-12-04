import { describe, expect, it, vi } from "vitest";
import { ArrayTexture, Texture } from "@fourjs/render";
import { Rectangle2 } from "@fourjs/math";
import type { WebglContext } from "../src/gl-program.js";
import { TextureCache } from "../src/gl-texture.js";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";

describe("regional GL texture upload", () => {
  it("updates the existing allocation with packed rows and refreshes its mip chain", () => {
    const { gl } = createRecordingGl();
    const subImage = vi.fn<NonNullable<WebglContext["texSubImage2D"]>>(),
      mipmap = vi.fn();
    gl.texSubImage2D = subImage;
    gl.generateMipmap = mipmap;
    const cache = new TextureCache(gl),
      data = Uint8Array.from({ length: 64 }, (_, i) => i);
    const t = new Texture({ width: 4, height: 4, data, mipmaps: true });
    const first = cache.acquire(t)!;
    t.markDirty(new Rectangle2(1, 1, 2, 2));
    const second = cache.acquire(t)!;
    expect(second.texture).toBe(first.texture);
    expect(second.version).toBe(1);
    expect(subImage.mock.calls[0].slice(2, 6)).toEqual([1, 1, 2, 2]);
    expect(Array.from(subImage.mock.calls[0][8] as Uint8Array)).toEqual([
      ...data.slice(20, 28),
      ...data.slice(36, 44),
    ]);
    expect(mipmap).toHaveBeenCalledTimes(2);
    t.source = { width: 4, height: 4, data };
    expect(cache.acquire(t)!.texture).not.toBe(first.texture);
    t.dispose();
    expect(cache.acquire(t)).toBeNull();
    cache.dispose();
    expect(cache.acquire(t)).toBeNull();
  });
  it("falls back for missing subimage support, full updates, and changed sampler state", () => {
    const { gl } = createRecordingGl();
    const cache = new TextureCache(gl);
    const source = {
      width: 2,
      height: 2,
      data: new Uint8Array(16),
      filter: "linear" as "nearest" | "linear",
    };
    const t = new Texture(source);
    let old = cache.acquire(t)!;
    t.markDirty(new Rectangle2(0, 0, 1, 1));
    expect(cache.acquire(t)!.texture).not.toBe(old.texture);
    const subImage = vi.fn();
    gl.texSubImage2D = subImage;
    old = cache.acquire(t)!;
    source.filter = "nearest";
    t.markDirty(new Rectangle2(0, 0, 1, 1));
    expect(cache.acquire(t)!.texture).not.toBe(old.texture);
    t.markDirty(new Rectangle2(0, 0, 1, 1));
    old = cache.acquire(t)!;
    expect(subImage).toHaveBeenCalledOnce();
    t.markDirty();
    expect(cache.acquire(t)!.texture).not.toBe(old.texture);
    cache.dispose();
    t.dispose();
  });
});

it.each(["r8unorm", "rg8unorm"] as const)(
  "uploads six independent %s faces and restores unpack alignment after tight rows",
  (format) => {
    const channels = format === "r8unorm" ? 1 : 2;
    const { gl } = createRecordingGl();
    const image = vi.spyOn(gl, "texImage2D");
    const pixelStore = vi.fn();
    gl.pixelStorei = pixelStore;
    vi.spyOn(gl, "getParameter").mockReturnValue(8);
    const cache = new TextureCache(gl),
      face = 9 * channels;
    const data = Uint8Array.from(
      { length: 6 * face },
      (_, i) => Math.floor(i / face) + 20,
    );
    const t = new Texture({
      width: 3,
      height: 3,
      dimension: "cube",
      format,
      data,
    });
    expect(cache.acquireResource(t)).not.toBeNull();
    for (let i = 0; i < 6; i++) {
      const call = image.mock.calls[i];
      expect(call[2]).toBe(channels === 1 ? 0x8229 : 0x822b);
      expect(call[6]).toBe(channels === 1 ? 0x1903 : 0x8227);
      expect(call[8]).toEqual(data.subarray(face * i, face * (i + 1)));
    }
    expect(pixelStore).toHaveBeenLastCalledWith(0x0cf5, 8);
    cache.dispose();
    t.dispose();
  },
);

it("transfers only distinct requested layers and falls back when subimage support is absent", () => {
  const { gl } = createRecordingGl();
  const full = vi.fn();
  gl.texImage3D = full;
  gl.generateMipmap = vi.fn();
  const sub = vi.fn<NonNullable<WebglContext["texSubImage3D"]>>();
  gl.texSubImage3D = sub;
  const data = Uint8Array.from({ length: 48 }, (_, i) => i);
  const t = new ArrayTexture({
    width: 2,
    height: 2,
    depth: 3,
    data,
    mipmaps: true,
  });
  const cache = new TextureCache(gl),
    first = cache.acquireResource(t)!;
  for (const layer of [2, 0, 2]) t.addLayerUpdate(layer);
  expect(cache.acquireResource(t)!.texture).toBe(first.texture);
  expect(sub.mock.calls.map((c) => [c[4], c[7], c[10]])).toEqual([
    [2, 1, data.slice(32)],
    [0, 1, data.slice(0, 16)],
  ]);
  expect(full).toHaveBeenCalledTimes(1);
  cache.forget();
  t.addLayerUpdate(0);
  expect(cache.acquireResource(t)!.texture).not.toBe(first.texture);
  expect(full).toHaveBeenCalledTimes(2);
  expect(sub).toHaveBeenCalledTimes(2);
  gl.texSubImage3D = undefined;
  t.addLayerUpdate(0);
  expect(cache.acquireResource(t)!.texture).not.toBe(first.texture);
  t.dispose();
  cache.dispose();
});

it("sets UNPACK_PREMULTIPLY_ALPHA_WEBGL and skips generateMipmap when authored", () => {
  const { gl } = createRecordingGl();
  const mipmap = vi.fn();
  const pixelStore = vi.fn();
  gl.generateMipmap = mipmap;
  gl.pixelStorei = pixelStore;
  vi.spyOn(gl, "getParameter").mockReturnValue(0);
  const cache = new TextureCache(gl);
  const premultiplied = new Texture({
    width: 2,
    height: 2,
    data: new Uint8Array(16),
    premultiplyAlpha: true,
  });
  cache.acquire(premultiplied);
  expect(pixelStore).toHaveBeenCalledWith(0x9241, 1);
  const frozen = new Texture({
    width: 2,
    height: 2,
    data: new Uint8Array(16),
    mipmaps: true,
    mipmapsAutoUpdate: false,
  });
  cache.acquire(frozen);
  expect(mipmap).not.toHaveBeenCalled();
  premultiplied.dispose();
  frozen.dispose();
  cache.dispose();
});

it("reuses painted element storage, restores GL unpack state and reports mismatched canvas ownership", () => {
  const { gl } = createRecordingGl();
  const canvas = {},
    failed = vi.fn(),
    source = new Texture({ width: 2, height: 2, mipmaps: true });
  const texture = Object.assign(source, {
    drawable: { image: {}, canvas, failed },
  });
  Object.defineProperty(gl, "canvas", { value: canvas });
  const upload = vi.fn(),
    pixelStore = vi.fn();
  gl.texElementSubImage2D = upload;
  gl.pixelStorei = pixelStore;
  vi.spyOn(gl, "getParameter").mockReturnValue(0);
  const cache = new TextureCache(gl),
    first = cache.acquire(texture)!;
  texture.markDirty();
  expect(cache.acquire(texture)!.texture).toBe(first.texture);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(pixelStore).toHaveBeenLastCalledWith(0x9240, 0);
  texture.drawable.canvas = {};
  texture.markDirty();
  cache.acquire(texture);
  expect(failed).toHaveBeenCalledOnce();
  texture.dispose();
  cache.dispose();
});

it("samples an external drawable canvas through explicitly supplied bottom-first texels", () => {
  const { gl } = createRecordingGl(),
    upload = vi.fn();
  gl.texSubImage2D = upload;
  const bytes = new Uint8Array(16),
    t = Object.assign(new Texture({ width: 2, height: 2 }), {
      drawable: {
        canvas: {},
        image: {},
        readPixels: () => bytes,
        failed: (e: unknown) => {
          throw e;
        },
      },
    });
  const cache = new TextureCache(gl);
  cache.acquire(t);
  expect(upload.mock.calls[0].at(-1)).toBe(bytes);
  t.dispose();
  cache.dispose();
});

it.each(["rgba8sint", "rgba8uint"] as const)(
  "uploads full and partial native %s texels from an offset byte view",
  (format) => {
    const { gl } = createRecordingGl(),
      image = vi.spyOn(gl, "texImage2D"),
      sub = vi.fn<NonNullable<WebglContext["texSubImage2D"]>>();
    gl.texSubImage2D = sub;
    const cache = new TextureCache(gl);
    const data = Uint8Array.from([
      11, 12, 0, 127, 128, 255, 2, 3, 222, 4, 99,
    ]).subarray(2, 10);
    const t = new Texture({ width: 2, height: 1, format, data }),
      signed = format === "rgba8sint";
    expect(cache.acquire(t)).toBeNull();
    const resource = cache.acquireResource(t)!;
    const args = image.mock.calls.at(-1)!;
    expect(args[2]).toBe(signed ? 0x8d8e : 0x8d7c);
    expect(args.slice(6, 8)).toEqual([0x8d99, signed ? 0x1400 : 0x1401]);
    expect(Array.from(args[8] as Uint8Array)).toEqual(
      signed ? [0, 127, -128, -1, 2, 3, -34, 4] : Array.from(data),
    );
    t.markDirty(new Rectangle2(1, 0, 1, 1));
    expect(cache.acquireResource(t)!.texture).toBe(resource.texture);
    expect(Array.from(sub.mock.calls[0][8] as Uint8Array)).toEqual(
      signed ? [2, 3, -34, 4] : [2, 3, 222, 4],
    );
    t.dispose();
    cache.dispose();
  },
);
