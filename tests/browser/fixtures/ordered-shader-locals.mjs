import { ShaderFunction, ShaderGraphBuilder } from "@fourjs/materials";
import * as T from "three/webgpu";
import {
  Fn,
  bypass,
  parameter,
  property,
  stack,
  uv,
  vec4,
  vertexStage,
} from "three/tsl";

export function orderedLocalColor(builder) {
  const x = builder.uv().swizzle("x");
  const value = builder.variable(0);
  value.assign(
    x.multiply(0.5).add(builder.uniform("cutoff", "float").multiply(0.25)),
  );
  const previous = value.value;
  const declaration = new ShaderGraphBuilder();
  const input = declaration.uniform("inputGain", "float");
  const result = input.multiply(0.5);
  declaration.output.color = declaration.vec4(result, result, result, 1);
  const half = new ShaderFunction({
    name: "halfInput",
    graph: declaration.graph(),
    parameters: ["inputGain"],
    result: result.nodeId,
  });
  value.assign(half.call(builder, value.value));
  return builder.vec4(
    value.value,
    previous,
    builder.interpolate(x.subtract(0.25).abs()),
    1,
  );
}

export function referenceLocalColor(cutoff, useConstructors) {
  const x = uv().x;
  const local = (name) =>
    useConstructors
      ? new T.PropertyNode("float", name)
      : property("float", name);
  const value = local("MutableValue"),
    previous = local("EarlierValue");
  const block = useConstructors ? new T.StackNode() : stack();
  block.addToStack(new T.AssignNode(value, x.mul(0.5).add(cutoff.mul(0.25))));
  block.addToStack(new T.AssignNode(previous, value));
  const input = useConstructors
    ? new T.ParameterNode("float", "inputGain")
    : parameter("float", "inputGain");
  const half = Fn(() => input.mul(0.5), {
    inputGain: "float",
    return: "float",
  });
  const change = Fn(() => {
    value.assign(half(previous));
  }, "void")();
  const updated = useConstructors
    ? new T.BypassNode(value, change)
    : bypass(value, change);
  const endpoint = x.sub(0.25).abs();
  const interpolated = useConstructors
    ? new T.VaryingNode(endpoint)
    : vertexStage(endpoint);
  block.outputNode = vec4(updated, previous, interpolated, 1);
  return Fn(() => block)();
}
