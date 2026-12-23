import { expect, it } from "vitest";
import { RenderTarget } from "@fourjs/render";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import {
  createShadowSampler,
  createTextureBindGroupLayout,
  WgpuRenderTargetCache,
  GPU_TEXTURE_USAGE,
} from "../src/index.js";

it.each([
  // WebGPUTextureUtils getFormat in r187 for a DepthTexture with unsigned int,
  // float and unsigned int 24/8 data
  ["ordinary", {}, "depth24plus"],
  ["sampled", { depthTexture: true }, "depth32float"],
  ["stencil", { stencil: true }, "depth24plus-stencil8"],
])(
  "allocates a %s depth attachment matching the r187 WebGPU texture format",
  (_label, options, format) => {
    const gpu = createRecordingGpu();
    const targets = new WgpuRenderTargetCache(gpu.device, () =>
      createTextureBindGroupLayout(gpu.device),
    );
    const target = new RenderTarget({ width: 16, height: 8, ...options });
    try {
      const record = targets.acquire(target);
      const depth = gpu.callsOf("device.createTexture")[1].args[0];
      expect(depth.format).toBe(format);
      expect(record.depthFormat).toBe(depth.format);
      expect(depth.size).toEqual([16, 8]);
      expect(record.stencil).toBe(!!options.stencil);
      expect(Boolean(depth.usage & GPU_TEXTURE_USAGE.TEXTURE_BINDING)).toBe(
        !!options.depthTexture,
      );
    } finally {
      target.dispose();
    }
  },
);

it("creates the nearest clamped r187 LessEqualCompare shadow sampler", () => {
  const gpu = createRecordingGpu();
  createShadowSampler(gpu.device);
  const { label, ...descriptor } = gpu.callsOf("device.createSampler")[0]
    .args[0];
  expect(label).toBeTruthy();
  // WebGPUTextureUtils.updateSampler in r187 for a comparison DepthTexture
  expect({
    label: "",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
    addressModeW: "clamp-to-edge",
    magFilter: "nearest",
    minFilter: "nearest",
    mipmapFilter: "nearest",
    lodMinClamp: 0,
    lodMaxClamp: 32,
    compare: "less-equal",
    maxAnisotropy: 1,
  }).toMatchObject(descriptor);
});
