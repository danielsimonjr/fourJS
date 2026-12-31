import { expect, it } from "vitest";
import { ShaderGraphBuilder, MAX_SHADER_GRAPH_NODES } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import {
  Fn,
  overloadingFn,
  float,
  vec2,
  vec3,
  vec4,
  int,
  mat3,
  mat4,
  select,
  fromExpression,
} from "../src/compat/tsl.js";

function compile(value, b = new ShaderGraphBuilder("screen")) {
  b.output.color = vec4(value).build(b);
  const graph = b.graph();
  expect(emitShaderGraphGlsl(graph).fragment).toBeTruthy();
  expect(emitShaderGraphWgsl(graph).code).toBeTruthy();
  return evaluateScreenGraph(graph, { uv: [0, 0] });
}
it("inlines one deferred call per graph, snapshots mutable inputs and preserves nested locals", () => {
  let count = 0;
  const twice = Fn(([x]) => x.mul(2));
  const plus = Fn(({ a, b = float(2) }) => {
    count++;
    const result = twice(a).toVar();
    result.addAssign(b);
    return result;
  });
  const x = float(0.25).toVar();
  const values = { a: x, b: 1 };
  const prior = plus(values);
  values.b = 8;
  x.assign(0.75);
  const next = plus({ a: x });
  const output = vec4(prior, prior, next, next);
  expect(count).toBe(0);
  expect(compile(output)).toEqual([1.5, 1.5, 3.5, 3.5]);
  expect(count).toBe(2);
  expect(compile(output)).toEqual([1.5, 1.5, 3.5, 3.5]);
  expect(count).toBe(4);
  const parent = new ShaderGraphBuilder("screen");
  const local = twice(fromExpression(parent.constant(2)));
  expect(() => compile(local)).toThrow(/different builder/);
  expect(compile(local, parent)).toEqual([4, 4, 4, 4]);
});
it("keeps native proxy binding order for positional values, record keys, defaults and iteration", () => {
  const subtract = Fn(({ a, b }) => a.sub(b));
  const record = Object.assign(Object.create(null), { b: 2, a: 8 });
  const spread = Fn((values) => {
    expect(values[Symbol.toStringTag]).toBeUndefined();
    const [x, y] = [...values];
    expect(values.length).toBe(2);
    return y.sub(x);
  });
  const keyed = Fn((params) => {
    expect(params.a).toBe(params.a);
    expect(params.length).toBe(1);
    return params.b;
  });
  expect(
    compile(
      vec4(subtract(record), subtract(8, 3), spread(1, 5), keyed(record)),
    ),
  ).toEqual([6, 5, 4, 2]);
  expect(compile(Fn(() => true)())).toEqual([1, 1, 1, 1]);
});
it("uses both layout notations, splats floats, checks widths, and leaves unreferenced inputs deferred", () => {
  const inferred = Fn(({ x, y = float(2) }) => x.mul(y), {
    inputs: [
      { name: "x", type: "float" },
      { name: "y", type: "float" },
    ],
  });
  expect(compile(inferred(3))[0]).toBe(6);
  expect(inferred.generateNodeType()).toBeNull();
  expect(() =>
    Fn(() => 0, { inputs: [{ name: "x", type: "float", qualifier: "inout" }] }),
  ).toThrow(/only input/);
  const call = Fn(({ x }) => x.x.add(0.25));
  expect(call.isFn).toBe(true);
  expect(call.layout).toBeNull();
  expect(call.generateNodeType()).toBeNull();
  expect(() => call.generate()).toThrow(/never invoked/);
  const layout = {
    name: "first",
    type: "float",
    inputs: [{ name: "x", type: "vec2" }],
  };
  expect(call.setLayout(layout)).toBe(call);
  expect(call.generateNodeType()).toBe("float");
  layout.inputs[0].type = "mat4";
  expect(call.layout.inputs[0].type).toBe("vec2");
  const dead = Fn(() => {
    throw new Error("unused");
  })();
  expect(compile(call({ x: 0.25, unused: dead }))).toEqual([
    0.5, 0.5, 0.5, 0.5,
  ]);
  expect(compile(call(0.25, dead))).toEqual([0.5, 0.5, 0.5, 0.5]);
  const arity = Fn((args) => args.length, { x: "float", return: "float" });
  expect(compile(arity(2, 3))[0]).toBe(2);
  expect(() => compile(call(mat4()))).toThrow(/declares vec2/);
  call.setLayout({ inputs: [{ name: "x", type: "vec3" }], return: "float" });
  expect(compile(call(vec3(0.75, 1, 2)))[0]).toBe(1);
  call.setLayout(null);
  expect(call.layout).toBeNull();
  expect(() => compile(Fn(() => 1, "vec3")())).toThrow(/body builds float/);
});
it("selects the closest declared typed overload, preserves tie order and rejects missing signatures", () => {
  const scalar = Fn(([x]) => x.mul(2), { x: "float", return: "float" });
  const fallback = Fn(([x]) => x.mul(9), { x: "float", return: "float" });
  const vector = Fn(({ rgb }) => rgb.b, { rgb: "vec3", return: "float" });
  const pair = Fn(([x, y]) => x.add(y), {
    x: "float",
    y: "float",
    return: "float",
  });
  const choose = overloadingFn([scalar, fallback, vector, pair]);
  expect(
    compile(
      vec4(choose(2), choose(vec3(1, 2, 3)), choose(2, 3), choose(vec2(3, 4))),
    ),
  ).toEqual([4, 3, 5, 6]);
  const signed = Fn(({ i }) => i.toFloat(), { i: "int", return: "float" });
  const integer = overloadingFn([signed]);
  const graph = new ShaderGraphBuilder("screen");
  const result = integer(int(7)).build(graph);
  expect(graph.typeOf(result)).toBe("float");
  graph.output.color = graph.vec4(result, 0, 0, 1);
  expect(
    graph
      .graph()
      .nodes.some((n) => n.kind === "unary" && n.op === "intToFloat"),
  ).toBe(true);
  expect(() => compile(integer(1))).toThrow(/No compatible/);
  expect(() => compile(choose(mat4()))).toThrow(/No compatible/);
  const matrix = overloadingFn([
    Fn(({ m }) => m.determinant(), { m: "mat3", return: "float" }),
  ]);
  expect(() => compile(matrix(2))).toThrow(/No compatible/);
  expect(matrix(mat3()).build(new ShaderGraphBuilder("screen"))).toBeTruthy();
  expect(() => overloadingFn([])).toThrow(/at least/);
  expect(() => overloadingFn([Fn(() => 0)])).toThrow(/layouts/);
  expect(() => overloadingFn([{ isFn: true }])).toThrow(/layouts/);
});
it("refuses malformed typed calls, foreign build methods, code strings and recursive bodies", () => {
  const identity = Fn(([value]) => value);
  expect(() => Fn("arbitrary text")).toThrow(/function body/);
  expect(() =>
    Fn(() => 0, { inputs: [], return: "vec2", type: "float" }),
  ).toThrow(/Conflicting/);
  expect(() =>
    Fn(() => 0, {
      inputs: [
        { name: "k", type: "float" },
        { name: "k", type: "vec2" },
      ],
    }),
  ).toThrow(/unique/);
  expect(() => Fn(() => 0, "prototype")).toThrow(/graph type/);
  expect(() => identity([0, 1])).toThrow(/plain parameter/);
  expect(() =>
    identity({
      get x() {
        throw new Error("unexpected getter");
      },
    }),
  ).toThrow(/plain data/);
  expect(() =>
    identity({
      build() {
        throw new Error("unexpected build");
      },
    }),
  ).toThrow(/numeric/);
  expect(() => identity("arbitrary text")).toThrow(/numeric/);
  expect(() => compile(Fn(() => "untyped result")())).toThrow(/numeric/);
  expect(() => identity(...Array(MAX_SHADER_GRAPH_NODES + 1).fill(1))).toThrow(
    /Too many/,
  );
  const recursive = Fn(([x]) => recursive(x));
  const graph = new ShaderGraphBuilder("screen");
  expect(() => recursive(1).build(graph)).toThrow(/recursive/);
  expect(graph.tslFnMaterializeDepth()).toBe(0);
  const conditional = Fn(({ x }) => select(x.greaterThan(0), x, x.negate()));
  expect(compile(conditional(-2), graph)[0]).toBe(2);
});

