import { expect, it } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { WgpuCubeBackground } from "../src/wgpu-cube-background.js";
import { WgpuTextureCache } from "../src/wgpu-texture.js";

it("reuses a cube pipeline per device attachment combination without writing depth", () => {
  const gpu = createRecordingGpu(),
    device = gpu.device!;
  const textures = new WgpuTextureCache(device);
  const draw = device.createBindGroupLayout({ entries: [] });
  const pass = new WgpuCubeBackground(
    device,
    draw,
    textures.cubeBindGroupLayout,
  );
  expect(pass.pipeline("rgba8unorm", "depth24plus")).toBe(
    pass.pipeline("rgba8unorm", "depth24plus"),
  );
  pass.pipeline("rgba8unorm", null);
  const descriptors = gpu
    .callsOf("device.createRenderPipeline")
    .map((call) => call.args[0]);
  expect(descriptors).toHaveLength(2);
  expect(descriptors[0]).toMatchObject({
    depthStencil: {
      depthWriteEnabled: false,
      depthCompare: "always",
      format: "depth24plus",
    },
  });
  expect(descriptors[1]).not.toHaveProperty("depthStencil");
  textures.dispose();
});
