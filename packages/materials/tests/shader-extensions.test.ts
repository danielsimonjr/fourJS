import { describe, expect, it } from "vitest";
import { ShaderFunction } from "../src/shader-function.js";
import { ShaderVariantSet } from "../src/shader-variants.js";
import { ShaderGraphBuilder } from "../src/node-material-builder.js";
import { ShaderOperatorRegistry } from "../src/shader-operators.js";
import { analyzeShaderGraph, type ShaderGraph } from "../src/shader-graph.js";
import {
  createShaderSourceMap,
  inspectShaderNode,
} from "../src/shader-source-map.js";

function pulse() {
  const b = new ShaderGraphBuilder();
  const x = b.uniform("x", "float");
  const value = x.sin().add(1).multiply(0.5);
  b.output.color = b.vec4(value, value, value, 1);
  return {
    name: "pulse",
    graph: b.graph(),
    parameters: ["x"],
    result: value.nodeId,
  };
}
function solid(domain: "surface" | "screen" = "surface") {
  const b = new ShaderGraphBuilder(domain);
  b.output.color = b.constant([1, 0, 0, 1]);
  return b.graph();
}

describe("reusable declarative shader functions", () => {
  it("substitutes typed parameters, scopes calls and caches identical call sites", () => {
    const fn = new ShaderFunction(pulse());
    const b = new ShaderGraphBuilder();
    const time = b.time();
    const first = fn.call(b, time);
    const count = b.nodeCount;
    expect(fn.call(b, time)).toBe(first);
    expect(b.nodeCount).toBe(count);
    const second = fn.call(b, b.uniform("speed", "float"));
    expect(second.nodeId).not.toBe(first.nodeId);
    b.output.color = b.vec4(first, second, 0, 1);
    expect(analyzeShaderGraph(b.graph()).reflection.uniforms).toEqual([
      { name: "speed", type: "float" },
    ]);
    expect(fn.resultType).toBe("float");
    expect(Object.isFrozen(fn.definition.graph.nodes)).toBe(true);
    expect(() => fn.call(b, [1, 2])).toThrow("argument 0 must be float");
    expect(() => fn.call(b)).toThrow("argument count");
    expect(() => fn.call(new ShaderGraphBuilder("screen"), 1)).toThrow(
      "domains",
    );
    expect(() => fn.call(b, new ShaderGraphBuilder().time())).toThrow(
      "different builder",
    );
  });

  it("copies declarations, accepts arbitrary result types, and validates declarations", () => {
    const declaration = pulse();
    const fn = new ShaderFunction(declaration);
    declaration.parameters[0] = "other";
    expect(fn.definition.parameters).toEqual(["x"]);
    expect(() => new ShaderFunction({ ...pulse(), name: "bad-name" })).toThrow(
      "invalid name",
    );
    expect(() => new ShaderFunction({ ...pulse(), name: "bad__name" })).toThrow(
      "invalid name",
    );
    expect(() => new ShaderFunction({ ...pulse(), result: -1 })).toThrow(
      "result",
    );
    expect(() => new ShaderFunction({ ...pulse(), result: 100 })).toThrow(
      "result",
    );
    expect(
      () => new ShaderFunction({ ...pulse(), parameters: ["x", "x"] }),
    ).toThrow("parameters");
    expect(
      () => new ShaderFunction({ ...pulse(), parameters: ["missing"] }),
    ).toThrow("parameters");
    expect(
      new ShaderFunction({ name: "solid", graph: solid(), parameters: [] })
        .resultType,
    ).toBe("vec4");
  });

  it("lowers all safe IR nodes and retains named sampler reflection", () => {
    const b = new ShaderGraphBuilder();
    const uv = b.vec2(b.uniform("x", "float"), 0);
    const normal = b.attribute("normal");
    const rgb = b.vec3(normal.swizzle("xy"), 1);
    const texel = b.sampler("albedo", uv);
    b.output.color = b.vec4(rgb, b.time()).mix(texel, 0.5);
    const fn = new ShaderFunction({
      name: "shade",
      graph: b.graph(),
      parameters: ["x"],
    });
    const caller = new ShaderGraphBuilder();
    caller.output.color = fn.call(caller, 0.5);
    expect(analyzeShaderGraph(caller.graph()).reflection.textures).toEqual([
      { name: "albedo" },
    ]);
    expect(analyzeShaderGraph(caller.graph()).reflection.attributes).toEqual([
      "normal",
    ]);
  });

  it("exposes data operators through the existing registry without executable source", () => {
    const registry = new ShaderOperatorRegistry();
    const factory = () => ({ kind: "time" as const });
    registry
      .register("time", factory)
      .registerDefinition(pulse())
      .register("later", factory);
    expect(registry.names).toEqual(["time", "pulse", "later"]);
    expect(registry.size).toBe(3);
    expect(registry.has("pulse")).toBe(true);
    expect(registry.getDefinition("pulse")).toBeInstanceOf(ShaderFunction);
    expect(registry.get("pulse")).toBeUndefined();
    expect(registry.getDefinition("missing")).toBeUndefined();
    expect(() => registry.registerDefinition(pulse())).toThrow(
      "already registered",
    );
    expect(() => registry.register("pulse", factory)).toThrow(
      "already registered",
    );
    expect(() =>
      registry.registerDefinition({ ...pulse(), name: "time" }),
    ).toThrow("already registered");
  });
});

