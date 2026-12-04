import { describe, expect, it, vi } from "vitest";
import { Texture } from "@fourjs/render";
import { PACKAGE_NAME } from "../src/index.js";
import { TextureCache } from "../src/gl-texture.js";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";

describe("@fourjs/render-webgl", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@fourjs/render-webgl");
  });

  it("applies premultiplyAlpha and skips mip generation when auto-update is off", () => {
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
    const chained = new Texture({
      width: 2,
      height: 2,
      data: new Uint8Array(16),
      mipmaps: true,
    });
    cache.acquire(chained);
    expect(mipmap).toHaveBeenCalled();
    premultiplied.dispose();
    frozen.dispose();
    chained.dispose();
    cache.dispose();
  });

  it("resolves async uploads immediately when the host has no timers", async () => {
    const { gl } = createRecordingGl();
    gl.fenceSync = vi.fn(() => ({}));
    gl.deleteSync = vi.fn();
    gl.clientWaitSync = vi
      .fn()
      .mockReturnValueOnce(0x911b)
      .mockReturnValue(0x911a);
    const cache = new TextureCache(gl);
    const texture = new Texture({
      width: 1,
      height: 1,
      data: new Uint8Array(4),
    });
    const host = globalThis as { setTimeout?: typeof setTimeout };
    const previous = host.setTimeout;
    delete host.setTimeout;
    try {
      expect(await cache.acquireAsync(texture)).not.toBeNull();
    } finally {
      host.setTimeout = previous;
    }
    texture.dispose();
    cache.dispose();
  });
});
