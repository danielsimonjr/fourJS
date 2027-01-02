import type {
  NodeMaterial,
  ShaderGraphBuilder,
  ShaderStorageBuffer,
} from "@fourjs/materials";
import type { BufferAttribute } from "./attributes.js";

/** Tracked binding pairing a compat BufferAttribute with a native ShaderStorageBuffer. */
export interface TslStorageBinding {
  readonly attribute: BufferAttribute;
  readonly buffer: ShaderStorageBuffer;
  version: number;
}

const builderStorages = /* @__PURE__ */ new WeakMap<
  ShaderGraphBuilder,
  Map<string, TslStorageBinding>
>();

const materialStorages = /* @__PURE__ */ new WeakMap<
  NodeMaterial,
  readonly { readonly name: string; readonly binding: TslStorageBinding }[]
>();

/** Copy CPU attribute elements into the native ShaderStorageBuffer when the attribute version advances. */
export function syncStorageBinding(binding: TslStorageBinding): void {
  if (binding.version === binding.attribute.version) return;
  const src = binding.attribute.array;
  const dst = binding.buffer.data;
  const len = Math.min(src.length, dst.length);
  for (let i = 0; i < len; i++) dst[i] = src[i];
  binding.version = binding.attribute.version;
  binding.buffer.markUpdated();
}

/** Register a storage binding on `builder` and return its deterministic shader slot name. */
export function registerTslStorage(
  builder: ShaderGraphBuilder,
  binding: TslStorageBinding,
): string {
  let table = builderStorages.get(builder);
  if (!table)
    builderStorages.set(
      builder,
      (table = new Map<string, TslStorageBinding>()),
    );
  for (const [existingName, existing] of table) {
    if (existing.buffer === binding.buffer) return existingName;
  }
  const name = "fourStorage" + table.size;
  table.set(name, binding);
  return name;
}

/** Attach all storage buffers referenced by `builder` to the compiled native `NodeMaterial`. */
export function bindTslStorage(
  builder: ShaderGraphBuilder,
  material: NodeMaterial,
): void {
  const table = builderStorages.get(builder);
  if (!table || table.size === 0) return;
  const reflected = new Set(material.reflection.storage.map((s) => s.name));
  const active: {
    readonly name: string;
    readonly binding: TslStorageBinding;
  }[] = [];
  for (const [name, binding] of table) {
    if (!reflected.has(name)) continue;
    syncStorageBinding(binding);
    material.setStorage(name, binding.buffer);
    active.push({ name, binding });
  }
  if (active.length > 0) materialStorages.set(material, active);
}

/** Refresh any storage buffers whose CPU BufferAttribute version changed since the last draw. */
export function syncTslStorage(material: NodeMaterial): void {
  const active = materialStorages.get(material);
  if (!active) return;
  for (const { binding } of active) syncStorageBinding(binding);
}
