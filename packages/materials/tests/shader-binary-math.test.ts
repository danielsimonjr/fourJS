import { expect, it } from "vitest";
import { ShaderGraphBuilder, ShaderFunction } from "../src/index.js";

it("broadcasts either scalar operand and rejects inconsistent vector widths and matrices", () => {
  for (const op of ["pow", "mod", "atan2"] as const) {
    const b = new ShaderGraphBuilder("screen");
    for (const [value, type] of [
      [1, "float"],
      [[1, 2], "vec2"],
      [[1, 2, 3], "vec3"],
      [[1, 2, 3, 4], "vec4"],
    ] as const) {
      const x = b.constant(value);
      for (const pair of [
        [x, 1],
        [b.constant(1), x],
        [x, x],
      ] as const)
        expect(b.typeOf(b.binary(op, pair[0], pair[1]))).toBe(type);
    }
    for (const kind of ["vector", "matrix"]) {
      const invalid = new ShaderGraphBuilder("screen");
      const left =
        kind === "vector"
          ? invalid.constant([1, 2])
          : invalid.uniform("matrix", "mat3");
      const bad = left[op]([1, 2, 3]);
      expect(() => invalid.typeOf(bad)).toThrow(/cannot combine/);
    }
  }
});

it("checks the result shape and operand dimensions of geometric operations", () => {
  const b = new ShaderGraphBuilder("screen");
  for (const tuple of [
    [1, 2],
    [1, 2, 3],
    [1, 2, 3, 4],
  ]) {
    const v = b.constant(tuple);
    expect(b.typeOf(v.reflect(v))).toBe("vec" + tuple.length);
    expect(b.typeOf(v.distance(v))).toBe("float");
  }
  expect(b.typeOf(b.constant(1).distance(2))).toBe("float");
  expect(b.typeOf(b.constant([1, 2, 3]).cross([4, 5, 6]))).toBe("vec3");
  for (const op of ["distance", "reflect", "cross"] as const) {
    for (const bad of ["width", "matrix"]) {
      const invalid = new ShaderGraphBuilder("screen");
      const left =
        bad === "width"
          ? invalid.constant([1, 2])
          : invalid.uniform("m", "mat3");
      expect(() => invalid.typeOf(left[op]([1, 2, 3]))).toThrow(op);
    }
  }
});

it("types ternary builtins and rejects incompatible vectors, bounds and ratios", () => {
  for (const op of ["clamp", "smoothstep", "refract", "faceForward"] as const) {
    const b = new ShaderGraphBuilder("screen");
    const v = b.constant([1, 0, 0]);
    const bounded = op === "clamp" || op === "smoothstep";
    expect(b.typeOf(v[op](v, op === "faceForward" ? v : 1))).toBe("vec3");
    if (bounded) expect(b.typeOf(b.constant(0.5)[op](0, 1))).toBe("float");
    const bad = v[op]([1, 0], 1);
    expect(() => b.typeOf(bad)).toThrow(op);
  }
});

it("preserves ternary inputs through immutable reusable shader functions", () => {
  const source = new ShaderGraphBuilder("screen");
  const v = source.uniform("inputValue", "vec4");
  source.output.color = v.clamp();
  const fn = new ShaderFunction({
    name: "bound",
    parameters: ["inputValue"],
    graph: source.graph(),
  });
  const b = new ShaderGraphBuilder("screen");
  b.output.color = fn.call(b, b.constant([1, 0, 0, 1]));
  const node = b.graph().nodes.at(-1);
  expect(node?.kind).toBe("ternary");
  if (node?.kind === "ternary")
    expect(
      Object.isFrozen(
        fn.definition.graph.nodes.find((n) => n.kind === "ternary")!.inputs,
      ),
    ).toBe(true);
});