describe("finite shader variants", () => {
  it("sorts keys and freezes independent snapshots with strict selection", () => {
    const graph = solid();
    const variants = new ShaderVariantSet({ warm: graph, cold: graph });
    expect(variants.names).toEqual(["cold", "warm"]);
    expect(variants.select("cold")).toBe(variants.select("cold"));
    expect(variants.select("cold")).not.toBe(graph);
    expect(Object.isFrozen(variants.select("cold"))).toBe(true);
    expect(() => variants.select("absent")).toThrow("unknown variant");
    expect(() => new ShaderVariantSet({})).toThrow("between");
    expect(
      () =>
        new ShaderVariantSet(
          Object.fromEntries(
            Array.from({ length: 257 }, (_, i) => [`v${i}`, graph]),
          ),
        ),
    ).toThrow("between");
    expect(() => new ShaderVariantSet({ "not valid": graph })).toThrow("name");
    expect(
      () => new ShaderVariantSet({ surface: graph, screen: solid("screen") }),
    ).toThrow("domain");
  });
});

describe("shader provenance and untrusted IR", () => {
  it("maps node statements to one-based lines and columns across WGSL stages", () => {
    const source =
      "fn vertexMain() {\n  let n0 : vec3<f32> = input.position;\n}\n@fragment\nfn fragmentMain() {\n  let n12 : vec4<f32> = vec4<f32>(1.0);\n}";
    const map = createShaderSourceMap(source);
    expect(map).toEqual([
      { line: 2, column: 7, nodeId: 0, stage: "vertex" },
      { line: 6, column: 7, nodeId: 12, stage: "fragment" },
    ]);
    expect(Object.isFrozen(map)).toBe(true);
    expect(Object.isFrozen(map[0])).toBe(true);
    expect(
      createShaderSourceMap(
        "void main() {\n  vec4 n2 = vec4(1.0);\n}",
        "fragment",
      ),
    ).toEqual([{ line: 2, column: 8, nodeId: 2, stage: "fragment" }]);
  });

  it("inspects GLSL integer and matrix declarations and WGSL storage accumulators", () => {
    const vertex = "  mat2 n4 = mat2(1.0);",
      fragment = "  uint n3 = 1u;\n  ivec4 n4 = ivec4(1);";
    const gl = {
      vertex,
      fragment,
      sourceMap: {
        vertex: createShaderSourceMap(vertex),
        fragment: createShaderSourceMap(fragment, "fragment"),
      },
    };
    expect(
      inspectShaderNode(gl, 4).map((n) => [n.stage, n.declaration]),
    ).toEqual([
      ["vertex", vertex.trim()],
      ["fragment", "ivec4 n4 = ivec4(1);"],
    ]);
    expect(inspectShaderNode(gl, 3)[0].column).toBe(8);
    const code = "@fragment\n  var n4 : vec3<f32>;\n  var n6 : f32 = -1.0;";
    const wg = { code, sourceMap: createShaderSourceMap(code) };
    expect(inspectShaderNode(wg, 4)[0]).toMatchObject({
      source: code,
      line: 2,
      nodeId: 4,
      stage: "fragment",
      declaration: "var n4 : vec3<f32>;",
    });
    expect(inspectShaderNode(wg, 6)[0].line).toBe(3);
    expect(inspectShaderNode(wg, 0)).toEqual([]);
  });

  it.each(["unary", "binary"])(
    "rejects arbitrary %s operator strings at the JSON trust boundary",
    (kind) => {
      const graph = JSON.parse(JSON.stringify(solid())) as ShaderGraph;
      const malicious =
        kind === "unary"
          ? { kind, op: "evil(); discard; //", source: 0 }
          : { kind, op: "evil", left: 0, right: 0 };
      expect(() =>
        analyzeShaderGraph({
          ...graph,
          nodes: [...graph.nodes, malicious],
        } as ShaderGraph),
      ).toThrow("unknown");
    },
  );

  it("rejects inherited property names as shader types and attributes", () => {
    for (const node of [
      { kind: "uniform", type: "toString", name: "x" },
      { kind: "constant", type: "__proto__", value: [] },
      { kind: "attribute", name: "constructor" },
    ]) {
      expect(() =>
        analyzeShaderGraph({
          domain: "surface",
          nodes: [node],
          color: 0,
        } as ShaderGraph),
      ).toThrow("unknown");
    }
  });
});

