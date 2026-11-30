import {
  validateColorAttachments,
  type RenderTarget,
  type AttachmentShader,
} from "@fourjs/render";
import type { GpuDevice, GpuRenderPipeline } from "./webgpu-device.js";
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
  private readonly pipelines = new Map<string, GpuRenderPipeline>();
  constructor(private readonly shader: AttachmentShader) {}
  /** Writes each WGSL fragment output to the correspondingly numbered target in one render pass. */
  render(renderer: WebgpuRenderer, targets: readonly RenderTarget[]): void {
    validateColorAttachments(targets);
    const { device, targets: cache } = renderer[webgpuTargetResources]();
    if (!device || !cache || renderer.deviceLost)
      throw new Error("A live renderer is required.");
    if (this.device !== device) {
      this.dispose();
      this.device = device;
    }
    const records = targets.map((t) => {
      const r = cache.acquire(t);
      if (!r) throw new Error("Unable to allocate a color attachment.");
      return r;
    });
    const formats = records.map((r) => r.colorFormat);
    const key = formats.join(",");
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      pipeline = device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [] }),
        vertex: {
          module: device.createShaderModule({ code: vertex }),
          entryPoint: "vs",
          buffers: [],
        },
        fragment: {
          module: device.createShaderModule({ code: this.shader.wgsl }),
          entryPoint: "fs",
          targets: formats.map((format) => ({ format, writeMask: 15 })),
        },
        primitive: { topology: "triangle-list" },
      });
      this.pipelines.set(key, pipeline);
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: records.map((r) => ({
        view: r.colorView,
        loadOp: "load",
        storeOp: "store",
      })),
    });
    pass.setPipeline(pipeline);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
  /** Releases cached format-specific pipelines. */
  dispose(): void {
    this.pipelines.clear();
    this.device = undefined;
  }
}
