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
  class Raw extends DataTextureLoader {
    parse(bytes) {
      return { width: 1, height: 2, data: new Uint8Array(bytes), flipY: false };
    }
  }
  const bytes = Uint8Array.of(4, 3, 2, 1, 5, 6, 7, 8).buffer;
  const raw = new Raw();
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
  vi.stubGlobal("createImageBitmap", async (blob) =>
    decode(await blob.arrayBuffer()),
  );
  const ref = new ImageBitmapLoader(),
    native = createImageLoader(decode);
  const load = async (url) => native.load(await fetch(url), url);
  const image = await load("good"),
    expected = await ref.loadAsync("good");
  expect([image.width, image.height]).toEqual([
    expected.width,
    expected.height,
  ]);
  image.dispose();
  expected.close();
  await expect(ref.loadAsync("bad")).rejects.toThrow("invalid bitmap");
  await expect(load("bad")).rejects.toThrow("invalid bitmap");
});