it("selects std140 transport explicitly and refuses unknown transport from JSON", () => {
  const b = new ShaderGraphBuilder().useUniformBlock();
  b.output.color = b.uniform("color", "vec4");
  expect(b.graph().uniformTransport).toBe("std140");
  expect(() =>
    analyzeShaderGraph({
      ...solid(),
      uniformTransport: "unsafe",
    } as unknown as ShaderGraph),
  ).toThrow("transport");
});

it("inlines only dependencies of a function's selected intermediate result", () => {
  const b = new ShaderGraphBuilder();
  const selected = b.constant(2);
  for (let index = 0; index < 1000; index += 1) b.constant(index);
  b.output.color = b.constant([1, 1, 1, 1]);
  const fn = new ShaderFunction({
    name: "small",
    graph: b.graph(),
    parameters: [],
    result: selected.nodeId,
  });
  const caller = new ShaderGraphBuilder();
  const value = fn.call(caller);
  expect(caller.nodeCount).toBe(1);
  expect(caller.typeOf(value)).toBe("float");
  caller.output.color = caller.vec4(value, value, value, 1);
  expect(caller.graph().nodes.length).toBe(3);
});

describe("shader texture mip sampling", () => {
  it.each(["level", "bias"] as const)(
    "remaps the %s expression when inlining a sampler function",
    (mode) => {
      const f = new ShaderGraphBuilder();
      const param = f.uniform("lod", "float");
      f.output.color = f.sampler("albedo")[mode](param);
      const fn = new ShaderFunction({
        name: "sampleAlbedo",
        graph: f.graph(),
        parameters: ["lod"],
        result: f.output.color.nodeId,
      });
      const b = new ShaderGraphBuilder();
      b.constant(19);
      const control = b.uniform("control", "float");
      b.output.color = fn.call(b, control);
      const graph = b.graph();
      expect(graph.nodes[graph.color]).toMatchObject({
        kind: "texture",
        name: "albedo",
        [mode]: control.nodeId,
      });
      expect(analyzeShaderGraph(graph).reflection.uniforms).toEqual([
        { name: "control", type: "float" },
      ]);
    },
  );
  it("validates mip references, stages and operand types", () => {
    const b = new ShaderGraphBuilder();
    const sample = b.sampler("tex");
    expect(() => b.time().level(1)).toThrow("require a texture sample");
    b.output.color = sample.bias([0, 1]);
    expect(() => b.graph()).toThrow("must be float");
    const c = new ShaderGraphBuilder();
    const s = c.sampler("t");
    c.output.color = s.level(1);
    const graph = c.graph();
    for (const extra of [{ bias: 0 }, { level: 999 }]) {
      const nodes = graph.nodes.map((node, i) =>
        i === graph.color ? { ...node, ...extra } : node,
      );
      expect(() => analyzeShaderGraph({ ...graph, nodes })).toThrow(RangeError);
    }
    c.output.positionOffset = s.bias(1).swizzle("xyz");
    expect(() => c.graph()).toThrow("vertex stage");
  });
});

