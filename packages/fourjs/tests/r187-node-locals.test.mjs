import { expect, it, vi } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Native from "../src/compat/tsl.js";

function fragmentBuilder() {
  const renderer = new T.WebGPURenderer({
    canvas: { width: 1, height: 1, style: {} },
  });
  const builder = new T.GLSLNodeBuilder(null, renderer);
  builder.setShaderStage("fragment");
  return builder;
}
const compact = (source) => source.replace(/\s+/g, "");

// TempNode is the deprecated r187 base for a reusable intermediate result.
class DoubleInput extends T.TempNode {
  constructor() {
    super("float");
  }
  setup() {
    return S.property("float", "base").mul(2);
  }
}

it("evaluates a shared temporary once and reuses it in both operands", () => {
  withObservedMethods({ TempNode: "hasDependencies isCacheable" }, () => {
    for (const repeated of [false, true]) {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      let input;
      try {
        input = new DoubleInput();
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining("deprecated"),
        );
      } finally {
        warn.mockRestore();
      }
      const flow = fragmentBuilder().flowStagesNode(
        repeated ? input.add(input) : input,
      );
      if (repeated) {
        expect(compact(flow.code)).toBe("floatnodeConst0=(base*2.0);");
        expect(compact(flow.result)).toBe("(nodeConst0+nodeConst0)");
      } else {
        expect(compact(flow.code)).toBe("");
        expect(compact(flow.result)).toBe("(base*2.0)");
      }

      const b = new ShaderGraphBuilder("screen");
      const doubled = Native.fromExpression(b.uniform("base", "float")).mul(2);
      const value = repeated ? doubled.add(doubled) : doubled;
      b.output.color = Native.vec4(value, 0, 0, 1).build(b);
      const graph = b.graph();
      const { fragment } = emitShaderGraphGlsl(graph);
      const products = graph.nodes.filter((node) => node.op === "multiply");
      expect(products).toHaveLength(1);
      const product = "n" + graph.nodes.indexOf(products[0]);
      expect(fragment.match(/\*/g)).toHaveLength(1);
      if (repeated)
        expect(compact(fragment)).toContain(product + "+" + product);
      expect(evaluateScreenGraph(graph, { uniforms: { base: 3 } })).toEqual([
        repeated ? 12 : 6,
        0,
        0,
        1,
      ]);
    }
  });
});

it("preserves the result of a local whether r187 inlines it or declares it on write", () => {
  withObservedMethods({ VarNode: "setAssignable getAssignable" }, () => {
    for (const assignable of [false, true])
      for (const write of [false, true]) {
        const expression = S.Fn(() => {
          const local = S.property("float", "base")
            .add(2)
            .toVar("subtotal")
            .setAssignable(assignable);
          expect(local.getAssignable()).toBe(assignable);
          if (write) local.mulAssign(3);
          return local.add(1);
        })();
        const flow = fragmentBuilder().flowStagesNode(expression);
        if (assignable && !write) {
          expect(compact(flow.code)).toBe("");
          expect(compact(flow.result)).toBe("((base+2.0)+1.0)");
        } else {
          const initial = (assignable ? "float" : "") + "subtotal=(base+2.0);";
          expect(compact(flow.code)).toBe(
            initial + (write ? "subtotal=(subtotal*3.0);" : ""),
          );
          expect(compact(flow.result)).toBe("(subtotal+1.0)");
        }

        const b = new ShaderGraphBuilder("screen");
        const initial = Native.fromExpression(b.uniform("base", "float")).add(
          2,
        );
        const local = assignable && !write ? initial : initial.toVar();
        if (write) local.mulAssign(3);
        b.output.color = Native.vec4(local.add(1), 0, 0, 1).build(b);
        const graph = b.graph();
        expect(
          graph.nodes
            .filter((node) => node.kind === "binary")
            .map((node) => node.op),
        ).toEqual(write ? ["add", "multiply", "add"] : ["add", "add"]);
        expect(evaluateScreenGraph(graph, { uniforms: { base: 4 } })).toEqual([
          write ? 19 : 7,
          0,
          0,
          1,
        ]);
      }
  });
});

it("distinguishes name and interpolation changes in shader cache identity", () => {
  withObservedMethods({ PropertyNode: "customCacheKey" }, () => {
    // Compare equality of cache entries. The native WebGL cache keys the
    // emitted stage sources, while r187 hashes property declarations.
    const keys = [];
    for (const [name, varying] of [
      ["gain", false],
      ["gain", false],
      ["scale", false],
      ["gain", true],
    ]) {
      const ref = varying
        ? S.varyingProperty("float", name)
        : S.property("float", name);
      const builder = fragmentBuilder();
      expect(builder.flowStagesNode(ref).result).toBe(name);
      expect(builder.getVaryings("fragment").includes("in float " + name)).toBe(
        varying,
      );
      const b = new ShaderGraphBuilder("surface");
      const input = b.uniform(name, "float");
      b.output.color = b.vec4(varying ? b.interpolate(input) : input, 0, 0, 1);
      const { vertex, fragment } = emitShaderGraphGlsl(b.graph());
      expect(fragment.includes("= v_value0;")).toBe(varying);
      expect(varying ? vertex : fragment).toContain(
        "uniform float u_" + name + ";",
      );
      keys.push({
        ref: ref.getCacheKey(),
        native: [vertex, fragment].join("\u0000"),
      });
    }
    expect(new Set(keys.map((key) => key.ref)).size).toBe(3);
    for (const a of keys)
      for (const b of keys) expect(a.native === b.native).toBe(a.ref === b.ref);
  });
});

it("forwards array element and structure member types through r187 stack outputs", () => {
  withObservedMethods({ StackNode: "getElementType getMemberType" }, () => {
    const fields = { color: "vec3", alpha: "float" };
    const Pixel = S.struct(fields, "Pixel");
    const pixel = S.stack(),
      offsets = S.stack();
    pixel.outputNode = Pixel({ color: S.vec3(1, 0, 0), alpha: S.float(0.25) });
    offsets.outputNode = S.array([S.float(0.125), S.float(0.5)]);
    const builder = fragmentBuilder();
    const color = pixel.get("color"),
      alpha = pixel.get("alpha"),
      offset = S.element(offsets, S.uint(1));

    const b = new ShaderGraphBuilder("screen");
    const record = Native.struct(fields)({
      color: Native.vec3(1, 0, 0),
      alpha: 0.25,
    });
    const components = [
      record.get("color"),
      record.get("alpha"),
      Native.array([0.125, 0.5]).element(1),
    ];
    expect(components.map((value) => b.typeOf(value.build(b)))).toEqual(
      [color, alpha, offset].map((value) => value.getNodeType(builder)),
    );
    const flow = builder.flowStagesNode(S.vec4(color, offset.add(alpha)));
    expect(compact(flow.code)).toContain("Pixel(vec3(1.0,0.0,0.0),0.25)");
    expect(compact(flow.result)).toBe(
      "vec4(nodeVar0.color,(float[2](0.125,0.5)[1u]+nodeVar0.alpha))",
    );
    b.output.color = Native.vec4(
      components[0],
      components[2].add(components[1]),
    ).build(b);
    expect(evaluateScreenGraph(b.graph(), {})).toEqual([1, 0, 0, 0.75]);
  });
});
