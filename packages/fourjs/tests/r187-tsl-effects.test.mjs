import { expect, it } from "vitest";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Native from "../src/compat/tsl.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

// r187 tone mapping constants
const NoToneMapping = 0,
  LinearToneMapping = 1,
  ReinhardToneMapping = 2,
  CustomToneMapping = 5;

const rgba = [0.01, 0.2, 0.75, 0.45];
const cases = {
  rand: ["vec2", [0.25, 0.125]],
  transformNormal: ["vec3", [1, 2, 3]],
  workingToColorSpace: ["vec4", rgba, "srgb"],
  colorSpaceToWorking: ["vec4", rgba, "srgb"],
  toneMapping: ["vec4", rgba, ReinhardToneMapping, 1.25],
  renderOutput: ["vec4", rgba, NoToneMapping, "srgb-linear"],
  toVar: ["float", 0.375],
  toConst: ["float", 0.375],
  debug: ["float", 0.375],
  toVertexStage: ["vec2", [0.25, 0.75]],
  toVarying: ["vec2", [0.25, 0.75]],
  element: ["vec3", [1, 2, 3], 1],
};

it("matches r187 display operations and assignment casts on typed locals", () => {
  // r187 declares ToneMappingNode as vec3, but its setup and generated
  // expression return vec4 with the original alpha. The type is that vec4.
  const types = reference("result types");
  for (const [op, [type, input, ...args]] of Object.entries(cases))
    for (const assign of [false, true]) {
      const key = op + (assign ? "Assign" : "");
      const varying = op === "toVertexStage" || op === "toVarying";
      const b = new ShaderGraphBuilder(varying ? "surface" : "screen");
      const x = Native.fromExpression(b.uniform("x", type)).toVar();
      const ours = [];
      const params =
        op === "debug"
          ? [(stage, term) => ours.push([stage, term])]
          : op === "transformNormal"
            ? [Native.fromExpression(b.uniform("m", "mat3"))]
            : args;
      const result = x[key](...params);
      if (assign) expect(result).toBe(x);
      const value = result.build(b);
      expect(b.typeOf(value), key).toBe(types[key]);
      b.output.color = Native.vec4(result).build(b);
      const graph = b.graph();
      const { vertex, fragment } = emitShaderGraphGlsl(graph);
      if (varying) {
        expect(vertex).toContain("v_value0 =");
        expect(fragment).toContain("= v_value0;");
        continue;
      }
      if (op === "transformNormal") {
        // r187: normalize((transpose(inverse(m))*x))
        expect(graph.nodes.slice(2, 6).map((node) => node.op)).toEqual([
          "inverse",
          "transpose",
          "multiply",
          "normalize",
        ]);
        continue;
      }
      const out = evaluateScreenGraph(graph, { uniforms: { x: input } });
      if (op === "rand") {
        // r187: fract(sin(mod(dot(uv,vec2(12.9898,78.233)),PI))*43758.5453)
        const v =
          Math.sin((input[0] * 12.9898 + input[1] * 78.233) % Math.PI) *
          43758.5453;
        const r = v - Math.floor(v);
        expect(out).toEqual(assign ? [r, r, 0, 1] : [r, r, r, r]);
      } else if (op === "workingToColorSpace" || op === "colorSpaceToWorking") {
        reference(op).forEach((v, i) => expect(out[i]).toBeCloseTo(v, 5));
        expect(out[3]).toBe(input[3]);
      } else if (op === "toneMapping") {
        // r187 Reinhard: color * exposure / (color * exposure + 1)
        expect(out).toEqual(
          input.map((v, i) => (i === 3 ? v : (v * 1.25) / (v * 1.25 + 1))),
        );
      } else if (op === "renderOutput") {
        // r187 clamps alpha, then unpremultiplies and premultiplies the color.
        out.forEach((v, i) => expect(v).toBeCloseTo(input[i], 6));
        expect(
          evaluateScreenGraph(graph, { uniforms: { x: [1, 1, 1, -1] } }),
        ).toEqual([0, 0, 0, 0]);
      } else if (op === "element") {
        expect(out).toEqual(assign ? [2, 2, 2, 1] : [2, 2, 2, 2]);
      } else {
        if (op === "debug") expect(ours).toEqual([[b, "n0"]]);
        expect(out).toEqual([input, input, input, input]);
      }
    }
});

it("uses explicit display defaults and rejects unrepresentable modes and input shapes", () => {
  const b = new ShaderGraphBuilder("screen");
  const input = Native.vec4(0.25, 0.25, 0.25, 1);
  expect(b.typeOf(input.renderOutput().build(b))).toBe("vec4");
  expect(b.typeOf(input.toneMapping(LinearToneMapping).build(b))).toBe("vec4");
  expect(() => input.toneMapping(CustomToneMapping)).toThrow(/tone/);
  expect(() => input.workingToColorSpace("unknown")).toThrow(/color/);
  expect(() => Native.float().element(1).build(b)).toThrow(/vector/);
  expect(() => input.toVarAssign()).toThrow(/toVar/);
});