describe("explicit texture gradients", () => {
  it.each(["2d", "array", "cube", "3d"] as const)(
    "checks the spatial width for %s and remaps function parameters",
    (dimension) => {
      const spatial =
        dimension === "2d" || dimension === "array" ? "vec2" : "vec3";
      const b = new ShaderGraphBuilder();
      const dx = b.uniform("dx", spatial),
        dy = b.uniform("dy", spatial);
      const uv = dimension === "2d" ? b.vec2(0, 0) : b.vec3(0, 0, 0);
      b.output.color = b.sampler("image", uv, dimension).grad(dx, dy);
      const fn = new ShaderFunction({
        name: "sampleGrad",
        graph: b.graph(),
        parameters: ["dx", "dy"],
      });
      const g = new ShaderGraphBuilder();
      const a = g.uniform("gradientX", spatial),
        c = g.uniform("gradientY", spatial);
      g.output.color = fn.call(g, a, c);
      const graph = g.graph();
      expect(graph.nodes[graph.color]).toMatchObject({
        grad: [a.nodeId, c.nodeId],
      });
      const sample = fn.definition.graph.nodes[fn.definition.graph.color];
      expect(sample.kind === "texture" && Object.isFrozen(sample.grad)).toBe(
        true,
      );
      const invalid = new ShaderGraphBuilder();
      const coords =
        dimension === "2d" ? invalid.vec2(0, 0) : invalid.vec3(0, 0, 0);
      invalid.output.color = invalid
        .sampler("image", coords, dimension)
        .grad(
          spatial === "vec2" ? [0, 0, 0] : [0, 0],
          spatial === "vec2" ? [0, 0] : [0, 0, 0],
        );
      expect(() => invalid.graph()).toThrow(
        "texture gradient must be " + spatial,
      );
      g.output.positionOffset = g.output.color.swizzle("xyz");
      expect(() => g.graph()).toThrow("vertex stage");
    },
  );
  it("rejects malformed pairs, conflicting level or bias, and invalid node references", () => {
    const b = new ShaderGraphBuilder();
    b.output.color = b.sampler("image").grad([1, 0], [0, 1]);
    const g = b.graph();
    for (const props of [
      { grad: [1] },
      { grad: null },
      { level: 0 },
      { bias: 0 },
      { grad: [0, 999] },
    ]) {
      const nodes = g.nodes.map((n, i) =>
        i === g.color ? { ...n, ...props } : n,
      );
      expect(() => analyzeShaderGraph({ ...g, nodes } as ShaderGraph)).toThrow(
        RangeError,
      );
    }
  });
});

describe("two-column shader matrices", () => {
  it("preserves four-element vectors and explicitly constructs constant and dynamic matrices", () => {
    const b = new ShaderGraphBuilder(),
      floating = b.uniform("gain", "float"),
      color = b.uniform("packed", "vec4");
    expect(b.typeOf(b.constant([1, 0, 0, 1]))).toBe("vec4");
    for (const m of [
      b.mat2(),
      b.mat2(0.5),
      b.mat2([1, 2, 3, 4]),
      b.mat2(1, 2, 3, 4),
      b.mat2([1, 0], [0, 1]),
      b.mat2(floating),
      b.mat2(color),
    ]) {
      expect(b.typeOf(m)).toBe("mat2");
      expect(b.mat2(m)).toBe(m);
      expect(b.typeOf(m.add(m).subtract(m).multiply(m).transpose())).toBe(
        "mat2",
      );
      expect(b.typeOf(m.multiply(0.5))).toBe("mat2");
      expect(b.typeOf(floating.multiply(m))).toBe("mat2");
      expect(b.typeOf(m.determinant())).toBe("float");
      expect(b.typeOf(m.inverse())).toBe("mat2");
    }
    expect(() => b.typeOf(b.mat2([1, 2, 3]))).toThrow(RangeError);
    const scalar = new ShaderGraphBuilder();
    expect(() => scalar.typeOf(scalar.constant(1).inverse())).toThrow(/matrix/);
    const bad = new ShaderGraphBuilder();
    expect(() => bad.typeOf(bad.mat2(bad.vec3(1, 2, 3), 1))).toThrow(
      "four scalar",
    );
  });
  it("remaps constants, columns and matrix parameters without coercing them to vec4", () => {
    const decl = new ShaderGraphBuilder(),
      m = decl.uniform("matrix", "mat2");
    const v = decl
      .mat2(decl.vec2(0.1, 0.2), decl.vec2(0.3, 0.4))
      .multiply(decl.mat2([1, 2, 3, 4]))
      .multiply(m)
      .multiply([1, 2]);
    decl.output.color = decl.vec4(v, v);
    const fn = new ShaderFunction({
      name: "transformUv",
      graph: decl.graph(),
      parameters: ["matrix"],
    });
    const caller = new ShaderGraphBuilder();
    caller.output.color = fn.call(caller, [1, 0, 0, 1]);
    expect(
      caller
        .graph()
        .nodes.filter((n) => n.kind === "constant" && n.type === "mat2"),
    ).toHaveLength(2);
    const bad = new ShaderGraphBuilder();
    expect(() => bad.typeOf(bad.vec2(0, 0).transpose())).toThrow(
      "requires a matrix",
    );
  });
});

