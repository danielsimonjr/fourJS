import {
  forEachShaderNodeReference,
  isShaderIntegerType,
  SHADER_VALUE_COMPONENTS,
  NodeMaterialBuilder,
  type NodeMaterial,
  type ShaderExpression,
} from "@fourjs/materials";

/** Build a standalone preview of the selected material expression without changing its owner. */
export function createInspectorExpression(
  source: NodeMaterial,
  id: number,
  present?: (value: ShaderExpression) => ShaderExpression,
) {
  const { nodes, defines } = source.graph;
  if (
    source.disposed ||
    !Number.isSafeInteger(id) ||
    id < 0 ||
    id >= nodes.length
  )
    throw new RangeError("Select a node in a live source material.");
  // Copy only the expression’s dependencies, retaining their original topological order.
  const needed = new Set([id]);
  for (let i = id; i >= 0; i--) {
    if (needed.has(i))
      forEachShaderNodeReference(nodes[i], (child) => needed.add(child));
  }
  const b = new NodeMaterialBuilder();
  for (const [name, enabled] of Object.entries(defines ?? {}))
    b.define(name, enabled);
  const values: ShaderExpression[] = [];
  for (let i = 0; i <= id; i++) {
    if (needed.has(i)) values[i] = b.inlineFunctionNode(nodes[i], values);
  }
  let value = present ? present(values[id]) : values[id];
  let type = b.typeOf(value);
  if (isShaderIntegerType(type)) {
    const cast = type.startsWith("u") ? "uintToFloat" : "intToFloat";
    if (type === "int" || type === "uint") value = b.packed(cast, value);
    else {
      const channel = (component: string) =>
        b.packed(cast, value.swizzle(component));
      value = b.vec3(
        channel("x"),
        channel("y"),
        SHADER_VALUE_COMPONENTS[type] > 2 ? channel("z") : 0,
      );
    }
    type = b.typeOf(value);
  }
  switch (type) {
    case "float":
      b.output.color = b.vec4(value, value, value, 1);
      break;
    case "vec2":
      b.output.color = b.vec4(value, 0, 1);
      break;
    case "vec3":
      b.output.color = b.vec4(value, 1);
      break;
    case "vec4":
      b.output.color = b.vec4(value.swizzle("xyz"), 1);
      break;
    default:
      throw new RangeError(
        "Present a scalar or a vector to inspect this expression.",
      );
  }
  const material = b.build();
  function sync() {
    if (source.disposed) throw new Error("Inspected material is disposed.");
    for (const { name } of material.reflection.uniforms)
      material.setUniform(name, source.getUniform(name));
    for (const { name } of material.reflection.textures)
      material.setTexture(name, source.getTexture(name));
    for (const { name } of material.reflection.storage)
      material.setStorage(name, source.getStorage(name));
  }
  try {
    sync();
  } catch (error) {
    material.dispose();
    throw error;
  }
  return { material, sync };
}
