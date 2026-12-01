import { expect, it, vi } from "vitest";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import { importWebglTexture } from "../src/external-texture.js";
import { TextureCache } from "../src/gl-texture.js";

it("keeps caller storage alive through wrapper and cache disposal", async () => {
  const handle = {};
  const gl = Object.assign(createRecordingGl().gl, {
    isTexture: (texture: object) => texture === handle,
    deleteTexture: vi.fn(),
  });
  expect(() => importWebglTexture(gl, {}, 1, 1)).toThrow(/live texture/);
  expect(() => importWebglTexture(gl, handle, 0, 1)).toThrow(/dimensions/);
  const wrapper = importWebglTexture(gl, handle, 2, 2);
  const cache = new TextureCache(gl);
  expect(cache.residency(wrapper)).toBe("resident");
  expect((await cache.acquireAsync(wrapper))?.texture).toBe(handle);
  expect(cache.size).toBe(0);
  expect(() =>
    new TextureCache(createRecordingGl().gl).acquire(wrapper),
  ).toThrow(/another/);
  cache.dispose();
  expect(cache.residency(wrapper)).toBe("absent");
  expect(wrapper.version).toBe(0);
  wrapper.dispose();
  expect(wrapper.version).toBe(1);
  const fresh = new TextureCache(gl);
  expect(fresh.acquire(wrapper)).toBeNull();
  expect(await fresh.acquireAsync(wrapper)).toBeNull();
  expect(fresh.size).toBe(0);
  expect(fresh.residency(wrapper)).toBe("absent");
  expect(gl.deleteTexture).not.toHaveBeenCalled();
});
