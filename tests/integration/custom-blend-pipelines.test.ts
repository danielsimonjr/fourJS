import { customBlending } from "@fourjs/materials";
import {
  WgpuPipelineCache,
  createDrawBindGroupLayout,
  type GpuDevice,
  type WgpuPipelineDescriptor,
} from "@fourjs/render-webgpu";
import { expect, it } from "vitest";
import { createRecordingGpu } from "./helpers/recording-gpu.js";

it("reuses compiled WebGPU blend pipelines across dynamic constant changes", () => {
  const device = createRecordingGpu().device as GpuDevice;
  const cache = new WgpuPipelineCache(
    device,
    createDrawBindGroupLayout(device),
  );
  const descriptor: WgpuPipelineDescriptor = {
    kind: "unlit",
    vertexColors: false,
    map: false,
    blend: customBlending({ src: "constant-color" }),
    depthTest: true,
    depthWrite: true,
    colorWrite: true,
    topology: "triangle-list",
    colorFormat: "rgba8unorm",
    depthFormat: "depth24plus",
    stencil: null,
    batch: null,
  };
  const pipeline = cache.acquire(descriptor);
  expect(pipeline).not.toBeNull();
  expect(
    cache.acquire({
      ...descriptor,
      blend: customBlending({
        src: "constant-alpha",
        constant: [0.2, 0.4, 0.6, 0.8],
      }),
    }),
  ).toBe(pipeline);
  expect(
    cache.acquire({
      ...descriptor,
      blend: customBlending({ equationAlpha: "subtract" }),
    }),
  ).not.toBe(pipeline);
  expect(cache.size).toBe(2);
});
