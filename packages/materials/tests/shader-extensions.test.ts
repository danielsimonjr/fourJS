import { describe, expect, it } from "vitest";
import { ShaderFunction } from "../src/shader-function.js";
import { ShaderVariantSet } from "../src/shader-variants.js";
import { ShaderGraphBuilder } from "../src/node-material-builder.js";
import { ShaderOperatorRegistry } from "../src/shader-operators.js";
import { analyzeShaderGraph, type ShaderGraph } from "../src/shader-graph.js";
import { createShaderSourceMap } from "../src/shader-source-map.js";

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
