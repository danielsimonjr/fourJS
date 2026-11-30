import { expect, it, vi } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { importWebgpuTexture } from "../src/external-texture.js";
import { WgpuTextureCache } from "../src/wgpu-texture.js";

it("borrows a validated view without billing, uploading or destroying source storage", async () => {
  const device = Object.assign(createRecordingGpu().device!, {
    pushErrorScope: vi.fn(),
    popErrorScope: vi
      .fn<() => Promise<{ message: string } | null>>()
      .mockResolvedValue(null),
  });
  const handle = {
    createView: vi.fn(() => ({})),
    destroy: vi.fn(),
    width: 2,
    height: 3,
    mipLevelCount: 1,
    dimension: "2d",
    depthOrArrayLayers: 1,
  };
  const wrapper = await importWebgpuTexture(device, handle, "nearest");
  const cache = new WgpuTextureCache(device);
  expect(cache.residency(wrapper)).toBe("resident");
  expect((await cache.acquireAsync(wrapper))?.texture).toBe(handle);
  expect(cache.acquire(wrapper)?.byteLength).toBe(0);
  expect(() =>
    new WgpuTextureCache(createRecordingGpu().device!).acquire(wrapper),
  ).toThrow(/another/);
  cache.dispose();
  expect(cache.residency(wrapper)).toBe("absent");
  expect(wrapper.disposed).toBe(false);
  wrapper.dispose();
  expect(new WgpuTextureCache(device).acquire(wrapper)).toBeNull();
  expect(handle.destroy).not.toHaveBeenCalled();
  await expect(
    importWebgpuTexture(device, {
      ...handle,
      dimension: "3d",
    } as typeof handle),
  ).rejects.toThrow(/2D/);
  handle.depthOrArrayLayers = 2;
  await expect(importWebgpuTexture(device, handle)).rejects.toThrow(/2D/);
  handle.depthOrArrayLayers = 1;
  device.popErrorScope.mockResolvedValueOnce({
    message: "incompatible sample type",
  });
  await expect(importWebgpuTexture(device, handle)).rejects.toThrow(
    "incompatible sample type",
  );
  handle.createView.mockImplementationOnce(() => {
    throw new Error("view failed");
  });
  await expect(importWebgpuTexture(device, handle)).rejects.toThrow(
    "view failed",
  );
  expect(device.popErrorScope.mock.calls.length).toBe(
    device.pushErrorScope.mock.calls.length,
  );
});
