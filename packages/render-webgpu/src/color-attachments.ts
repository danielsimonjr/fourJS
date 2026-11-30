import { targetColorAttachment } from "./wgpu-multisample.js";
import type { BufferGeometry } from "@fourjs/geometry";
import { submitMeshDraw } from "./wgpu-geometry.js";
import {
  validateColorAttachments,
  type RenderTarget,
  type AttachmentShader,
} from "@fourjs/render";
import type {
  GpuDevice,
  GpuBindGroup,
  GpuBindGroupLayout,
  GpuRenderPipeline,
} from "./webgpu-device.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";
import { webgpuTargetResources } from "./target-resources.js";
const vertex = `
struct VertexOutput {@builtin(position) position: vec4f, @location(0) uv: vec2f}
@vertex fn vs(@builtin(vertex_index) i:u32)-> VertexOutput {
  let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return VertexOutput(vec4f(uv*2.0-1.0,0.0,1.0),uv);
}`;
/** Draws one fragment per pixel to up to four independent native color attachments. */
export class WebgpuColorAttachmentPass {
  private device?: GpuDevice;
  private layout?: GpuBindGroupLayout;
  private readonly pipelines = new Map<string, GpuRenderPipeline>();
  constructor(private readonly shader: AttachmentShader) {}
  /** Writes each WGSL fragment output to the correspondingly numbered target in one render pass. */
  render(
    renderer: WebgpuRenderer,
    targets: readonly RenderTarget[],
    geometry?: BufferGeometry,
    bindings?: {
      layout: GpuBindGroupLayout;
      group: GpuBindGroup;
      depthEntryPoint?: string;
    },
  ): void {
    validateColorAttachments(targets);
    if (Boolean(geometry) !== Boolean(this.shader.meshVertex))
      throw new Error("Mesh vertex stages require geometry.");
    const [device, cache, , geometries] = renderer[webgpuTargetResources]();
    if (!device || !cache || renderer.deviceLost)
      throw new Error("A live renderer is required.");
    if (this.device !== device || this.layout !== bindings?.layout) {
      this.dispose();
      this.device = device;
      this.layout = bindings?.layout;
    }
    const records = targets.map((t) => {
      const r = cache.acquire(t);
      if (!r) throw new Error("Unable to allocate a color attachment.");
      return r;
    });
    const formats = records.map((r) => r.colorFormat);
    const mesh = geometry && geometries?.acquire(geometry, true);
    if (geometry && !mesh) return;
    const streams = mesh
      ? [mesh.positionBuffer, mesh.normalBuffer, mesh.uvBuffer]
      : [];
    const topology = mesh?.topology ?? "triangle-list";
    const samples = targets[0].samples;
    const depthFormat = bindings?.depthEntryPoint
      ? records[0].depthFormat
      : null;
    const compare = renderer.reversedDepthBuffer
      ? "greater-equal"
      : "less-equal";
    const key = [
      bindings?.depthEntryPoint,
      depthFormat,
      compare,
      samples,
      formats,
      topology,
      ...streams.map(Boolean),
    ].join(",");

    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      pipeline = device.createRenderPipeline({
        ...(samples > 1 && { multisample: { count: samples } }),
        layout: device.createPipelineLayout({
          bindGroupLayouts: bindings ? [bindings.layout] : [],
        }),
        vertex: {
          module: device.createShaderModule({
            code: this.shader.meshVertex?.wgsl ?? vertex,
          }),
          entryPoint: "vs",
          buffers: streams.flatMap((stream, location) =>
            stream
              ? [
                  {
                    arrayStride: location === 2 ? 8 : 12,
                    attributes: [
                      {
                        shaderLocation: location,
                        offset: 0,
                        format: location === 2 ? "float32x2" : "float32x3",
                      },
                    ],
                  },
                ]
              : [],
          ),
        },
        ...(depthFormat && {
          depthStencil: {
            format: depthFormat,
            depthWriteEnabled: true,
            depthCompare: compare,
          },
        }),
        fragment: {
          module: device.createShaderModule({ code: this.shader.wgsl }),
          entryPoint: bindings?.depthEntryPoint ?? "fs",
          targets: formats.map((format) => ({ format, writeMask: 15 })),
        },
        primitive: { topology },
      });
      this.pipelines.set(key, pipeline);
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      ...(depthFormat && {
        depthStencilAttachment: {
          view: records[0].depthView!,
          depthLoadOp: "load",
          depthStoreOp: "store",
          ...(depthFormat.includes("stencil") && {
            stencilLoadOp: "load",
            stencilStoreOp: "store",
          }),
        },
      }),
      colorAttachments: records.map((r) =>
        targetColorAttachment(r.colorView, r.multisampleView),
      ),
    });
    pass.setPipeline(pipeline);
    if (bindings) pass.setBindGroup(0, bindings.group);
    if (mesh) {
      let slot = 0;
      for (const buffer of streams)
        if (buffer) pass.setVertexBuffer(slot++, buffer);
      submitMeshDraw(pass, mesh);
    } else pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  /** Releases cached format-specific pipelines. */
  dispose(): void {
    this.pipelines.clear();
    this.device = undefined;
    this.layout = undefined;
  }
}