it("keeps omitted layout slots in place for iterable bodies called by name", () => {
  const layout = { x: "float", y: "float", return: "float" };
  const bySlot = Fn(([x = float(1), y = float(2)]) => x.mul(10).add(y), layout);
  const byKey = Fn(
    ({ x = float(1), y = float(2) }) => x.mul(10).add(y),
    layout,
  );
  expect(
    compile(
      vec4(bySlot({ y: 5 }), byKey({ y: 5 }), bySlot({ x: 5 }), bySlot({})),
    ),
  ).toEqual([15, 15, 52, 12]);
  const rest = Fn((args) => float([...args].length), layout);
  expect(
    compile(vec4(rest({ y: 3 }), rest({ x: 3 }), rest({}), rest(3))),
  ).toEqual([2, 1, 0, 1]);
});

it("reads a leading parameter record and counts trailing positional arguments without evaluating them", () => {
  const unused = Fn(() => {
    throw new Error("unused trailing operand");
  })();
  const pick = Fn((params) => vec2(params.x, params.length));
  const typed = Fn(({ x }) => x, { x: "float", return: "float" });
  expect(
    compile(vec4(pick({ x: 0.25 }, 9), typed({ x: 0.75 }, unused), 1)),
  ).toEqual([0.25, 2, 0.75, 1]);
});
