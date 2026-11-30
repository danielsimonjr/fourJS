import type { NodeMaterial } from "@fourjs/materials";
import type { Node } from "@fourjs/scene";
import type { Texture } from "./texture.js";
import { getEnvironmentLight } from "./environment-light.js";

/** Names in a surface graph that receives its render root's live reflection cube and orientation. */
export interface NodeEnvironmentBinding {
  readonly sampler: string;
  /** A vec2 containing the radiance multiplier and highest authored reflection mip. */
  readonly settings: string;
  /** A vec4 containing the inverse environment rotation quaternion. */
  readonly rotation: string;
  /** Borrowed cube sampled with zero intensity when the render root has no environment. */
  readonly fallback: Texture;
}
const bindings = new WeakMap<NodeMaterial, NodeEnvironmentBinding>();
/** Binds a node material's cube and uniforms to the environment of each render root that draws it. */
export function bindNodeEnvironment(
  material: NodeMaterial,
  binding: NodeEnvironmentBinding,
): void {
  if (binding.fallback.dimension !== "cube")
    throw new RangeError("A node environment fallback must be a cube.");
  bindings.set(material, binding);
}
/** Resolves registered environment inputs before a native node draw binds textures and uploads uniforms. */
export function resolveNodeEnvironment(
  material: NodeMaterial,
  root: Node,
): void {
  const binding = bindings.get(material);
  if (!binding) return;
  const light = getEnvironmentLight(root),
    texture = light?.texture ?? binding.fallback;
  material.setTexture(binding.sampler, texture);
  const intensity = light?.intensity ?? 0,
    lod = texture.radianceMips?.length ?? 0;
  const settings = material.getUniform(binding.settings);
  if (settings[0] !== Math.fround(intensity) || settings[1] !== lod)
    material.setUniform(binding.settings, [intensity, lod]);
  const q = light?.orientation,
    rotation = material.getUniform(binding.rotation);
  if (
    rotation[0] !== (q?.[0] ?? 0) ||
    rotation[1] !== (q?.[1] ?? 0) ||
    rotation[2] !== (q?.[2] ?? 0) ||
    rotation[3] !== (q?.[3] ?? 1)
  )
    material.setUniform(binding.rotation, q ? Array.from(q) : [0, 0, 0, 1]);
}
