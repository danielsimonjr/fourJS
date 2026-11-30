import { createTargetPipeline, targetPipeline } from "./wgpu-multisample.js";
import { FourError } from "@fourjs/core";
import type { Box3, Matrix4 } from "@fourjs/math";
import { projectVisibilityBounds, type RenderTarget } from "@fourjs/render";
import {
  GPU_BUFFER_USAGE,
  GPU_MAP_MODE,
  type GpuDevice,
  type GpuRenderPipeline,
} from "./webgpu-device.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";
import { webgpuVisibilityTarget } from "./visibility-target.js";

const pipelines = new WeakMap<GpuDevice, Map<string, GpuRenderPipeline>>();
function visibilityPipeline(
  device: GpuDevice,
  format: string,
  reversed: boolean,
): GpuRenderPipeline {
  let formats = pipelines.get(device);
  if (!formats) {
    formats = new Map();
    pipelines.set(device, formats);
  }
  const key = format + String(reversed);
  let pipeline = formats.get(key);
  if (!pipeline) {
    const module = device.createShaderModule({
      code: `
      @vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
        return vec4f(f32((i << 1u) & 2u)*2.0-1.0, f32(i & 2u)*2.0-1.0, 0.5, 1.0);
      }
      @fragment fn fs() {}`,
    });
    pipeline = createTargetPipeline(device, {
      layout: device.createPipelineLayout({ bindGroupLayouts: [] }),
      vertex: { module, entryPoint: "vs", buffers: [] },
      fragment: { module, entryPoint: "fs", targets: [] },
      primitive: { topology: "triangle-list" },
      depthStencil: {
        format,
        depthWriteEnabled: false,
        depthCompare: reversed ? "greater-equal" : "less-equal",
      },
    });
    formats.set(key, pipeline);
  }
  return pipeline;
}

/** Tests world bounds against a rendered full-viewport target without modifying its contents.
 * Supply the camera's projection × view matrix as used for that frame. Results preserve input order.
 * True means some part of the projected bounds may be visible, including near-plane crossings.
 */
export async function queryWebgpuBoundsVisibility(
  renderer: WebgpuRenderer,
  target: RenderTarget,
  viewProjection: Matrix4,
  boxes: readonly Box3[],
): Promise<boolean[]> {
  const { device, depthView, depthFormat, samples } =
    renderer[webgpuVisibilityTarget](target);
  const regions = boxes.map((box) =>
    projectVisibilityBounds(box, viewProjection, target.width, target.height),
  );
  const output = regions.map((region) => region === true);
  const tests = regions.flatMap((region, index) =>
    typeof region === "boolean" ? [] : [{ region, index }],
  );
  if (!tests.length) return output;
  const pipeline = visibilityPipeline(
    device,
    depthFormat,
    renderer.reversedDepthBuffer,
  );
  // WebGPU limits each query set to 4096 entries.
  // Submit every batch before yielding so all queries see the same target frame.
  const batches = Array.from(
    { length: Math.ceil(tests.length / 4096) },
    (_, i) => tests.slice(i * 4096, (i + 1) * 4096),
  );
  await Promise.all(
    batches.map(async (batch) => {
      const size = batch.length * 8;
      const queries = device.createQuerySet?.({
        type: "occlusion",
        count: batch.length,
      });
      if (!queries)
        throw new FourError(
          "UNSUPPORTED_GPU_FEATURE",
          "WebGPU occlusion queries unavailable.",
        );
      const resolve = device.createBuffer({
        size,
        usage: GPU_BUFFER_USAGE.QUERY_RESOLVE | GPU_BUFFER_USAGE.COPY_SRC,
      });
      const read = device.createBuffer({
        size,
        usage: GPU_BUFFER_USAGE.MAP_READ | GPU_BUFFER_USAGE.COPY_DST,
      });
      try {
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: {
            view: depthView,
            depthLoadOp: "load",
            depthStoreOp: "store",
            ...(depthFormat.includes("stencil")
              ? ({ stencilLoadOp: "load", stencilStoreOp: "store" } as const)
              : {}),
          },
          occlusionQuerySet: queries,
        });
        if (
          !pass.beginOcclusionQuery ||
          !pass.endOcclusionQuery ||
          !encoder.resolveQuerySet ||
          !encoder.copyBufferToBuffer ||
          !read.mapAsync ||
          !read.getMappedRange
        )
          throw new FourError(
            "UNSUPPORTED_GPU_FEATURE",
            "WebGPU query readback unavailable.",
          );
        pass.setPipeline(targetPipeline(device, pipeline, samples));
        for (let i = 0; i < batch.length; i++) {
          const { region } = batch[i];
          pass.setViewport(
            region.x,
            target.height - region.y - region.height,
            region.width,
            region.height,
            renderer.reversedDepthBuffer ? 1 - region.depth : region.depth,
            renderer.reversedDepthBuffer ? 1 - region.depth : region.depth,
          );
          pass.beginOcclusionQuery(i);
          pass.draw(3, 1, 0, 0);
          pass.endOcclusionQuery();
        }
        pass.end();
        encoder.resolveQuerySet(queries, 0, batch.length, resolve, 0);
        encoder.copyBufferToBuffer(resolve, 0, read, 0, size);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPU_MAP_MODE.READ);
        const values = new BigUint64Array(read.getMappedRange());
        batch.forEach(({ index }, i) => {
          output[index] = values[i] !== 0n;
        });
        read.unmap?.();
      } finally {
        queries.destroy();
        resolve.destroy();
        read.destroy();
      }
    }),
  );
  return output;
}