it("types runtime choices independently of compile-time feature defines", () => {
  for (const value of [0, [1, 2], [1, 2, 3], [1, 2, 3, 4]]) {
    const b = new ShaderGraphBuilder("screen"),
      v = b.constant(value);
    expect(b.typeOf(b.uniform("flag", "float").choose(v, v))).toBe(b.typeOf(v));
  }
  for (const bad of ["condition", "branches", "matrix"]) {
    const b = new ShaderGraphBuilder("screen");
    const flag = bad === "condition" ? b.vec2(0, 1) : b.constant(1);
    const v = bad === "matrix" ? b.mat2() : b.constant(1);
    expect(() =>
      b.typeOf(flag.choose(v, bad === "branches" ? b.vec2(1, 2) : v)),
    ).toThrow(/choose/);
  }
});

it("bounds pure per-fragment folds and serializes their operations without callbacks", () => {
  const b = new ShaderGraphBuilder("screen"),
    n = b.uniform("count", "float"),
    v = b.vec4(1, 1, 1, 1);
  expect(
    b.fold(n, 0, v, () => {
      throw Error("empty");
    }),
  ).toBe(v);
  const seen: number[] = [];
  b.output.color = b.fold(n, 3, v, (acc, i) => {
    seen.push(i);
    return acc.add(0.1);
  });
  expect(seen).toEqual([0, 1, 2]);
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  for (const max of [-1, 0.5, 1025])
    expect(() => b.fold(n, max, v, () => v)).toThrow(/budget/);
  expect(() => b.fold(v, 1, v, () => v)).toThrow(/scalar/);
  const huge = new ShaderGraphBuilder("screen");
  expect(() =>
    huge.fold(2, 2, 0, (acc) => {
      for (let i = 0; i < 1024; i++) acc = acc.add(i);
      return acc;
    }),
  ).toThrow(/budget/);
});

it("types scalar comparisons as numeric predicates and rejects vector operands", () => {
  for (const op of ["<", "<=", ">", ">=", "==", "!="] as const) {
    const b = new ShaderGraphBuilder("screen");
    const x = b.uniform("x", "float");
    const pred = x.compare(op, 0);
    expect(b.typeOf(pred)).toBe("float");
    expect(b.typeOf(pred.choose([1, 0], [0, 1]))).toBe("vec2");
    expect(() => b.typeOf(x.compare(op, [1, 2]))).toThrow(
      /requires two floats/,
    );
  }
});

it("serializes bounded early exits and checks scalar break conditions", () => {
  const b = new ShaderGraphBuilder("screen");
  const gate = b.uniform("gate", "float");
  const seen: number[] = [];
  const result = b.fold(
    4,
    4,
    [0, 0],
    (v) => v.add(1),
    (v, i) => {
      seen.push(i);
      return v.swizzle("x").compare(">=", gate);
    },
  );
  b.output.color = b.vec4(result, 0, 1);
  expect(seen).toEqual([0, 1, 2, 3]);
  expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  const invalid = new ShaderGraphBuilder("screen");
  expect(() =>
    invalid.typeOf(
      invalid.fold(
        1,
        1,
        0,
        (v) => v.add(1),
        () => [1, 0],
      ),
    ),
  ).toThrow(/choose/);
});

it("builds ordered switch expressions from scalar labels and compatible result values", () => {
  const b = new ShaderGraphBuilder("screen");
  const key = b.uniform("key", "float"),
    fallback = b.constant([0, 0, 0, 1]);
  expect(b.switchValue(key, [], fallback)).toBe(fallback);
  b.output.color = b.switchValue(
    key,
    [{ labels: [-0.25, key], value: [1, 0, 0, 1] }],
    fallback,
  );
  const fn = new ShaderFunction({
    name: "palette",
    graph: b.graph(),
    parameters: ["key"],
  });
  const c = new ShaderGraphBuilder("screen");
  c.output.color = fn.call(c, 0.75);
  expect(
    c.graph().nodes.filter((n) => n.kind === "binary" && n.op === "=="),
  ).toHaveLength(2);
  expect(() => b.switchValue([0, 1], [], 1)).toThrow(/scalar/);
  expect(() => b.switchValue(1, [{ labels: [], value: 0 }], 1)).toThrow(
    /one label/,
  );
  for (const [label, value] of [
    [[1, 2], 1],
    [0, [1, 2]],
  ] as const) {
    const invalid = new ShaderGraphBuilder("screen");
    expect(() =>
      invalid.typeOf(invalid.switchValue(1, [{ labels: [label], value }], 0)),
    ).toThrow();
  }
});

