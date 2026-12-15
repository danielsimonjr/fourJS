import { expect, it } from "vitest";
import * as T from "three/tsl";
import { NodeBuilder, WebGLCoordinateSystem } from "three/webgpu";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as F from "../src/compat/tsl.js";

const groups = [
  [
    "radians degrees exp exp2 log log2 sqrt inverseSqrt floor ceil fract round trunc saturate abs sign negate oneMinus reciprocal cbrt pow2 pow3 pow4 sin sinh cos cosh tan tanh asin asinh acos acosh atan atanh dFdx dFdy fwidth",
    "float",
  ],
  ["normalize length lengthSq", "vec3"],
  ["transpose inverse determinant", "mat4"],
  [
    "mod min max pow difference atan equal notEqual lessThan greaterThan lessThanEqual greaterThanEqual",
    "float",
    "float",
  ],
  ["reflect distance dot cross", "vec3", "vec3"],
  ["refract", "vec3", "vec3", "float"],
  ["faceForward", "vec3", "vec3", "vec3"],
  [
    "transformNormalByViewMatrix transformNormalByInverseViewMatrix transformDirection",
    "vec3",
    "mat4",
  ],
  ["not", "bool"],
  ["xor and or", "bool", "bool"],
  ["all any", "bvec3"],
  ["select", "bool", "float", "float"],
  ["bitNot", "uint"],
  ["bitAnd bitOr bitXor shiftLeft shiftRight", "uint", "uint"],
  ["clamp remap remapClamp", "float", "float", "float"],
];

function namedCall(module, name, ...args) {
  expect(Object.hasOwn(module, name), name).toBe(true);
  const fn = module[name];
  expect(fn, name).toBeTypeOf("function");
  return fn(...args);
}

function reference(name, types, fluent) {
  const builder = new NodeBuilder(
    null,
    { debug: { diagnostics: {} }, coordinateSystem: WebGLCoordinateSystem },
    null,
  );
  builder.setShaderStage("fragment");
  const [first, ...rest] = types.map((type, i) => T.property(type, "xyz"[i]));
  const expression = fluent
    ? first[name](...rest)
    : namedCall(T, name, first, ...rest);
  const type = expression.getNodeType(builder);
  const { result, code } = builder.flowStagesNode(expression);
  return { type, result, code };
}
function native(name, types, fluent) {
  const b = new ShaderGraphBuilder("screen");
  const [first, ...rest] = types.map((type, i) =>
    F.fromExpression(
      type === "uint"
        ? b.integer("uint", 5 + i)
        : b.uniform(
            "xyz"[i],
            type === "bool" ? "float" : type === "bvec3" ? "vec3" : type,
          ),
    ),
  );
  // Supply the same explicit defaults on the fluent side so the constants
  // materialize at the same point in the generated code.
  if (fluent && (name === "remap" || name === "remapClamp")) rest.push(0, 1);
  const result = fluent
    ? first[name](...rest)
    : namedCall(F, name, first, ...rest);
  const type = b.typeOf(result.build(b));
  b.output.color = F.vec4(
    type.startsWith("mat") ? F.determinant(result) : result,
  ).build(b);
  const graph = b.graph();
  return {
    type,
    glsl: emitShaderGraphGlsl(graph).fragment,
    wgsl: emitShaderGraphWgsl(graph).code,
  };
}

// r187-tsl-compat.test.mjs compares the fluent operations to r187 expressions.
// For each named import check that the free call takes the same operands in the
// same order as its receiver form in both implementations, on both backends.
for (const [names, ...types] of groups)
  for (const name of names.split(" ")) {
    it(
      "lowers named " +
        name +
        "(" +
        types.join(", ") +
        ") with r187 argument order and result width",
      () => {
        const ref = reference(name, types, false);
        expect(ref).toEqual(reference(name, types, true));
        const actual = native(name, types, false);
        expect(actual).toEqual(native(name, types, true));
        expect(actual.type).toBe(
          ref.type.replace("bool", "float").replace("bvec", "vec"),
        );
      },
    );
  }

function evaluate(value) {
  const b = new ShaderGraphBuilder("screen");
  b.output.color = F.vec4(value).build(b);
  return evaluateScreenGraph(b.graph(), { uv: [0, 0] });
}

