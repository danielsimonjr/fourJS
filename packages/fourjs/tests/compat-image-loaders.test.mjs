import { afterEach, expect, it, vi } from "vitest";
import {
  ImageLoader,
  ImageBitmapLoader,
  TextureLoader,
  DataTextureLoader,
} from "../src/compat/image-loaders.js";
import { LoadingManager } from "../src/compat/loading-manager.js";
import { FileLoader } from "../src/compat/file-loader.js";
import { Cache } from "../src/compat/loader-utils.js";
import {
  DataTexture,
  Texture,
  RGBAFormat,
  UnsignedByteType,
  NearestFilter,
  ClampToEdgeWrapping,
} from "../src/compat/texture.js";

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2NgYGAAAAAEAAEnNCcKAAAAAElFTkSuQmCC";
class Picture {
  naturalWidth = 1;
  naturalHeight = 1;
  width = 1;
  height = 1;
  async decode() {
    expect(this.src).toMatch(/^blob:/);
  }
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Cache.enabled = false;
  Cache.clear();
});

it("isolates cached representations and bypasses private request policies", async () => {
  const fetch = vi.fn(async () => new Response("23"));
  vi.stubGlobal("fetch", fetch);
  Cache.enabled = true;
  const loader = new FileLoader();
  expect(await loader.loadAsync("asset")).toBe("23");
  expect(await loader.loadAsync("asset")).toBe("23");
  expect(Cache.get("file:asset")).toBe("23");
  expect(await loader.setResponseType("json").loadAsync("asset")).toBe(23);
  expect(
    await loader.setResponseType("").loadAsync('["asset","json",""]'),
  ).toBe("23");
  expect(fetch).toHaveBeenCalledTimes(3);
  await loader.setWithCredentials(true).loadAsync("asset");
  await loader.setWithCredentials(false).setCache("reload").loadAsync("asset");
  await loader
    .setCache("default")
    .setRequestHeader({ Accept: "text/plain" })
    .loadAsync("asset");
  expect(fetch).toHaveBeenCalledTimes(6);
});

it("decodes each element in its own request and releases temporary object URLs", async () => {
  vi.stubGlobal("Image", Picture);
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const progress = vi.fn(),
    end = vi.fn();
  const manager = new LoadingManager(end).setURLModifier(() => png);
  const loader = new ImageLoader(manager).setCrossOrigin("use-credentials");
  const initial = [];
  const [a, b] = await Promise.all(
    ["a", "b"].map(
      (key) =>
        new Promise((ok, fail) =>
          initial.push(loader.load(key, ok, progress, fail)),
        ),
    ),
  );
  expect([a, b]).toEqual(initial);
  expect(a).not.toBe(b);
  expect(a.crossOrigin).toBe("use-credentials");
  expect(revoke).toHaveBeenCalledTimes(2);
  expect(progress).toHaveBeenCalled();
  expect(end).toHaveBeenCalledOnce();
  const textureLoader = new TextureLoader(manager);
  let placeholder;
  const texture = await new Promise((ok, fail) => {
    placeholder = textureLoader.load("texture", ok, undefined, fail);
    expect(placeholder).toBeInstanceOf(Texture);
  });
  expect(placeholder).toBe(texture);
  expect(texture.image).toBeInstanceOf(Picture);
  expect(texture.version).toBe(1);
  texture.dispose();
});

it("propagates missing environments, bad headers and platform decode failures", async () => {
  await expect(new ImageLoader().loadAsync(png)).rejects.toThrow(/element/);
  await expect(new TextureLoader().loadAsync(png)).rejects.toThrow(/element/);
  await expect(new ImageBitmapLoader().loadAsync(png)).rejects.toThrow(
    /createImageBitmap/,
  );
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const manager = new LoadingManager(vi.fn(), vi.fn(), vi.fn());
  vi.stubGlobal(
    "Image",
    class extends Picture {
      async decode() {
        throw new Error("decode failed");
      }
    },
  );
  const loader = new ImageLoader(manager);
  await expect(loader.loadAsync("data:text/plain,hello")).rejects.toThrow(
    /probe/,
  );
  expect(revoke).not.toHaveBeenCalled();
  await expect(loader.loadAsync(png)).rejects.toThrow(/decode failed/);
  expect(revoke).toHaveBeenCalledOnce();
  vi.stubGlobal(
    "Image",
    class extends Picture {
      naturalWidth = 0;
    },
  );
  await expect(loader.loadAsync(png)).rejects.toThrow();
  expect(manager.onError).toHaveBeenCalledTimes(3);
});

it("returns caller-owned bitmaps with a snapshot of bounded resize options", async () => {
  const bitmap = { width: 1, height: 1, close: vi.fn() };
  const decode = vi.fn(async () => bitmap);
  vi.stubGlobal("createImageBitmap", decode);
  const loader = new ImageBitmapLoader();
  expect(loader.isImageBitmapLoader).toBe(true);
  expect(await loader.loadAsync(png)).toBe(bitmap);
  for (const settings of [
    { resizeWidth: 4 },
    { resizeHeight: 2 },
    { resizeWidth: 4, resizeHeight: 5, imageOrientation: "flipY" },
  ]) {
    const request = loader.setOptions(settings).loadAsync(png);
    loader.setOptions({});
    expect(await request).toBe(bitmap);
    expect(decode).toHaveBeenLastCalledWith(expect.any(Blob), settings);
  }
  expect(bitmap.close).not.toHaveBeenCalled();
  for (const settings of [
    { resizeWidth: 2.5 },
    { resizeWidth: 0 },
    { resizeHeight: -1 },
    { resizeWidth: 1 << 20 },
    { resizeHeight: NaN },
  ])
    await expect(loader.setOptions(settings).loadAsync(png)).rejects.toThrow(
      /resize/,
    );
  expect(decode).toHaveBeenCalledTimes(4);
  bitmap.close();
});

