import { ShaderFunction, ShaderGraphBuilder } from "@fourjs/materials";

export function signatureColor(b) {
  const declaration = new ShaderGraphBuilder();
  const point = declaration.uniform("point", "vec2");
  const gain = declaration.uniform("gain", "float");
  const product = point.swizzle("x").multiply(gain);
  declaration.output.color = declaration.vec4(product, product, product, 1);
  const shade = new ShaderFunction({
    name: "applyGain",
    parameters: ["gain", "point"],
    graph: declaration.graph(),
    result: product.nodeId,
  });
  const x = b.uv().swizzle("x");
  const vertex = b.interpolate(x.subtract(0.25).abs());
  const bindings = {
    point: b.vec2(vertex, x),
    gain: b.uniform("cutoff", "float"),
  };
  const args = shade.inputs.map(({ name }) => bindings[name]);
  const local = b.variable(shade.call(b, ...args));
  const before = local.value;
  local.assign(before.add(x.multiply(0.25)));
  return b.vec4(before, local.value, vertex, 1);
}
