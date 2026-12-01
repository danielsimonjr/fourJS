import { AssetManager } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { expect, it, vi } from "vitest";
import { framedTds } from "../../assets/tests/tds-fixture.js";
import { createTdsSceneLoader } from "../src/tds-images.js";

it("decodes one shared 3DS image per URI and independently tags the color and data variants", async () => {
  const fetch = vi.fn((_url: string) =>
    Promise.resolve(new Response(Uint8Array.of(25, 100, 160, 255))),
  );
  const manager = new AssetManager({ fetch });
  const decode = vi.fn((buffer: ArrayBuffer) => ({
    width: 1,
    height: 1,
    data: new Uint8Array(buffer),
  }));
  const input = framedTds(false, undefined, "folder\\image.png");
  const loader = createTdsSceneLoader({
    imageManager: manager,
    images: { decode },
  });
  const scene = await loader.load(
    new Response(input),
    "https://example.test/sets/a.3ds?mesh=1",
  );
  const mat = scene.meshes[0].material;
  const color = mat.getTexture("map") as Texture,
    bump = mat.getTexture("bumpMap") as Texture;
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "https://example.test/sets/folder/image.png",
  ]);
  expect(decode).toHaveBeenCalledTimes(1);
  expect(color.source.colorSpace).toBe("srgb");
  expect(bump.source.colorSpace).toBe("linear");
  expect(color.source.data).toBe(bump.source.data);
  expect(color.source.minFilter).toBe("linear-mipmap-linear");
  expect(mat.getTexture("alphaMap")).toBe(bump);
  expect(mat.getTexture("specularMap")).toBe(bump);
  scene.dispose();
  scene.dispose();
  expect(color.disposed && bump.disposed).toBe(true);
  manager.dispose();
});
it("propagates failed and cancelled image loads and releases owned textures without disposing a shared manager", async () => {
  const fetch = vi.fn((url: string) =>
    Promise.resolve(
      new Response(Uint8Array.of(255, 255, 255, 255), {
        status: url.endsWith("specular.png") ? 404 : 200,
      }),
    ),
  );
  const manager = new AssetManager({ fetch });
  const loader = createTdsSceneLoader({
    images: {
      decode: (buffer) => ({
        width: 1,
        height: 1,
        data: new Uint8Array(buffer),
      }),
    },
    imageManager: manager,
    resourcePath: "../images/",
  });
  const dispose = vi.spyOn(Texture.prototype, "dispose");
  try {
    await expect(
      loader.load(new Response(framedTds(false)), "/sets/model.3ds"),
    ).rejects.toThrow();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/images/diffuse.png",
      "/images/specular.png",
    ]);
    expect(dispose).toHaveBeenCalledTimes(4);
    const controller = new AbortController();
    controller.abort();
    await expect(
      loader.load(new Response(framedTds(false)), "/sets/model.3ds", {
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    dispose.mockRestore();
    manager.dispose();
  }
});

it("keeps untextured meshes renderable when optional map chunks have no filename", async () => {
  const fetch = vi.fn(() =>
    Promise.reject(new Error("unexpected image request")),
  );
  const manager = new AssetManager({ fetch });
  const loader = createTdsSceneLoader({
    images: {
      decode: () => {
        throw new Error("unexpected decode");
      },
    },
    imageManager: manager,
  });
  const build = await loader.load(
    new Response(framedTds(false, undefined, "")),
    "panel.3ds",
  );
  expect(build.meshes).toHaveLength(1);
  expect(fetch).not.toHaveBeenCalled();
  build.dispose();
  manager.dispose();
});