it("closes the decoded bitmap if aborted while waiting for the platform decoder", async () => {
  const bitmap = { width: 1, height: 1, close: vi.fn() };
  const loader = new ImageBitmapLoader();
  vi.stubGlobal("createImageBitmap", async () => {
    loader.abort();
    return bitmap;
  });
  await expect(loader.loadAsync(png)).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(bitmap.close).toHaveBeenCalledOnce();
});

it("updates a caller-visible packed texture after subclass parsing", async () => {
  class Raw extends DataTextureLoader {
    parse(bytes) {
      return {
        width: 1,
        height: 1,
        data: new Uint8Array(bytes),
        format: RGBAFormat,
        type: UnsignedByteType,
        magFilter: NearestFilter,
        minFilter: NearestFilter,
        wrapS: ClampToEdgeWrapping,
        wrapT: ClampToEdgeWrapping,
        anisotropy: 1,
        colorSpace: "",
        generateMipmaps: false,
        flipY: true,
      };
    }
  }
  const url = "data:application/octet-stream;base64,AQIDBA==";
  const loader = new Raw();
  let initial;
  const { texture, info } = await new Promise((ok, fail) => {
    initial = loader.load(
      url,
      (texture, info) => ok({ texture, info }),
      undefined,
      fail,
    );
  });
  expect(initial).toBeInstanceOf(DataTexture);
  expect(texture).toBe(initial);
  expect(info.data).toEqual(new Uint8Array([1, 2, 3, 4]));
  expect(texture.image.data).toBe(info.data);
  expect(texture.flipY).toBe(true);
  expect(texture.version).toBe(1);
  texture.dispose();
  loader.parse = () => ({
    image: { width: 1, height: 1, data: new Uint8Array(4) },
  });
  const packed = await loader.loadAsync(url);
  expect(packed.width).toBe(1);
  packed.dispose();
  for (const bad of [
    {},
    { width: 1 },
    { width: 1, height: 2 },
    { image: { data: [] } },
  ]) {
    loader.parse = () => bad;
    await expect(loader.loadAsync(url)).rejects.toThrow(/packed/);
  }
  await expect(new DataTextureLoader().loadAsync(url)).rejects.toThrow(/parse/);
});

it("reports callback-only failures and balances each default error path", async () => {
  vi.stubGlobal("Image", Picture);
  vi.stubGlobal("createImageBitmap", vi.fn());
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const pending = [];
  for (const Read of [
    ImageLoader,
    TextureLoader,
    ImageBitmapLoader,
    DataTextureLoader,
    FileLoader,
  ]) {
    pending.push(
      new Promise((resolve) => {
        const manager = new LoadingManager(resolve);
        const loader = new Read(manager);
        if (loader instanceof FileLoader) loader.setResponseType("json");
        loader.load("data:text/plain,broken");
      }),
    );
  }
  await Promise.all(pending);
  expect(log).toHaveBeenCalledTimes(pending.length);
});

it.each([ImageLoader, TextureLoader])(
  "does not publish %s pixels after cancellation during decode",
  async (Read) => {
    const manager = new LoadingManager();
    let temp;
    vi.stubGlobal(
      "Image",
      class extends Picture {
        async decode() {
          temp = this;
          manager.abort();
        }
      },
    );
    const loader = new Read(manager);
    let initial;
    const error = await new Promise((resolve, reject) => {
      initial = loader.load(png, reject, undefined, resolve);
    });
    expect(error.name).toEqual("AbortError");
    expect(temp.src).toBe("");
    if (Read === TextureLoader) {
      expect(initial.image).toBeNull();
      expect(initial.version).toBe(0);
      initial.dispose();
    }
  },
);

it("uses the image credential policy for network transfer before local decoding", async () => {
  const data = await (await fetch(png)).arrayBuffer();
  const request = vi.fn(async () => new Response(data));
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("Image", Picture);
  const loader = new ImageLoader();
  for (const [policy, expected] of [
    ["anonymous", "same-origin"],
    ["use-credentials", "include"],
  ]) {
    const image = await loader.setCrossOrigin(policy).loadAsync("asset.png");
    expect(image.crossOrigin).toBe(policy);
    expect(request.mock.calls.at(-1)[1].credentials).toEqual(expected);
  }
});

it("leaves the bound placeholder valid when the declared shape exceeds the decoded bytes", async () => {
  const loader = new DataTextureLoader();
  loader.parse = () => ({
    width: 2,
    height: 2,
    data: new Uint8Array(4),
    flipY: true,
  });
  let texture;
  const failure = await new Promise((resolve, reject) => {
    texture = loader.load(png, reject, undefined, resolve);
  });
  expect(failure).toBeInstanceOf(Error);
  expect(texture.image.data).toBeNull();
  expect(texture.flipY).toBe(false);
  expect(texture.width).toBe(1);
  expect(() => texture.native).not.toThrow();
  texture.dispose();
});
