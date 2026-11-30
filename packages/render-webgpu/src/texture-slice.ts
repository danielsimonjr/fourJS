import type { Rectangle2 } from "@fourjs/math";
import {
  textureSliceSize,
  validateReadbackRegion,
  validateTextureSliceCopy,
  type Renderer,
  type RenderTarget,
  type TextureSlice,
  type TextureSliceTarget,
} from "@fourjs/render";
import {
  GPU_SHADER_STAGE,
  type GpuBindGroupLayout,
  type GpuDevice,
  type GpuRenderPipeline,
  type GpuTexture,
  type GpuTextureView,
} from "./webgpu-device.js";
import { webgpuTargetResources } from "./target-resources.js";
import { readTexturePixels } from "./wgpu-readback.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";

const pipelines = new WeakMap<
  GpuDevice,
  Map<string, { layout: GpuBindGroupLayout; pipeline: GpuRenderPipeline }>
>();
const blitShader = `
@group(0) @binding(0) var source:texture_2d<f32>;
@vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
 return vec4f(f32((i<<1u)&2u)*2.0-1.0,f32(i&2u)*2.0-1.0,0.0,1.0);
}
@fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f {
 let xy=vec2i(p.xy);
 return textureLoad(source,vec2i(xy.x,i32(textureDimensions(source).y)-1-xy.y),0);
}`;

/** Copies a linear image in a single GPU draw into a specific native attachment view. */
function writeLinearSlice(
  device: GpuDevice,
  source: GpuTextureView,
  texture: GpuTexture,
  slice: TextureSlice,
): void {
  const format = slice.texture.format;
  let byFormat = pipelines.get(device);
  if (!byFormat) {
    byFormat = new Map();
    pipelines.set(device, byFormat);
  }
  let program = byFormat.get(format);
  if (!program) {
    const layout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPU_SHADER_STAGE.FRAGMENT,
          texture: { sampleType: "unfilterable-float", viewDimension: "2d" },
        },
      ],
    });
    const shader = device.createShaderModule({ code: blitShader });
    const pipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module: shader, entryPoint: "vs", buffers: [] },
      fragment: {
        module: shader,
        entryPoint: "fs",
        targets: [{ format, writeMask: 15 }],
      },
      primitive: { topology: "triangle-list" },
    });
    program = { layout, pipeline };
    byFormat.set(format, program);
  }
  const volume = slice.texture.dimension === "3d";
  const view = texture.createView({
    baseMipLevel: slice.mipLevel ?? 0,
    mipLevelCount: 1,
    ...(volume
      ? { dimension: "3d" }
      : { dimension: "2d", baseArrayLayer: slice.layer, arrayLayerCount: 1 }),
  });
  const group = device.createBindGroup({
    layout: program.layout,
    entries: [{ binding: 0, resource: source }],
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view,
        loadOp: "load",
        storeOp: "store",
        ...(volume ? { depthSlice: slice.layer } : {}),
      },
    ],
  });
  pass.setPipeline(program.pipeline);
  pass.setBindGroup(0, group);
  pass.draw(3);
  pass.end();
  device.queue.submit([encoder.finish()]);
}

/** Copies a rendered frame into a native array or volume subresource, preserving the engine's bottom-row-first sampled texture convention. */
export function copyWebgpuTextureSlice(
  renderer: WebgpuRenderer,
  source: RenderTarget,
  slice: TextureSlice,
): void {
  validateTextureSliceCopy(source, slice);
  const [device, targets, textures] = renderer[webgpuTargetResources]();
  if (!device || !targets || !textures || renderer.deviceLost)
    throw new Error("A live WebGPU texture copy device is required.");
  const src = targets.acquire(source),
    dst = textures.acquireResource(slice.texture);
  if (!src || !dst)
    throw new Error("Unable to acquire texture slice resources.");
  if (slice.texture.colorSpace === "linear") {
    writeLinearSlice(device, src.colorView, dst.texture, slice);
    return;
  }
  const encoder = device.createCommandEncoder();
  if (!encoder.copyTextureToTexture)
    throw new Error("WebGPU texture copies are unavailable.");
  // Framebuffers store their physical top row first. Authored array and volume
  // textures store v=0 first. Copies retain binary16 and encoded sRGB bits.
  for (let y = 0; y < source.height; y++)
    encoder.copyTextureToTexture(
      { texture: src.colorTexture, origin: [0, source.height - 1 - y, 0] },
      {
        texture: dst.texture,
        mipLevel: slice.mipLevel ?? 0,
        origin: [0, y, slice.layer],
      },
      [source.width, 1, 1],
    );
  device.queue.submit([encoder.finish()]);
}

/** Renders a normal scene and commits it to the selected array layer or volume slice. */
export function renderWebgpuTextureSlice(
  renderer: WebgpuRenderer,
  root: Parameters<Renderer["render"]>[0],
  views: Parameters<Renderer["render"]>[1],
  target: TextureSliceTarget,
  interpolation?: Parameters<Renderer["render"]>[2],
): void {
  if (target.renderScene(renderer, root, views, interpolation))
    copyWebgpuTextureSlice(renderer, target.surface, target.slice);
}

/** Reads one texture subresource as native bottom-row-first RGBA bytes or floating-point values. */
export async function readWebgpuTextureSlice(
  renderer: WebgpuRenderer,
  slice: TextureSlice,
  region?: Rectangle2,
): Promise<ArrayBuffer> {
  const { width, height } = textureSliceSize(slice),
    [device, , textures] = renderer[webgpuTargetResources]();
  if (!device || !textures || renderer.deviceLost)
    throw new Error("A live WebGPU texture readback device is required.");
  if (region) validateReadbackRegion(region, width, height);
  const record = textures.acquireResource(slice.texture);
  if (!record) throw new Error("Unable to acquire slice texture.");
  const pixels = await readTexturePixels(
    device,
    record.texture,
    width,
    height,
    region,
    slice.texture.format === "rgba16float",
    {
      layer: slice.layer,
      mipLevel: slice.mipLevel ?? 0,
      format: slice.texture.format,
    },
  );
  if (!pixels) throw new Error("WebGPU texture readback is unavailable.");
  return pixels;
}
