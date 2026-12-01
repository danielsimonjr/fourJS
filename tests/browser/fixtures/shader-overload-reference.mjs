import { ShaderFunction, ShaderGraphBuilder } from "@fourjs/materials";
import {
  countOneBits,
  countTrailingZeros,
  float,
  Fn,
  int,
  ivec2,
  overloadingFn,
  uint,
  unpack4xU8,
  uv,
  vec2,
  vec4,
} from "three/tsl";

function referenceFunctions() {
  const scalar = Fn(([x]) => x.mul(0.5), { x: "float", return: "float" });
  const vector = Fn(([v]) => v.yx, { v: "vec2", return: "vec2" });
  const first = Fn(([v, t]) => v.y.mul(0.25).add(t.mul(0.125)), {
    v: "vec2",
    t: "float",
    return: "float",
  });
  const second = Fn(([t, v]) => v.x.mul(0.75).add(t.mul(0.125)), {
    t: "float",
    v: "vec2",
    return: "float",
  });
  return overloadingFn([scalar, vector, first, second]);
}

export function referenceOverloadColor(gate, conversions) {
  const call = referenceFunctions();
  const x = uv().x,
    y = gate.mul(0.125).add(0.5),
    v = vec2(x, y);
  if (conversions) {
    const as3 = overloadingFn([
      Fn(([q]) => q.x.mul(0.25).add(q.z.mul(0.5)), {
        q: "vec3",
        return: "float",
      }),
    ]);
    const as4 = overloadingFn([
      Fn(([q]) => q.y.mul(0.25).add(q.w.mul(0.5)), {
        q: "vec4",
        return: "float",
      }),
    ]);
    return vec4(as3(v), as4(v), call(vec4(x, y, 0, 1)), as3(x));
  }
  return vec4(call(x), call(v).x, call(x, y), call(x, v));
}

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

export function referenceIntegerOverload(gate) {
  const call = overloadingFn([
    Fn(([x]) => x.mul(0.125).add(0.5), { x: "float", return: "float" }),
    Fn(([x]) => float(countOneBits(x)).div(32), { x: "int", return: "float" }),
    Fn(([x]) => float(unpack4xU8(x).w).div(255), {
      x: "uint",
      return: "float",
    }),
    Fn(([x]) => float(countTrailingZeros(x).x).div(32), {
      x: "ivec2",
      return: "float",
    }),
  ]);
  return vec4(
    call(gate.add(uv().x)),
    call(int(-2147483647)),
    call(uint(0x80000001)),
    call(ivec2(-256, 7)),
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
