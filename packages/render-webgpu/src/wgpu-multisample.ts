import type {
  GpuDevice,
  GpuRenderPipeline,
  GpuRenderPipelineDescriptor,
  GpuRenderPassEncoder,
  GpuTextureView,
} from "./webgpu-device.js";

const descriptors = new WeakMap<
  GpuRenderPipeline,
  GpuRenderPipelineDescriptor
>();
const fourSamplePipelines = new WeakMap<GpuRenderPipeline, GpuRenderPipeline>();

const alphaPipelines = new WeakMap<GpuRenderPipeline, GpuRenderPipeline>();

/** Creates a scene or postprocessing pipeline and retains its descriptor for lazily compiled multisample variants. */
export function createTargetPipeline(
  device: GpuDevice,
  descriptor: GpuRenderPipelineDescriptor,
): GpuRenderPipeline {
  const pipeline = device.createRenderPipeline(descriptor);
  descriptors.set(pipeline, descriptor);
  return pipeline;
}

/** Returns a matching native pipeline for the attachment's sample count. */
export function targetPipeline(
  device: GpuDevice,
  pipeline: GpuRenderPipeline,
  samples: number,
  alphaToCoverage = false,
): GpuRenderPipeline {
  if (samples === 1) return pipeline;
  const variants = alphaToCoverage ? alphaPipelines : fourSamplePipelines;
  let variant = variants.get(pipeline);
  if (!variant) {
    const descriptor = descriptors.get(pipeline);
    if (!descriptor)
      throw new Error("Missing multisample pipeline descriptor.");
    variant = device.createRenderPipeline({
      ...descriptor,
      multisample: {
        count: samples,
        ...(alphaToCoverage && { alphaToCoverageEnabled: true }),
      },
    });
    variants.set(pipeline, variant);
  }
  return variant;
}

/** Uses the persistent multisample color attachment and resolves its contents at the end of the pass. */
export function targetColorAttachment(
  resolved: GpuTextureView,
  samples?: GpuTextureView,
) {
  return {
    view: samples ?? resolved,
    ...(samples && { resolveTarget: resolved }),
    loadOp: "load" as const,
    storeOp: "store" as const,
  };
}

/** Adapts scene pipeline bindings to a multisample pass, including registered optional material pipelines. */
export function multisampleScenePass(
  device: GpuDevice,
  pass: GpuRenderPassEncoder,
  alphaToCoverage: () => boolean,
): GpuRenderPassEncoder {
  return {
    setPipeline: (pipeline) =>
      pass.setPipeline(targetPipeline(device, pipeline, 4, alphaToCoverage())),
    setBlendConstant: pass.setBlendConstant?.bind(pass),
    setBindGroup: pass.setBindGroup.bind(pass),
    setIndexBuffer: pass.setIndexBuffer.bind(pass),
    setVertexBuffer: pass.setVertexBuffer.bind(pass),
    setViewport: pass.setViewport.bind(pass),
    setScissorRect: pass.setScissorRect.bind(pass),
    setStencilReference: pass.setStencilReference.bind(pass),
    draw: pass.draw.bind(pass),
    drawIndexed: pass.drawIndexed.bind(pass),
    drawIndirect: pass.drawIndirect.bind(pass),
    drawIndexedIndirect: pass.drawIndexedIndirect.bind(pass),
    end: pass.end.bind(pass),
  };
}
