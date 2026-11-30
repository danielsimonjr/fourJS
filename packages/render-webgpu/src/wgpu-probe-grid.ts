import { packLightProbeGrids, type SceneLights } from "@fourjs/render";
import {
  GPU_BUFFER_USAGE,
  GPU_SHADER_STAGE,
  type GpuBuffer,
  type GpuDevice,
} from "./webgpu-device.js";
import { setWgpuProbeGrid } from "./wgpu-ies-registry.js";
import { sampling } from "./wgpu-probe-grid-shader.js";
const records = new WeakMap<
  GpuDevice,
  { buffer: GpuBuffer; size: number; previous: Float32Array }
>();
function probeBuffer(device: GpuDevice, size: number): GpuBuffer {
  return device.createBuffer({
    label: "fourJS:light probe grids",
    size,
    usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
  });
}
function record(device: GpuDevice) {
  let entry = records.get(device);
  if (!entry) {
    entry = {
      buffer: probeBuffer(device, 16),
      size: 16,
      previous: new Float32Array(4),
    };
    records.set(device, entry);
  }
  return entry;
}
function update(device: GpuDevice, lights: SceneLights): boolean {
  const state = record(device);
  if (!lights.probeGrids.length && state.previous[0] === 0) return false;
  const data = packLightProbeGrids(lights.probeGrids);
  if (
    data.length === state.previous.length &&
    data.every((v, i) => v === state.previous[i])
  )
    return false;
  const grew = data.byteLength > state.size;
  if (grew) {
    const limit = Math.min(
      device.limits?.maxStorageBufferBindingSize ?? Infinity,
      device.limits?.maxBufferSize ?? Infinity,
    );
    if (data.byteLength > limit)
      throw new RangeError(
        "Light probe grids exceed the WebGPU storage buffer limit.",
      );
    const next = probeBuffer(device, data.byteLength);
    state.buffer.destroy();
    state.buffer = next;
    state.size = data.byteLength;
  }
  device.queue.writeBuffer(state.buffer, 0, data);
  state.previous = data;
  return grew;
}
/** Enables spatial irradiance probe volumes before WebGPU renderer initialization. */
export function registerWebgpuLightProbeGrids(): void {
  setWgpuProbeGrid({
    layout: [
      {
        binding: 6,
        visibility: GPU_SHADER_STAGE.FRAGMENT,
        buffer: { type: "read-only-storage" },
      },
    ],
    entries: (device) => [
      { binding: 6, resource: { buffer: record(device).buffer } },
    ],
    update,
    release: (device) => {
      records.get(device)?.buffer.destroy();
      records.delete(device);
    },
    shader: (source) =>
      sampling +
      "\n" +
      source.replace(
        "if (lights.counts.z == 0.0)",
        "indirect += gridIrradiance(worldPosition,n); if (lights.counts.z == 0.0)",
      ),
  });
}
