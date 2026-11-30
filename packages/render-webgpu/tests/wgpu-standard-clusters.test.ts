import { expect, it } from "vitest";
import { createSceneLights } from "@fourjs/render";
import {
  PerspectiveCamera,
  createFullscreenViewport,
  PointLight,
} from "@fourjs/scene";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { registerWebgpuStandardLightClusters } from "../src/wgpu-standard-clusters.js";
import { wgpuClusters } from "../src/wgpu-ies-registry.js";
import { standardShaderSource } from "../src/wgpu-standard.js";

it("rebinds resized storage, clears previously active grids and guards unshadowed overflow", () => {
  registerWebgpuStandardLightClusters({ columns: 1, rows: 1, slices: 1 });
  const gpu = createRecordingGpu(),
    device = gpu.device!,
    pipeline = wgpuClusters!,
    lights = createSceneLights(),
    views = [createFullscreenViewport(new PerspectiveCamera())];
  expect(pipeline.entries(device)[0].binding).toBe(7);
  expect(standardShaderSource(true, false, true)).toContain(
    "fn clusterShadow(",
  );
  expect(pipeline.update(device, lights, views)).toBe(false);
  lights.clustered = [new PointLight()];
  expect(pipeline.update(device, lights, views)).toBe(true);
  expect(pipeline.update(device, lights, views)).toBe(false);
  lights.clustered = [];
  expect(pipeline.update(device, lights, views)).toBe(false);
  expect(gpu.calls.filter((c) => c.name === "queue.writeBuffer")).toHaveLength(
    3,
  );
  pipeline.release(device);
  pipeline.release(device);
  expect(gpu.calls.filter((c) => c.name === "buffer.destroy")).toHaveLength(2);
  expect(() =>
    pipeline.entries({ ...device, limits: { maxBufferSize: 8 } }),
  ).toThrow("storage buffer");
});
