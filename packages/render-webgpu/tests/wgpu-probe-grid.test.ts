import { createSceneLights } from "@fourjs/render";
import { LightProbeGrid } from "@fourjs/scene";
import { expect, it } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { registerWebgpuLightProbeGrids } from "../src/wgpu-probe-grid.js";
import { wgpuProbeGrid } from "../src/wgpu-ies-registry.js";
import { HEMISPHERE_IRRADIANCE_WGSL } from "../src/wgpu-lights.js";

it("updates storage on direct coefficient changes and frees replaced grid buffers", () => {
  registerWebgpuLightProbeGrids();
  const gpu = createRecordingGpu(),
    device = gpu.device!,
    lights = createSceneLights();
  const pipeline = wgpuProbeGrid!;
  expect(pipeline.shader(HEMISPHERE_IRRADIANCE_WGSL)).toContain(
    "gridIrradiance(worldPosition,n)",
  );
  expect(pipeline.entries(device)[0].binding).toBe(6);
  expect(pipeline.update(device, lights)).toBe(false);
  const grid = new LightProbeGrid();
  lights.probeGrids.push(grid);
  expect(pipeline.update(device, lights)).toBe(true);
  expect(pipeline.update(device, lights)).toBe(false);
  grid.coefficients[0] = 1;
  expect(pipeline.update(device, lights)).toBe(false);
  lights.probeGrids.length = 0;
  expect(pipeline.update(device, lights)).toBe(false);
  expect(gpu.calls.filter((c) => c.name === "queue.writeBuffer")).toHaveLength(
    3,
  );
  pipeline.release(device);
  expect(gpu.calls.filter((c) => c.name === "buffer.destroy")).toHaveLength(2);
});
