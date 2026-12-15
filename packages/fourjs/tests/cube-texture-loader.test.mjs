import {
  AssetManager,
  createImageLoader,
  createTextureLoader,
} from "@fourjs/assets";
import {
  CubeTextureLoader,
  ImageLoader,
  TextureLoader,
  CubeTexture,
  DataTexture,
  DataUtils,
} from "three";
import { HDRCubeTextureLoader } from "three/addons/loaders/HDRCubeTextureLoader.js";
import { expect, it, vi } from "vitest";
import { createCubeTextureLoader } from "../src/index.js";

const rgba = (face) =>
  Uint8Array.from({ length: 16 }, (_, i) =>
    i % 4 === 3 ? 255 : 9 + 32 * face + 4 * Math.floor(i / 4) + (i % 4),
  );
const urls = Array.from({ length: 6 }, (_, i) => String(i));
const size = 2;
function compareFaces(native, expected, hdr) {
  const actual = hdr ? new Uint16Array(native.data.buffer) : native.data;
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        for (let c = 0; c < 4; c++) {
          const source = expected[face === 0 ? 1 : face === 1 ? 0 : face],
            a = actual[((face * size + y) * size + x) * 4 + c],
            b = source[(y * size + (size - 1 - x)) * 4 + c];
          if (hdr) expect(Math.abs(a - b)).toBeLessThanOrEqual(1);
          else expect(a).toBe(b);
        }
}
it("matches face order and both image axes for an asymmetric r187 cube, releasing all face references", async () => {
  const manager = new AssetManager({
      fetch: async (url) => new Response(Uint8Array.of(Number(url))),
    }),
    release = vi.spyOn(manager, "release");
  const reference = new CubeTexture(
    urls.map((url) => new DataTexture(rgba(Number(url)), 2, 2)),
  );
  const load = createCubeTextureLoader({
    format: "rgba8",
    decode: (buffer) => ({
      width: 2,
      height: 2,
      data: rgba(new Uint8Array(buffer)[0]),
    }),
  });
  const native = await load(manager, urls);
  try {
    expect(native.colorSpace).toBe("srgb");
    expect(native.mipmaps).toBe(true);
    compareFaces(
      native,
      reference.images.map((tex) => tex.image.data),
      false,
    );
    expect(release).toHaveBeenCalledTimes(6);
    for (const [url, loader] of release.mock.calls)
      expect(manager.refCount(url, loader)).toBe(0);
  } finally {
    native.dispose();
    reference.images.forEach((t) => t.dispose());
    reference.dispose();
    manager.dispose();
  }
});
it("reconstructs six real Radiance files with the same HDR texels as Three.HDRCubeTextureLoader", async () => {
  const hdrUrls = urls.map((_, f) => {
    const bytes = rgba(f);
    for (let p = 0; p < 4; p++) bytes[4 * p + 3] = p === 3 ? 147 : 130;
    const header = Buffer.from(
      "#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n",
    );
    return (
      "data:application/octet-stream;base64," +
      Buffer.concat([header, bytes]).toString("base64")
    );
  });
  vi.stubGlobal(
    "ProgressEvent",
    class extends Event {
      constructor(type, options) {
        super(type);
        Object.assign(this, options);
      }
    },
  );
  const manager = new AssetManager({ fetch: globalThis.fetch });
  try {
    const reference = await new HDRCubeTextureLoader().loadAsync(hdrUrls),
      native = await createCubeTextureLoader({ format: "rgbe" })(
        manager,
        hdrUrls,
      );
    const packed = await createCubeTextureLoader({
      format: "rgbe",
      sampleType: "half",
      maximumDecodedBytes: 32,
    })(manager, hdrUrls);
    try {
      expect(packed.data).toEqual(native.data);
      expect(native.format).toBe("rgba16float");
      expect(native.colorSpace).toBe("linear");
      expect(native.mipmaps).toBe(false);
      compareFaces(
        native,
        reference.images.map((t) => t.image.data),
        true,
      );
      expect(
        Math.max(
          ...Array.from(
            new Uint16Array(native.data.buffer),
            DataUtils.fromHalfFloat,
          ),
        ),
      ).toBe(65504);
    } finally {
      packed.dispose();
      reference.images.forEach((t) => t.dispose());
      reference.dispose();
      native.dispose();
    }
  } finally {
    manager.dispose();
    vi.unstubAllGlobals();
  }
});
it("coalesces repeated URLs and releases every completed request after failed, cancelled or invalid captures", async () => {
  const fetch = vi.fn(
      async (url) => new Response(url, { status: url === "bad" ? 404 : 200 }),
    ),
    manager = new AssetManager({ fetch }),
    release = vi.spyOn(manager, "release");
  const options = {
      format: "rgba8",
      decode: () => ({ width: 1, height: 1, data: new Uint8Array(4) }),
    },
    load = createCubeTextureLoader(options);
  const repeated = Array(6).fill("0");
  const cube = await load(manager, repeated);
  cube.dispose();
  expect(fetch).toHaveBeenCalledTimes(1);
  release.mockClear();
  await expect(
    load(manager, ["0", "1", "2", "3", "bad", "5"]),
  ).rejects.toThrow();
  expect(release).toHaveBeenCalledTimes(5);
  await expect(
    load(manager, repeated, { signal: AbortSignal.abort() }),
  ).rejects.toThrow();
  await expect(load(manager, ["x"])).rejects.toThrow(/six/);
  await expect(load(manager, new Array(6))).rejects.toThrow(/six/);
  await expect(
    createCubeTextureLoader({ ...options, maximumCubeBytes: 23 })(
      manager,
      repeated,
    ),
  ).rejects.toThrow(/byte limit/);
  expect(() =>
    createCubeTextureLoader({ ...options, maximumCubeBytes: 0 }),
  ).toThrow();
  const uneven = createCubeTextureLoader({
    ...options,
    decode: () => ({ width: 1, height: 2, data: new Uint8Array(8) }),
  });
  await expect(uneven(manager, repeated)).rejects.toThrow(/shape/);
  manager.dispose();
});

