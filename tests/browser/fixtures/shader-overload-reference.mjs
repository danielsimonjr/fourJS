import { ShaderFunction, ShaderGraphBuilder } from "@fourjs/materials";

function declaration(name, types, body) {
  const b = new ShaderGraphBuilder();
  const names = types.map((_, i) => "p" + i);
  const parameters = types.map((type, i) => b.uniform(names[i], type));
  const result = body(...parameters);
  b.output.color = b.constant([0, 0, 0, 1]);
  return new ShaderFunction({
    name,
    graph: b.graph(),
    parameters: names,
    result: result.nodeId,
  });
}

export function nativeOverloadColor(builder, conversions) {
  const call = ShaderFunction.overload(
    declaration("scalar", ["float"], (x) => x.multiply(0.5)),
    declaration("vector", ["vec2"], (v) => v.swizzle("yx")),
    declaration("first", ["vec2", "float"], (v, t) =>
      v.swizzle("y").multiply(0.25).add(t.multiply(0.125)),
    ),
    declaration("second", ["float", "vec2"], (t, v) =>
      v.swizzle("x").multiply(0.75).add(t.multiply(0.125)),
    ),
  );
  const x = builder.uv().swizzle("x"),
    y = builder.uniform("gate", "float").multiply(0.125).add(0.5),
    v = builder.vec2(x, y);
  if (conversions) {
    const as3 = ShaderFunction.overload(
      declaration("as3", ["vec3"], (q) =>
        q.swizzle("x").multiply(0.25).add(q.swizzle("z").multiply(0.5)),
      ),
    );
    const as4 = ShaderFunction.overload(
      declaration("as4", ["vec4"], (q) =>
        q.swizzle("y").multiply(0.25).add(q.swizzle("w").multiply(0.5)),
      ),
    );
    return builder.vec4(
      as3(builder, v),
      as4(builder, v),
      call(builder, builder.vec4(x, y, 0, 1)),
      as3(builder, x),
    );
  }
  return builder.vec4(
    call(builder, x),
    call(builder, v).swizzle("x"),
    call(builder, x, y),
    call(builder, x, v),
  );
}

export function nativeIntegerOverload(b) {
  function integerFunction(type, initial, body) {
    const fn = new ShaderGraphBuilder();
    const slot = fn.integer(type, initial);
    const result = body(fn, slot);
    fn.output.color = fn.constant([0, 0, 0, 1]);
    return new ShaderFunction({
      name: "integerFunction",
      graph: fn.graph(),
      parameters: ["x"],
      integerParameters: { x: slot.nodeId },
      result: result.nodeId,
    });
  }
  const call = ShaderFunction.overload(
    declaration("floatValue", ["float"], (x) => x.multiply(0.125).add(0.5)),
    integerFunction("int", 0, (fn, x) =>
      fn.packed("intToFloat", x.countOneBits()).divide(32),
    ),
    integerFunction("uint", 0, (fn, x) =>
      fn
        .packed("uvec4ToFloat", fn.packed("unpack4xU8", x))
        .swizzle("w")
        .divide(255),
    ),
    integerFunction("ivec2", [0, 0], (fn, x) =>
      fn.packed("ivec2ToFloat", x.countTrailingZeros()).swizzle("x").divide(32),
    ),
  );
  return b.vec4(
    call(b, b.uniform("gate", "float").add(b.uv().swizzle("x"))),
    call(b, b.integer("int", -2147483647)),
    call(b, b.integer("uint", 0x80000001)),
    call(b, b.integer("ivec2", [-256, 7])),
  );
}