it("validates the scalar predicate used to skip a fold update", () => {
  const b = new ShaderGraphBuilder("screen");
  expect(() =>
    b.typeOf(
      b.fold(1, 1, 0, (v) => v.add(1), { continueBefore: () => [1, 0] }),
    ),
  ).toThrow(/choose/);
});

it("accepts scalar predicates and rejects vector logical operands", () => {
  for (const op of ["and", "or", "xor"] as const) {
    const b = new ShaderGraphBuilder("screen");
    const flag = b.uniform("flag", "float");
    expect(b.typeOf(flag[op](-2))).toBe("float");
    expect(() => b.typeOf(flag[op]([0, 1]))).toThrow();
  }
  const b = new ShaderGraphBuilder("screen");
  expect(() => b.typeOf(b.vec2(0, 1).not())).toThrow();
});

it("requires vector operands for both predicate reductions", () => {
  const b = new ShaderGraphBuilder("screen");
  expect(() => b.constant(1).any()).toThrow(/vector/);
  expect(() => b.uniform("matrix", "mat2").all()).toThrow(/vector/);
  for (const type of ["vec2", "vec3", "vec4"] as const) {
    const value = b.uniform(type, type);
    expect(b.typeOf(value.any())).toBe("float");
    expect(b.typeOf(value.all())).toBe("float");
  }
});

it("returns one comparison result per vector lane and rejects incompatible widths", () => {
  const b = new ShaderGraphBuilder("screen");
  for (const type of ["vec2", "vec3", "vec4"] as const) {
    const v = b.uniform(type, type);
    expect(b.typeOf(v.compareComponents("==", 0))).toBe(type);
    expect(b.typeOf(v.compareComponents("<", v))).toBe(type);
  }
  expect(() => b.vec2(1, 0).compareComponents("!=", [1, 0, 1])).toThrow(
    /matching vector/,
  );
  expect(() => b.constant(1).compareComponents(">=", 2)).toThrow(/vector/);
});

it("broadcasts scalar range endpoints across vector lanes and preserves the result width", () => {
  const b = new ShaderGraphBuilder("screen");
  const v = b.uniform("source", "vec3");
  expect(b.typeOf(v.remap(-1, 1))).toBe("vec3");
  expect(b.typeOf(v.remap(-1, 1, [1, 2, 3], 0, true))).toBe("vec3");
  expect(() => b.typeOf(v.remap([0, 1], 1))).toThrow();
});

it("requires signed XY for hemisphere reconstruction and RGB for normal encoding", () => {
  const b = new ShaderGraphBuilder("screen");
  const xy = b.vec2(-0.75, 0);
  const n = xy.unpackNormal();
  expect(b.typeOf(n.packNormalToRGB().unpackRGBToNormal())).toBe("vec3");
  expect(() => xy.packNormalToRGB()).toThrow(/vec3/);
  expect(() => xy.unpackRGBToNormal()).toThrow(/vec3/);
  expect(() => n.unpackNormal()).toThrow(/vec2/);
});

it("defaults oscillator phases to render time and accepts explicit scalar phase", () => {
  for (const wave of ["sine", "square", "triangle", "sawtooth"] as const) {
    const b = new ShaderGraphBuilder("screen");
    b.output.color = b.vec4(b.oscillator(wave), 0, 0, 1);
    expect(b.graph().nodes.some((node) => node.kind === "time")).toBe(true);
    expect(b.typeOf(b.oscillator(wave, 0.5))).toBe("float");
    expect(() => b.oscillator(wave, [0, 1])).toThrow(/scalar/);
  }
});
