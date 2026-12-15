import type {
  GpuBindGroup,
  GpuDevice,
  GpuRenderPassEncoder,
  GpuRenderPipeline,
} from "./webgpu-device.js";
import type { WgpuGeometryRecord } from "./wgpu-geometry.js";

interface Entry {
  readonly geometry: WgpuGeometryRecord;
  readonly count: number;
  readonly pipeline: GpuRenderPipeline;
  readonly binding: GpuBindGroup;
  readonly offset: number;
  readonly bundles: readonly object[];
}

/**
 * One static draw per bundle so view culling, sorting and layer filtering stay
 * in the normal view loop. The uniform upload still runs on every frame.
 * A pipeline fixes the target formats and vertex layout. A geometry record
 * owns fixed buffers, but its draw count can change after an in-place edit.
 */
export class StaticDrawBundles {
  readonly #groups = new WeakMap<object, WeakMap<object, Entry>>();
  execute(
    device: GpuDevice,
    pass: GpuRenderPassEncoder,
    key: object,
    pose: object,
    geometry: WgpuGeometryRecord,
    pipeline: GpuRenderPipeline,
    binding: GpuBindGroup,
    offset: number,
    colorFormat: string,
    depthFormat: string | null,
  ): boolean {
    if (!device.createRenderBundleEncoder || !pass.executeBundles) return false;
    let entries = this.#groups.get(key);
    if (!entries) this.#groups.set(key, (entries = new WeakMap()));
    let entry = entries.get(pose);
    if (
      !entry ||
      entry.geometry !== geometry ||
      entry.count !== geometry.count ||
      entry.pipeline !== pipeline ||
      entry.binding !== binding ||
      entry.offset !== offset
    ) {
      const encoder = device.createRenderBundleEncoder({
        colorFormats: [colorFormat],
        ...(depthFormat === null ? {} : { depthStencilFormat: depthFormat }),
      });
      encoder.setPipeline(pipeline);
      encoder.setBindGroup(0, binding, [offset]);
      encoder.setVertexBuffer(0, geometry.positionBuffer);
      if (geometry.indexBuffer && geometry.indexFormat) {
        encoder.setIndexBuffer(geometry.indexBuffer, geometry.indexFormat);
        encoder.drawIndexed(geometry.count);
      } else encoder.draw(geometry.count);
      entry = {
        geometry,
        pipeline,
        binding,
        offset,
        count: geometry.count,
        bundles: [encoder.finish()],
      };
      entries.set(pose, entry);
    }
    pass.executeBundles(entry.bundles);
    return true;
  }
}
