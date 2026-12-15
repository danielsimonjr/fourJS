import { it, expect, vi, afterEach } from "vitest";
import {
  Cache,
  DefaultLoadingManager,
  Loader,
  FileLoader,
  DataTextureLoader,
  ImageBitmapLoader,
} from "three";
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
  const old = Cache.enabled;
  const fetch = vi.fn(async () => ({ status: 200, text: async () => "red" }));
  vi.stubGlobal("fetch", fetch);
  const nativeFetch = vi.fn(async () => new Response("red"));
  const manager = new AssetManager({ fetch: nativeFetch }).setURLModifier(
    rewrite,
  );
  Cache.enabled = true;
  DefaultLoadingManager.setURLModifier(rewrite);
  const loader = new FileLoader();
  try {
    expect(manager.resolveURL("paint")).toBe(
      DefaultLoadingManager.resolveURL("paint"),
    );
    for (let i = 0; i < 2; i++) {
      const expected = await Loader.prototype.loadAsync.call(loader, "paint");
      expect(await manager.load("paint", textLoader)).toBe(expected);
    }
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(nativeFetch).toHaveBeenCalledTimes(1);
    expect(Cache.get("file:" + url)).toBe("red");
    expect(manager.get("paint", textLoader)).toBe(Cache.get("file:" + url));
    Cache.remove("file:" + url);
    manager.clear();
    expect(manager.get("paint", textLoader)).toBeUndefined();
    expect(await manager.load("paint", textLoader)).toBe(
      await loader.loadAsync("paint"),
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(nativeFetch).toHaveBeenCalledTimes(2);
    const failure = new Error("transport offline");
    fetch.mockRejectedValueOnce(failure);
    nativeFetch.mockRejectedValueOnce(failure);
    await expect(
      Loader.prototype.loadAsync.call(loader, url + "/missing"),
    ).rejects.toBe(failure);
    await expect(manager.load(url + "/missing", textLoader)).rejects.toThrow();
    expect(manager.has(url + "/missing", textLoader)).toBe(false);
  } finally {
    manager.dispose();
    Cache.remove("file:" + url);
    Cache.enabled = old;
    DefaultLoadingManager.setURLModifier(undefined);
  }
});

it("preserves data texture rows for an unflipped, externally decoded surface", async () => {
  const raw = new DataTextureLoader();
  raw.parse = (bytes) => ({
    width: 1,
    height: 2,
    data: new Uint8Array(bytes),
    flipY: false,
  });
  const bytes = Uint8Array.of(4, 3, 2, 1, 5, 6, 7, 8).buffer;
  vi.stubGlobal("fetch", async () => ({
    status: 200,
    arrayBuffer: async () => bytes,
  }));
  const fetched = await new Promise((resolve, reject) =>
    raw.load("https://assets.test/raw", resolve, undefined, reject),
  );
  const ref = raw.createDataTexture(bytes);
  const actual = await createTextureLoader({
    decode: (b) => raw.parse(b),
    flipY: false,
  }).load(new Response(bytes), "raw");
  expect([actual.width, actual.height, actual.data]).toEqual([
    ref.image.width,
    ref.image.height,
    ref.image.data,
  ]);
  expect(actual.data).toEqual(fetched.image.data);
  fetched.dispose();
  ref.dispose();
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
  const ref = new ImageBitmapLoader(),
    native = createImageLoader((bytes) =>
      createImageBitmap(new Blob([bytes]), { imageOrientation: "flipY" }),
    );
  ref.setOptions({ imageOrientation: "flipY" });
  const load = async (url) => native.load(await fetch(url), url);
  const image = await load("good"),
    expected = await new Promise((resolve, reject) =>
      ref.load("good", resolve, undefined, reject),
    );
  expect([image.width, image.height]).toEqual([
    expected.width,
    expected.height,
  ]);
  expect(image.bitmap.orientation).toBe(expected.orientation);
  image.dispose();
  expected.close();
  await expect(ref.loadAsync("bad")).rejects.toThrow("invalid bitmap");
  await expect(load("bad")).rejects.toThrow("invalid bitmap");
});

it("decodes non-UTF-8 text with the same charset as r187 MIME overrides", async () => {
  const bytes = Uint8Array.of(0x80, 0x20, 0xe9);
  vi.stubGlobal("fetch", async () => ({
    status: 200,
    arrayBuffer: async () => bytes.buffer,
  }));
  const ref = new FileLoader();
  ref.setMimeType('text/plain;charset="windows-1252"');
  const url = "https://assets.test/text";
  const manager = new AssetManager({ fetch: async () => new Response(bytes) });
  const actual = await manager.load(url, createTextLoader("windows-1252"));
  expect(actual).toBe(await ref.loadAsync(url));
  expect(actual).toBe("€ é");
  expect(await manager.load(url, textLoader)).not.toBe(actual);
  expect(() => createTextLoader("unrecognized-label")).toThrow(RangeError);
  manager.dispose();
});

it("cancels pending bitmap and file requests through transport signals", async () => {
  const signals = [];
  const pending = (request, options) =>
    new Promise((_, reject) => {
      const signal = options?.signal ?? request.signal;
      signals.push(signal);
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
  vi.stubGlobal("fetch", pending);
  vi.stubGlobal("createImageBitmap", vi.fn());
  const files = new FileLoader(),
    images = new ImageBitmapLoader();
  const a = files.loadAsync("https://cdn.test/a"),
    b = images.loadAsync("https://cdn.test/b");
  const manager = new AssetManager({
    fetch: pending,
    abortController: () => new AbortController(),
  });
  const c = manager.load("a", textLoader),
    d = manager.load("b", createImageLoader(createImageBitmap));
  const result = Promise.allSettled([a, b, c, d]);
  files.abort();
  images.abort();
  manager.abort();
  expect((await result).map((r) => r.status)).toEqual(
    Array(4).fill("rejected"),
  );
  expect(signals.map((s) => s.aborted)).toEqual([true, true, true, true]);
  expect(createImageBitmap).not.toHaveBeenCalled();
  manager.dispose();
});
