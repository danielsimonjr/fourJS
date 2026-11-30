import { expect, it, vi } from "vitest";
import { Scene } from "@fourjs/scene";
import { WebgpuDepthCube, WebgpuRenderer } from "../src/index.js";
import { webgpuTargetResources } from "../src/target-resources.js";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
it("restores owned attachments after interrupted face rendering and releases the cube exactly once", async () => {
  const renderer = new WebgpuRenderer(),
    rec = createRecordingGpu(),
    root = new Scene();
  expect(() => new WebgpuDepthCube(renderer, 4)).toThrow(/live/);
  await withHostGpu(rec.gpu, () => renderer.initialize({ canvas: rec.canvas }));
  for (const size of [0, 1.5, Infinity, 1e9])
    expect(() => new WebgpuDepthCube(renderer, size)).toThrow(/size/);
  const failedAllocation = {
    createView: () => {
      throw new Error("invalid layer");
    },
    destroy: vi.fn(),
  };
  vi.spyOn(renderer.nativeDevice!, "createTexture").mockReturnValueOnce(
    failedAllocation,
  );
  expect(() => new WebgpuDepthCube(renderer, 4)).toThrow("invalid layer");
  expect(failedAllocation.destroy).toHaveBeenCalledOnce();
  const cube = new WebgpuDepthCube(renderer, 4),
    cache = renderer[webgpuTargetResources]()[1]!;
  expect(() => cube.renderFace(-1, root, [])).toThrow(/face/);
  vi.spyOn(cache, "acquire").mockReturnValueOnce(null);
  expect(() => cube.renderFace(1, root, [])).toThrow(/allocation/);
  vi.spyOn(renderer, "render").mockImplementationOnce(() => {
    throw new Error("draw");
  });
  expect(() => cube.renderFace(3, root, [])).toThrow("draw");
  cube.renderFace(5, root, []);
  const destroy = vi.spyOn(cube.texture, "destroy");
  cube.dispose();
  cube.dispose();
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(cache.size).toBe(0);
  expect(() => cube.renderFace(0, root, [])).toThrow(/unavailable/);
  renderer.dispose();
});