it("selects compatible overloads by domain, arity and argument shape", () => {
  const builder = new ShaderGraphBuilder();
  const identity = (type: "vec2" | "vec3" | "vec4" | "mat2") => {
    const b = new ShaderGraphBuilder(),
      value = b.uniform("value", type);
    b.output.color = b.constant([0, 0, 0, 1]);
    return new ShaderFunction({
      name: "identity",
      graph: b.graph(),
      parameters: ["value"],
      result: value.nodeId,
    });
  };
  const two = identity("vec2"),
    three = identity("vec3"),
    four = identity("vec4"),
    matrix = identity("mat2");
  const zero = new ShaderFunction({
    name: "zero",
    graph: solid(),
    parameters: [],
  });
  const call = ShaderFunction.overload(two, three, four, matrix, zero);
  expect(builder.typeOf(call(builder))).toBe("vec4");
  expect(builder.typeOf(call(builder, builder.mat2(1)))).toBe("mat2");
  expect(builder.typeOf(call(builder, builder.integer("ivec2", [-1, 2])))).toBe(
    "vec2",
  );
  expect(builder.typeOf(call(builder, [1, 2, 3]))).toBe("vec3");
  expect(builder.typeOf(call(builder, 0.25))).toBe("vec2");
  for (const [fn, arg, expected] of [
    [three, 0.25, "vec3"],
    [four, 0.25, "vec4"],
    [two, [1, 2, 3], "vec2"],
    [three, [1, 2], "vec3"],
    [four, [1, 2], "vec4"],
    [four, [1, 2, 3], "vec4"],
  ] as const)
    expect(builder.typeOf(ShaderFunction.overload(fn)(builder, arg))).toBe(
      expected,
    );
  expect(() => ShaderFunction.overload()).toThrow(/empty/);
  expect(() => call(new ShaderGraphBuilder("screen"))).toThrow(/no compatible/);
  expect(() => ShaderFunction.overload(matrix)(builder, [1, 2, 3, 4])).toThrow(
    /no compatible/,
  );
  expect(() => call(builder, 1, 2, 3)).toThrow(/no compatible/);
});

it("inlines stage indices, integer texture bindings and exact-width storage references", () => {
  const declaration = new ShaderGraphBuilder();
  const vertex = declaration.meshIndex("vertex"),
    instance = declaration.meshIndex("instance");
  const address = declaration.packed("uintToFloat", vertex);
  const word = declaration.storage("words", "uint", 4, address);
  const lookup = declaration.findStorage("words", "uint", 4, instance);
  const tex = declaration.integerTexel(
    {
      id: "signed",
      version: 1,
      width: 1,
      height: 1,
      data: null,
      disposed: false,
      format: "rgba8sint",
    },
    declaration.vec2(address, lookup),
  );
  declaration.output.color = declaration.vec4(
    declaration.packed("uintToFloat", word),
    lookup,
    tex.swizzle("x"),
    1,
  );
  const fn = new ShaderFunction({
    name: "indexedStorage",
    graph: declaration.graph(),
    parameters: [],
  });
  const caller = new ShaderGraphBuilder();
  caller.constant(42);
  caller.output.color = fn.call(caller);
  const graph = caller.graph(),
    { reflection } = analyzeShaderGraph(graph);
  expect(
    graph.nodes.filter((n) => n.kind === "meshIndex").map((n) => n.scope),
  ).toEqual(["vertex", "instance"]);
  expect(reflection.storage).toEqual([
    { name: "words", type: "uint", count: 4, stage: "fragment" },
  ]);
  expect(reflection.textures).toEqual([{ name: "texture0", integer: "sint" }]);
  expect(graph.color).toBe(declaration.graph().color + 1);
});

it("keeps earlier local values stable and rejects type and builder mismatches", () => {
  const b = new ShaderGraphBuilder(),
    local = b.variable([1, 2]);
  const old = local.value;
  const next = local.assign(local.value.add([2, 3]));
  expect(local.value).toBe(next);
  expect(old.nodeId).not.toBe(next.nodeId);
  expect(() => local.assign(1)).toThrow(/preserve its type/);
  expect(() => local.assign(new ShaderGraphBuilder().constant([2, 4]))).toThrow(
    /different builder/,
  );
  expect(local.value).toBe(next);
});
