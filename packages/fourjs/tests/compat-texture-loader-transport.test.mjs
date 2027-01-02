import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { decodeFloat16 } from "@fourjs/core";
import { liveTextureCount } from "@fourjs/render";
import { JXLLoader } from "../src/compat/addons/loaders/JXLLoader.js";
import { KTX2Loader } from "../src/compat/addons/loaders/KTX2Loader.js";
import { LUTImageLoader } from "../src/compat/addons/loaders/LUTImageLoader.js";
import { UltraHDRLoader } from "../src/compat/addons/loaders/UltraHDRLoader.js";
import { LoadingManager } from "../src/compat/loading-manager.js";

const fixture = (name) =>
  readFileSync(new URL("../../assets/tests/fixtures/" + name, import.meta.url));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function expectDiscard(Loader, name) {
  const before = liveTextureCount();
  const manager = new LoadingManager();
  await new Promise((resolve, reject) => {
    manager.onLoad = resolve;
    new Loader(manager).load(name, undefined, undefined, reject);
  });
  expect(liveTextureCount()).toBe(before);
}

it("loads a JPEG XL texture with the authored linear texels", async () => {
  const bytes = fixture("jxl/linear-rgba.jxl");
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(bytes),
  );
  const loader = new JXLLoader();
  const texels = [
    0.125, 0.5, 2, 1, 1, 0.75, 0.375, 1, 4, 0.25, 0.5, 1, 0.5, 2, 1, 0.5,
  ];
  for (const texture of [
    await loader.loadAsync("image.jxl"),
    await loader.parse(bytes),
  ]) {
    try {
      expect([texture.image.width, texture.image.height]).toEqual([2, 2]);
      expect(Array.from(texture.image.data, decodeFloat16)).toEqual(texels);
    } finally {
      texture.dispose();
    }
  }
  await expectDiscard(JXLLoader, "image.jxl");
});

it("loads the KTX2 BC3 array with intact layer bytes and reports a closed decoder", async () => {
  const bytes = fixture("ktx2-raw/bc3-boundary-array.ktx2");
  // The GPU path needs block-aligned bounds. The two blocks per layer are unchanged.
  bytes.writeUInt32LE(8, 20);
  bytes.writeUInt32LE(4, 24);
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(bytes),
  );
  const loader = new KTX2Loader();
  const init = vi.fn(async () => {});
  await loader.detectSupportAsync({
    init,
    hasFeature: (feature) => feature.endsWith("-bc"),
  });
  expect(init).toHaveBeenCalledTimes(1);
  expect(loader.workerConfig).toEqual({
    astcSupported: false,
    etc1Supported: false,
    etc2Supported: false,
    dxtSupported: true,
    bptcSupported: true,
    pvrtcSupported: false,
  });
  const texture = await loader.loadAsync("faces.ktx2");
  try {
    expect(texture.isCompressedArrayTexture).toBe(true);
    expect([
      texture.image.width,
      texture.image.height,
      texture.image.depth,
    ]).toEqual([8, 4, 2]);
    const data = texture.mipmaps[0].data;
    expect(data).toHaveLength(64);
    expect([data[0], data[16], data[32], data[48]]).toEqual([64, 96, 128, 160]);
  } finally {
    texture.dispose();
  }
  await expectDiscard(KTX2Loader, "faces.ktx2");
  const notify = vi.fn();
  await expect(
    loader.dispose().parse(Uint8Array.from(bytes).buffer, undefined, notify),
  ).rejects.toThrow("KTX2Loader has been disposed.");
  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify.mock.calls[0][0].message).toBe("KTX2Loader has been disposed.");
});

it("uploads the fetched image strip as a two-slice LUT and closes the decoded bitmap", async () => {
  const pixels = Uint8Array.from({ length: 32 }, (_, index) => index);
  const close = vi.fn();
  const createBitmap = vi.fn(async () => ({
    width: 2,
    height: 4,
    data: pixels,
    close,
  }));
  vi.stubGlobal("createImageBitmap", createBitmap);
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(fixture("red.png")),
  );
  const result = await new LUTImageLoader().loadAsync("colors.png");
  try {
    expect(result.size).toBe(2);
    expect(Array.from(result.texture3D.image.data)).toEqual(Array.from(pixels));
    expect(createBitmap.mock.calls[0][1]).toMatchObject({
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
  } finally {
    result.texture3D.dispose();
  }
  await expectDiscard(LUTImageLoader, "colors.png");
  expect(close).toHaveBeenCalledTimes(2);
});

it("preserves the slice order of a vertical LUT read through a canvas", () => {
  const pixels = Uint8ClampedArray.from({ length: 32 }, (_, index) => index);
  const clearRect = vi.fn();
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return {
          clearRect,
          drawImage() {},
          getImageData: () => ({ data: pixels }),
        };
      }
    },
  );
  const loader = new LUTImageLoader();
  loader.flip = true;
  const result = loader.parse({ width: 2, height: 4 });
  try {
    expect(result.size).toBe(2);
    expect(clearRect).toHaveBeenCalledExactlyOnceWith(0, 0, 2, 4);
    expect(Array.from(result.texture3D.image.data)).toEqual([
      ...pixels.slice(8, 16),
      ...pixels.slice(0, 8),
      ...pixels.slice(24, 32),
      ...pixels.slice(16, 24),
    ]);
  } finally {
    result.texture3D.dispose();
  }
});

it("decodes the Ultra HDR base and gain images through browser readback and releases both bitmaps", async () => {
  const bytes = fixture("ultrahdr/patches.jpg");
  const close = vi.fn();
  const bitmaps = [
    { width: 32, height: 16, file: "base" },
    { width: 16, height: 8, file: "gain" },
  ];
  const decode = vi.fn().mockImplementation(async () => {
    const bitmap = bitmaps[decode.mock.calls.length - 1];
    return { ...bitmap, close };
  });
  vi.stubGlobal("createImageBitmap", undefined);
  vi.stubGlobal("OffscreenCanvas", undefined);
  await expect(
    new UltraHDRLoader().parse(Uint8Array.from(bytes).buffer),
  ).rejects.toThrow(
    "UltraHDRLoader requires browser createImageBitmap/OffscreenCanvas",
  );
  vi.stubGlobal("createImageBitmap", decode);
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        let image;
        return {
          drawImage(bitmap) {
            image = bitmap;
          },
          getImageData() {
            return {
              data: Uint8ClampedArray.from(
                fixture("ultrahdr/" + image.file + ".rgba"),
              ),
            };
          },
        };
      }
    },
  );
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(bytes),
  );
  const texture = await new UltraHDRLoader().loadAsync("hdr.jpg");
  try {
    expect([texture.image.width, texture.image.height]).toEqual([32, 16]);
    expect(texture.image.data).toHaveLength(32 * 16 * 4);
    expect(decodeFloat16(texture.image.data[3])).toBe(1);
    expect(close).toHaveBeenCalledTimes(2);
  } finally {
    texture.dispose();
  }
});
