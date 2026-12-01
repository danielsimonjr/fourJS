import { ShaderFunction, ShaderGraphBuilder } from "@fourjs/materials";
import { NodeAttribute, NodeUniform } from "three/webgpu";
import { Fn, glslFn, uv, varying, vec2, vec4, wgslFn } from "three/tsl";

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

export function referenceSignatureColor(cutoff, gpu) {
  const coord = new NodeAttribute("uv", "vec2", uv());
  const binding = new NodeUniform("gain", "float", cutoff);
  const shade = gpu
    ? wgslFn(
        "fn applyGain(gain: f32, point: vec2<f32>) -> f32 { return point.x * gain; }",
      )
    : glslFn(
        "float applyGain(float gain, vec2 point) { return point.x * gain; }",
      );
  const x = coord.node.x,
    vertex = varying(x.sub(0.25).abs());
  const color = Fn(() => {
    const before = shade({
      gain: binding.node,
      point: vec2(vertex, x),
    }).toVar();
    const after = before.add(x.mul(0.25)).toVar();
    return vec4(before, after, vertex, 1);
  })();
  return {
    color,
    update: (gain) => {
      binding.value = gain;
    },
  };
}
