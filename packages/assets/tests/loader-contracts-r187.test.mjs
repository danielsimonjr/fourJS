import { it, expect, vi, afterEach } from "vitest";
import {
  AssetManager,
  createImageLoader,
  createTextureLoader,
  textLoader,
  createTextLoader,
} from "../src/index.js";

afterEach(() => vi.unstubAllGlobals());

it("matches default URL rewriting, Loader promises, cache hits and eviction with manager-local ownership", async () => {
  const url = "https://assets.test/paint";
  const rewrite = (name) => (name === "paint" ? url : name);
  // Text, transport count and cached text after each r187 FileLoader request.
  // The cache entry is removed before the third request.
  const reference = {
    url: "https://assets.test/paint",
    loads: [
      ["red", 1, "red"],
      ["red", 1, "red"],
      ["red", 2, "red"],
    ],
  };
  const nativeFetch = vi.fn(async () => new Response("red"));
  const manager = new AssetManager({ fetch: nativeFetch }).setURLModifier(
    rewrite,
  );
  try {
    expect(manager.resolveURL("paint")).toBe(reference.url);
    for (const [i, [text, requests, cached]] of reference.loads.entries()) {
      if (i === 2) {
        manager.clear();
        expect(manager.get("paint", textLoader)).toBeUndefined();
      }
      expect(await manager.load("paint", textLoader)).toBe(text);
      expect(nativeFetch).toHaveBeenCalledTimes(requests);
      expect(manager.get("paint", textLoader)).toBe(cached);
    }
    const failure = new Error("transport offline");
    nativeFetch.mockRejectedValueOnce(failure);
    await expect(manager.load(url + "/missing", textLoader)).rejects.toThrow();
    expect(manager.has(url + "/missing", textLoader)).toBe(false);
  } finally {
    manager.dispose();
  }
});

it("preserves data texture rows for an unflipped, externally decoded surface", async () => {
  const decode = (bytes) => ({
    width: 1,
    height: 2,
    data: new Uint8Array(bytes),
    flipY: false,
  });
  const bytes = Uint8Array.of(4, 3, 2, 1, 5, 6, 7, 8).buffer;
  const actual = await createTextureLoader({
    decode,
    flipY: false,
  }).load(new Response(bytes), "raw");
  // Width, height and bytes of the r187 DataTexture.
  expect([actual.width, actual.height, actual.data]).toEqual([
    1,
    2,
    new Uint8Array([4, 3, 2, 1, 5, 6, 7, 8]),
  ]);
  actual.dispose();
});

it("delivers encoded bytes to bitmap decoders and propagates failures", async () => {
  vi.stubGlobal(
    "fetch",
    async (url) => new Response(Uint8Array.of(url.endsWith("good") ? 3 : 0, 2)),
  );
  const decode = (bytes) => {
    const [width, height] = new Uint8Array(bytes);
    if (!width) throw new Error("invalid bitmap");
    return { width, height, close() {} };
  };
  vi.stubGlobal("createImageBitmap", async (blob, options) => ({
    ...decode(await blob.arrayBuffer()),
    orientation: options.imageOrientation,
  }));
  const native = createImageLoader((bytes) =>
    createImageBitmap(new Blob([bytes]), { imageOrientation: "flipY" }),
  );
  const load = async (url) => native.load(await fetch(url), url);
  const image = await load("good"),
    // The bitmap from r187's ImageBitmapLoader.
    expected = { width: 3, height: 2, orientation: "flipY" };
  expect([image.width, image.height]).toEqual([
    expected.width,
    expected.height,
  ]);
  expect(image.bitmap.orientation).toBe(expected.orientation);
  image.dispose();
  await expect(load("bad")).rejects.toThrow("invalid bitmap");
});

it("decodes non-UTF-8 text with the same charset as r187 MIME overrides", async () => {
  const bytes = Uint8Array.of(0x80, 0x20, 0xe9, 0x20, 0x81, 0x9f);
  const url = "https://assets.test/text";
  const manager = new AssetManager({ fetch: async () => new Response(bytes) });
  const actual = await manager.load(url, createTextLoader("windows-1252"));
  // r187 reads the same text with a windows-1252 MIME type.
  expect(actual).toBe("€ é \u0081Ÿ");
  expect(await manager.load(url, createTextLoader("iso-8859-1"))).toBe(actual);
  expect(await manager.load(url, textLoader)).not.toBe(actual);
  expect(() => createTextLoader("unrecognized-label")).toThrow(RangeError);
  manager.dispose();
});

it("cancels pending bitmap and file requests through transport signals", async () => {
  const signals = [];
  const pending = (_, options) =>
    new Promise((_, reject) => {
      const { signal } = options;
      signals.push(signal);
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
  vi.stubGlobal("createImageBitmap", vi.fn());
  const manager = new AssetManager({
    fetch: pending,
    abortController: () => new AbortController(),
  });
  const a = manager.load("a", textLoader),
    b = manager.load("b", createImageLoader(createImageBitmap));
  const result = Promise.allSettled([a, b]);
  manager.abort();
  expect((await result).map((r) => r.status)).toEqual(["rejected", "rejected"]);
  expect(signals.map((s) => s.aborted)).toEqual([true, true]);
  expect(createImageBitmap).not.toHaveBeenCalled();
  manager.dispose();
});
