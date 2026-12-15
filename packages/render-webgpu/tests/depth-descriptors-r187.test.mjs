import { expect, it } from "vitest";
import * as T from "three";
import WebGPUTextureUtils, {
  getFormat,
} from "three/src/renderers/webgpu/utils/WebGPUTextureUtils.js";
import { RenderTarget } from "@fourjs/render";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import {
  createShadowSampler,
  createTextureBindGroupLayout,
  WgpuRenderTargetCache,
  GPU_TEXTURE_USAGE,
} from "../src/index.js";

it.each([
  ["ordinary", {}, T.DepthFormat, T.UnsignedIntType],
  ["sampled", { depthTexture: true }, T.DepthFormat, T.FloatType],
  ["stencil", { stencil: true }, T.DepthStencilFormat, T.UnsignedInt248Type],
])(
  "allocates a %s depth attachment matching the r187 WebGPU texture format",
  (_label, options, format, type) => {
    const gpu = createRecordingGpu();
    const targets = new WgpuRenderTargetCache(gpu.device, () =>
      createTextureBindGroupLayout(gpu.device),
    );
    const target = new RenderTarget({ width: 16, height: 8, ...options });
    const reference = new T.DepthTexture(16, 8, type);
    reference.format = format;
    try {
      const record = targets.acquire(target);
      const depth = gpu.callsOf("device.createTexture")[1].args[0];
      expect(depth.format).toBe(getFormat(reference));
      expect(record.depthFormat).toBe(depth.format);
      expect(depth.size).toEqual([
        reference.image.width,
        reference.image.height,
      ]);
      expect(record.stencil).toBe(reference.format === T.DepthStencilFormat);
      expect(Boolean(depth.usage & GPU_TEXTURE_USAGE.TEXTURE_BINDING)).toBe(
        !!options.depthTexture,
      );
    } finally {
      target.dispose();
      reference.dispose();
    }
  },
);

it("creates the nearest clamped r187 LessEqualCompare shadow sampler", () => {
  const gpu = createRecordingGpu();
  createShadowSampler(gpu.device);
  const { label, ...descriptor } = gpu.callsOf("device.createSampler")[0]
    .args[0];
  expect(label).toBeTruthy();
  const texture = new T.DepthTexture(8, 8);
  texture.compareFunction = T.LessEqualCompare;
  const data = {};
  const utils = new WebGPUTextureUtils({
    device: { createSampler: (descriptor) => ({ ...descriptor }) },
    get: () => data,
    hasCompatibility: () => true,
  });
  utils.updateSampler({
    texture,
    textureNode: { isSampleCompare: () => true },
  });
  texture.dispose();
  expect(data.sampler).toMatchObject(descriptor);
});