it("resolves image requests and preserves r187 texture orientation when faces finish in reverse order", async () => {
  const pending = [];
  class Image extends EventTarget {
    set src(url) {
      this.url = url;
      this.width = this.height = 2;
      this.data = rgba(Number(url.split("/").pop()));
      pending.push(this);
    }
  }
  vi.stubGlobal("document", { createElementNS: () => new Image() });
  const resolved = [];
  const manager = new AssetManager({
    fetch: async (url) => {
      resolved.push(url);
      return new Response(Uint8Array.of(Number(url.split("/").pop())));
    },
  }).setURLModifier((url) => "faces/" + url);
  const decode = (bytes) => ({
    width: 2,
    height: 2,
    data: rgba(new Uint8Array(bytes)[0]),
    close() {},
  });
  try {
    const images = new ImageLoader(),
      textures = new TextureLoader(),
      cubes = new CubeTextureLoader();
    images.setPath("faces/");
    images.setCrossOrigin("use-credentials");
    textures.setPath("faces/");
    cubes.setPath("faces/");
    const image = new Promise((resolve, reject) =>
      images.load("2", resolve, undefined, reject),
    );
    const texture = new Promise((resolve, reject) =>
      textures.load("3", resolve, undefined, reject),
    );
    const cube = new Promise((resolve, reject) =>
      cubes.load(urls, resolve, undefined, reject),
    );
    for (const img of pending.reverse()) img.dispatchEvent(new Event("load"));
    const [refImage, refTexture, refCube] = await Promise.all([
      image,
      texture,
      cube,
    ]);
    const nativeImage = await manager.load("2", createImageLoader(decode));
    expect(resolved).toEqual([refImage.url]);
    expect(refImage.crossOrigin).toBe("use-credentials");
    expect([nativeImage.width, nativeImage.height]).toEqual([
      refImage.width,
      refImage.height,
    ]);
    const native = await manager.load("3", createTextureLoader({ decode }));
    const rows = refTexture.image.data;
    expect(refTexture.flipY).toBe(true);
    expect([...native.data]).toEqual([...rows.slice(8), ...rows.slice(0, 8)]);
    const packed = await createCubeTextureLoader({ format: "rgba8", decode })(
      manager,
      urls,
    );
    compareFaces(
      packed,
      refCube.images.map((img) => img.data),
      false,
    );
    packed.dispose();
    refTexture.dispose();
    refCube.dispose();
  } finally {
    manager.dispose();
    vi.unstubAllGlobals();
  }
});
