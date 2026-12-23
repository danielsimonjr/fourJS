import { ShaderFunction, ShaderGraphBuilder } from "@fourjs/materials";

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
