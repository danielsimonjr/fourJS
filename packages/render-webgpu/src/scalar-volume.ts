import {
  scalarVolumeParameters,
  type ScalarVolume,
  type RenderTarget,
} from "@fourjs/render";
import type { Camera } from "@fourjs/scene";
import { WebgpuColorAttachmentPass } from "./color-attachments.js";
import { scalarVolumeWgsl } from "./scalar-volume-shader.js";
import {
  GPU_BUFFER_USAGE,
  GPU_SHADER_STAGE,
  type GpuDevice,
  type GpuBuffer,
  type GpuBindGroupLayout,
} from "./webgpu-device.js";
import { webgpuTargetResources } from "./target-resources.js";
import type { WebgpuRenderer } from "./webgpu-renderer.js";

/** Projects a borrowed native scalar 3D texture into a color target on WebGPU. */
export class WebgpuScalarVolumePass {
  readonly #pass = new WebgpuColorAttachmentPass({
    glsl: "",
    wgsl: scalarVolumeWgsl,
  });
  #device?: GpuDevice;
  #layout?: GpuBindGroupLayout;
  #params?: GpuBuffer;
  /** Projects into the target, optionally preserving scene color and testing the volume exit against target depth. */
  render(
    renderer: WebgpuRenderer,
    target: RenderTarget,
    volume: ScalarVolume,
    camera: Camera,
  ): void {
    const values = scalarVolumeParameters(
      volume,
      camera,
      renderer.reversedDepthBuffer,
    );
    if (volume.depthComposite && !target.depth)
      throw new RangeError("Volume depth compositing requires target depth.");
    const [device, , textures] = renderer[webgpuTargetResources]();
    if (!device || !textures || renderer.deviceLost)
      throw new Error("A live WebGPU device is required.");
    if (device !== this.#device) {
      this.dispose();
      const visibility = GPU_SHADER_STAGE.FRAGMENT;
      this.#layout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility, buffer: { type: "uniform" } },
          {
            binding: 1,
            visibility,
            texture: { viewDimension: "3d", sampleType: "float" },
          },
          { binding: 2, visibility, sampler: { type: "filtering" } },
          {
            binding: 3,
            visibility,
            texture: { viewDimension: "2d", sampleType: "float" },
          },
          { binding: 4, visibility, sampler: { type: "filtering" } },
        ],
      });
      this.#params = device.createBuffer({
        size: values.byteLength,
        usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
      });
      this.#device = device;
    }
    const data = textures.acquireResource(volume.data),
      color = textures.acquireResource(volume.colorMap);
    if (!data || !color)
      throw new Error("Scalar texture or colormap unavailable.");
    device.queue.writeBuffer(this.#params!, 0, values);
    const layout = this.#layout!;
    const group = device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: this.#params! } },
        { binding: 1, resource: data.view },
        { binding: 2, resource: data.sampler },
        { binding: 3, resource: color.view },
        { binding: 4, resource: color.sampler },
      ],
    });
    this.#pass.render(renderer, [target], undefined, {
      layout,
      group,
      depthEntryPoint: volume.depthComposite ? "compositeFs" : undefined,
    });
  }
  /** Releases the uniform buffer and pipeline cache; textures and target stay caller-owned. */
  dispose(): void {
    this.#pass.dispose();
    this.#params?.destroy();
    this.#params = undefined;
    this.#layout = undefined;
    this.#device = undefined;
  }
}