it("snapshots variables before reassignment and defers each recipe per graph", () => {
  const value = F.vec3(1, 2, 3).toVar();
  const original = F.dot(value, F.vec3(3, 2, 1));
  const near = F.lessThanEqual(1, 3);
  value.assign(F.vec3(2, 4, 6));
  const current = F.dot(value, F.vec3(3, 2, 1));
  const graph = F.vec4(original, current, F.max(-1, 3, 1, 2), F.min(3, 5, 4));
  expect(evaluate(graph)).toEqual([10, 20, 3, 3]);
  expect(evaluate(graph)).toEqual([10, 20, 3, 3]);
  const b = new ShaderGraphBuilder("screen");
  expect(near.build(b)).toBe(near.build(b));
  expect(() =>
    F.sin({
      build() {
        throw Error("foreign");
      },
    }),
  ).toThrow(/numeric/);
  expect(() => F.dot(value, {})).toThrow(/numeric/);
});

it("supports optional defaults, both matrix orders and variadic logical operators", () => {
  const b = new ShaderGraphBuilder("screen");
  const m = F.mat4(),
    v = F.vec3(1, 2, 3);
  const same = (x, y) => {
    const graph = (value) => {
      const g = new ShaderGraphBuilder("screen");
      g.output.color = F.vec4(value).build(g);
      return emitShaderGraphGlsl(g.graph()).fragment;
    };
    expect(graph(x)).toBe(graph(y));
  };
  same(F.clamp(2), F.float(2).clamp(0, 1));
  same(F.clamp(2, undefined, 4), F.float(2).clamp(0, 4));
  same(F.remap(2, 1, 9), F.float(2).remap(1, 9, 0, 1));
  same(F.remap(2, 1, 9, -2, 6, true), F.remapClamp(2, 1, 9, -2, 6));
  same(F.and(true, false, true), F.float(true).and(false).and(true));
  same(F.or(false, false, true), F.float(false).or(false).or(true));
  same(F.atan(0.5, undefined), F.float(0.5).atan());
  expect(b.typeOf(F.transformDirection(m, v).build(b))).toBe("vec3");
  expect(b.typeOf(F.transformDirection(v, m).build(b))).toBe("vec3");
});

it("matches r187 shader operands in composed expressions using only named imports", () => {
  const x = T.property("vec3", "x"),
    y = T.property("vec3", "y");
  const b = new ShaderGraphBuilder("screen");
  const a = F.fromExpression(b.uniform("x", "vec3")),
    c = F.fromExpression(b.uniform("y", "vec3"));
  const pairs = [
    [T.sin(T.dot(T.normalize(x), y)), F.sin(F.dot(F.normalize(a), c))],
    [T.pow(T.atan(y.x, x.y), 2), F.pow(F.atan(c.x, a.y), 2)],
    [T.abs(T.cross(x, y)), F.abs(F.cross(a, c))],
    [T.reflect(x, T.normalize(y)), F.reflect(a, F.normalize(c))],
    [T.refract(x, T.normalize(y), 0.5), F.refract(a, F.normalize(c), 0.5)],
    [
      T.transformDirection(T.property("mat4", "m"), x),
      F.transformDirection(F.fromExpression(b.uniform("m", "mat4")), a),
    ],
  ];
  for (const [ref, expr] of pairs) {
    const builder = new NodeBuilder(
      null,
      { debug: { diagnostics: {} }, coordinateSystem: WebGLCoordinateSystem },
      null,
    );
    builder.setShaderStage("fragment");
    const { result } = builder.flowStagesNode(ref);
    const id = expr.build(b).nodeId;
    b.output.color = F.vec4(expr).build(b);
    const { fragment } = emitShaderGraphGlsl(b.graph());
    const terms = [];
    for (const [, i, term] of fragment.matchAll(/\bn(\d+) = (.*);/g)) {
      terms[i] = term
        .replaceAll(/\bn(\d+)\b/g, (_, n) => terms[n])
        .replaceAll(/u_([xym])/g, "$1")
        .replaceAll(" ", "");
    }
    expect(terms[id]).toBe(result.replaceAll(/\s+/g, ""));
  }
});
