import { expect, it, vi } from "vitest";
import { RenderTarget } from "@fourjs/render";
import { WebgpuRenderer } from "../src/webgpu-renderer.js";
import { createComputeBuffer } from "../src/wgpu-compute.js";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
it("copies top-first depth with padded rows and rejects invalid storage and attachments", async () => {
  const gpu = createRecordingGpu(),
    r = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => r.initialize({ canvas: gpu.canvas }));
  const depth = new RenderTarget({ width: 65, height: 3, depthTexture: true }),
    plain = new RenderTarget({ width: 65, height: 3 });
  const buffer = r.createComputeBuffer({ size: 512 * 3 });
  expect(r.copyDepthToComputeBuffer(depth, buffer)).toBe(128);
  expect(gpu.callsOf("encoder.copyTextureToBuffer").at(-1)?.args).toEqual([
    expect.objectContaining({ aspect: "depth-only" }),
    { buffer: buffer.buffer, bytesPerRow: 512 },
    [65, 3],
  ]);
  expect(() => r.copyDepthToComputeBuffer(plain, buffer)).toThrow();
  const small = r.createComputeBuffer({ size: 4 }),
    foreign = createComputeBuffer(createRecordingGpu().device!, {
      size: 512 * 3,
    });
  expect(() => r.copyDepthToComputeBuffer(depth, small)).toThrow();
  expect(() => r.copyDepthToComputeBuffer(depth, foreign)).toThrow();
  const d = gpu.device!,
    enc = d.createCommandEncoder();
  delete enc.copyTextureToBuffer;
  vi.spyOn(d, "createCommandEncoder").mockReturnValueOnce(enc);
  expect(() => r.copyDepthToComputeBuffer(depth, buffer)).toThrow(
    /cannot copy/,
  );
  buffer.dispose();
  expect(() => r.copyDepthToComputeBuffer(depth, buffer)).toThrow();
  depth.dispose();
  expect(() => r.copyDepthToComputeBuffer(depth, small)).toThrow();
  small.dispose();
  foreign.dispose();
  plain.dispose();
  r.dispose();
});
