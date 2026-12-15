import { expect, it } from "vitest";
import { FlipNode, Node, NodeBuilder, SetNode } from "three/webgpu";
import { property } from "three/tsl";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { ShaderGraphBuilder, shaderSwizzleMethod } from "../src/index.js";

const source = [0.125, 0.25, 0.375, 0.5];
const target = [5, 6, 7, 8];

function builder() {
  const b = new NodeBuilder(null, { debug: { diagnostics: {} } }, null);
  b.setShaderStage("fragment");
  return b;
}

// Read the actual lane expressions emitted by Three's NodeBuilder. Only
// property reads and one-minus are possible here. Never execute source text.
function readConstructor({ code, result }, width, replacement) {
  if (code) expect(code.trim()).toBe("nodeVar0 = source;");
  const constructor = /^vec([234])\( (.*) \)$/.exec(result);
  expect(Number(constructor[1])).toBe(width);
  const lanes = constructor[2].split(", ").flatMap((term) => {
    if (term === "target") return replacement;
    const read = /^(1\.0 - )?(?:nodeVar0|source)\.([xyzw])$/.exec(term);
    if (!read) throw new Error(`Unexpected r187 lane: ${term}`);
    const value = source["xyzw".indexOf(read[2])];
    return read[1] ? 1 - value : value;
  });
  // GLSL vector constructors may have unused components in the last argument.
  return lanes.slice(0, width);
}

function nativeValues(method, width, ...params) {
  const b = new ShaderGraphBuilder("screen");
  const expr = shaderSwizzleMethod(
    b,
    source.slice(0, width),
    method,
    ...params,
  );
  expect(b.typeOf(expr)).toBe(`vec${width}`);
  b.output.color =
    width === 4 ? expr : b.vec4(expr, ...Array(4 - width).fill(0));
  return evaluateScreenGraph(b.graph(), {}).slice(0, width);
}

it("compares every generated r187 set and flip method against the typed graph", () => {
  const methods = Object.getOwnPropertyNames(Node.prototype).filter((name) =>
    /^(?:flip|set)(?:[XYZW]{1,4}|[RGBA]{1,4}|[STPQ]{1,4})$/.test(name),
  );
  expect(methods).toHaveLength(2040);
  for (const method of methods) {
    const width = 4;
    const b = builder();
    const value = property("vec4", "source");
    const set = method.startsWith("set");
    const count = method.length - 3;
    const data = target.slice(0, count);
    const node = set
      ? value[method](property(b.getTypeFromLength(count), "target"))
      : value[method]();
    expect(node).toBeInstanceOf(set ? SetNode : FlipNode);
    const expected = readConstructor(
      b.flowStagesNode(node, "vec4"),
      width,
      data,
    );
    const actual = set
      ? nativeValues(method, width, count === 1 ? data[0] : data)
      : nativeValues(method, width);
    expect(actual, method).toEqual(expected);
  }
});

it("matches the r187 lowering of narrower sources, including absent lanes", () => {
  const b = builder();
  b.setBuildStage("generate");
  const vec = property("vec2", "source");
  const set = new SetNode(vec, "z", property("float", "target"));
  expect(set.generateNodeType(b)).toBe("vec2");
  expect(nativeValues("setB", 2, 5)).toEqual(
    readConstructor({ result: set.generate(b) }, 2, [5]),
  );
  const flip = new FlipNode(vec, "y");
  expect(flip.generateNodeType(b)).toBe("vec2");
  expect(nativeValues("flipT", 2)).toEqual(
    readConstructor({ result: flip.generate(b), code: b.flow.code }, 2),
  );
});

it("formats targets like NodeBuilder, with splats, padding and truncation", () => {
  const b = builder();
  expect(b.format("x", "float", "vec2")).toBe("vec2( x )");
  expect(nativeValues("setRG", 3, 5)).toEqual([5, 5, source[2]]);
  expect(b.format("x", "vec2", "vec4")).toBe("vec4( vec3( x, 0.0 ), 1.0 )");
  expect(nativeValues("setXXYZ", 4, [5, 6])).toEqual([5, 6, 0, 1]);
  expect(b.format("x", "vec4", "vec2")).toBe("x.xy");
  expect(nativeValues("setQP", 4, target)).toEqual([...source.slice(0, 3), 5]);
});

it("refuses mixed alphabets, invalid arities, unsupported types and foreign graphs", () => {
  const b = new ShaderGraphBuilder("screen");
  for (const method of [
    "setXR",
    "setXXXXX",
    "set",
    "setX()",
    "setName",
    "setx",
    "__proto__",
    null,
  ])
    expect(() => shaderSwizzleMethod(b, source, method, 1)).toThrow(
      /generated/,
    );
  expect(() => shaderSwizzleMethod(b, source, "setX")).toThrow(/generated/);
  expect(() => shaderSwizzleMethod(b, source, "flipX", 1)).toThrow(/generated/);
  for (const value of [1, b.integer("ivec2", [1, 2]), b.mat2(1)])
    expect(() => shaderSwizzleMethod(b, value, "flipR")).toThrow(/vector/);
  expect(() => shaderSwizzleMethod(b, source, "setR", b.mat2(1))).toThrow(
    /scalar or vector/,
  );
  const other = new ShaderGraphBuilder("screen");
  expect(() =>
    shaderSwizzleMethod(b, source, "setR", other.constant(1)),
  ).toThrow(/different builder/);
});
