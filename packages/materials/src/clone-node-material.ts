import { NodeMaterial } from "./node-material.js";
import { StencilState } from "./stencil-state.js";

/**
 * Creates a base node material sharing the immutable graph, textures and
 * storage buffers. Uniforms and stencil state are snapshots of their current
 * values. External draw hooks and live uniform bindings stay on the original.
 */
export function cloneNodeMaterial(source: NodeMaterial): NodeMaterial {
  if (source.disposed)
    throw new Error("Cannot clone a disposed node material.");
  const result = new NodeMaterial(source.graph, source);
  try {
    if (source.stencil) result.stencil = new StencilState(source.stencil);
    for (const { name } of source.reflection.uniforms)
      result.setUniform(name, source.getUniform(name));
    for (const { name } of source.reflection.textures)
      result.setTexture(name, source.getTexture(name));
    for (const { name } of source.reflection.storage)
      result.setStorage(name, source.getStorage(name));
    return result;
  } catch (error) {
    result.dispose();
    throw error;
  }
}
