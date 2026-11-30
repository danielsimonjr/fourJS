import type { NodeMaterial } from "@fourjs/materials";
import type { GpuDevice, GpuBuffer } from "./webgpu-device.js";

interface Binding {
  readonly buffer: GpuBuffer;
  readonly disposed: boolean;
}
const devices = new WeakMap<
  GpuDevice,
  WeakMap<NodeMaterial, Map<string, { owner: Binding }>>
>();

/** An attached buffer overrides the native CPU binding on this device only. */
export function bindNodeStorage(
  device: GpuDevice,
  material: NodeMaterial,
  name: string,
  buffer: Binding,
): () => void {
  let materials = devices.get(device);
  if (!materials) devices.set(device, (materials = new WeakMap()));
  let bindings = materials.get(material);
  if (!bindings)
    materials.set(material, (bindings = new Map<string, { owner: Binding }>()));
  // Distinct retentions keep stale cleanup callbacks from removing a newer binding of the same allocation.
  const attachment = { owner: buffer };
  bindings.set(name, attachment);
  return () => {
    if (bindings.get(name) === attachment) bindings.delete(name);
  };
}

/** Undefined falls back to CPU storage; a disposed, still-bound GPU allocation skips the draw. */
export function nodeStorage(
  device: GpuDevice,
  material: NodeMaterial,
  name: string,
): Binding | undefined {
  return devices.get(device)?.get(material)?.get(name)?.owner;
}
