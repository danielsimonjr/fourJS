import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Native from "../src/compat/tsl.js";

const compact = (source) => source.replace(/\s+/g, "");

it("evaluates a shared temporary once and reuses it in both operands", () => {
  for (const repeated of [false, true]) {
    // An r187 TempNode that returns base * 2 writes it once when it is added to
    // itself: `float nodeConst0 = ( base * 2.0 );`, then
    // `( nodeConst0 + nodeConst0 )`. A single use is inlined.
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
    if (repeated) expect(compact(fragment)).toContain(product + "+" + product);
    expect(evaluateScreenGraph(graph, { uniforms: { base: 3 } })).toEqual([
      repeated ? 12 : 6,
      0,
      0,
      1,
    ]);
  }
});

it("preserves the result of a local whether r187 inlines it or declares it on write", () => {
  for (const assignable of [false, true])
    for (const write of [false, true]) {
      // For (base + 2).toVar("subtotal") r187 inlines `( ( base + 2.0 ) + 1.0 )`
      // when the local is assignable and never written. In the other cases it
      // emits `subtotal = ( base + 2.0 );`, then `subtotal = ( subtotal * 3.0 );`
      // for a write, and returns `( subtotal + 1.0 )`.
      const b = new ShaderGraphBuilder("screen");
      const initial = Native.fromExpression(b.uniform("base", "float")).add(2);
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

it("distinguishes name and interpolation changes in shader cache identity", () => {
  // Compare equality of cache entries. The native WebGL cache keys the
  // emitted stage sources, while r187 hashes property declarations: its keys
  // for these four are equal only where `ref` is.
  const keys = [];
  for (const [name, varying, ref] of [
    ["gain", false, 0],
    ["gain", false, 0],
    ["scale", false, 1],
    ["gain", true, 2],
  ]) {
    const b = new ShaderGraphBuilder("surface");
    const input = b.uniform(name, "float");
    b.output.color = b.vec4(varying ? b.interpolate(input) : input, 0, 0, 1);
    const { vertex, fragment } = emitShaderGraphGlsl(b.graph());
    expect(fragment.includes("= v_value0;")).toBe(varying);
    expect(varying ? vertex : fragment).toContain(
      "uniform float u_" + name + ";",
    );
    keys.push({
      ref,
      native: [vertex, fragment].join("\u0000"),
    });
  }
  for (const a of keys)
    for (const b of keys) expect(a.native === b.native).toBe(a.ref === b.ref);
});

it("forwards array element and structure member types through r187 stack outputs", () => {
  const fields = { color: "vec3", alpha: "float" };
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
  // The types and values r187 reports for members and elements of two stacks,
  // `vec4( Pixel.color, ( offsets[ 1u ] + Pixel.alpha ) )`.
  expect(components.map((value) => b.typeOf(value.build(b)))).toEqual([
    "vec3",
    "float",
    "float",
  ]);
  b.output.color = Native.vec4(
    components[0],
    components[2].add(components[1]),
  ).build(b);
  expect(evaluateScreenGraph(b.graph(), {})).toEqual([1, 0, 0, 0.75]);
});
