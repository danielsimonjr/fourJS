import { expect, it } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Native from "../src/compat/tsl.js";

const compact = (source) => source.replace(/\s+/g, "");
const rgba = [0.01, 0.2, 0.75, 0.45];
const cases = {
  rand: ["vec2", [0.25, 0.125]],
  transformNormal: ["vec3", [1, 2, 3]],
  workingToColorSpace: ["vec4", rgba, "srgb"],
  colorSpaceToWorking: ["vec4", rgba, "srgb"],
  toneMapping: ["vec4", rgba, T.ReinhardToneMapping, 1.25],
  renderOutput: ["vec4", rgba, T.NoToneMapping, T.LinearSRGBColorSpace],
  toVar: ["float", 0.375],
  toConst: ["float", 0.375],
  debug: ["float", 0.375],
  toVertexStage: ["vec2", [0.25, 0.75]],
  toVarying: ["vec2", [0.25, 0.75]],
  element: ["vec3", [1, 2, 3], 1],
};

it("matches r187 display operations and assignment casts on typed locals", () => {
  withObservedMethods(
    {
      ColorSpaceNode: "resolveColorSpace setup",
      DebugNode: "analyze generate generateNodeType setup",
      NodeBuilder: "generateLetStatement",
      RenderOutputNode: "getToneMapping setToneMapping setup",
      ToneMappingNode: "customCacheKey getToneMapping setToneMapping setup",
    },
    () => {
      const renderer = new T.WebGPURenderer({
        canvas: { width: 10, height: 10, style: {} },
      });
      renderer.hasFeature = () => false;
      const mesh = new T.Mesh(
        new T.BoxGeometry(),
        new T.MeshBasicNodeMaterial(),
      );
      try {
        for (const [op, [type, input, ...args]] of Object.entries(cases))
          for (const assign of [false, true]) {
            const key = op + (assign ? "Assign" : "");
            const builder = new T.GLSLNodeBuilder(mesh, renderer);
            builder.setShaderStage("fragment");
            const varying = op === "toVertexStage" || op === "toVarying";
            const b = new ShaderGraphBuilder(varying ? "surface" : "screen");
            const x = Native.fromExpression(b.uniform("x", type)).toVar();
            const ref = S.property(type, "x");
            const theirs = [],
              ours = [];
            const current = S.getCurrentStack(),
              stack = S.stack();
            S.setCurrentStack(stack);
            let node;
            try {
              const params =
                op === "debug"
                  ? [(stage, term) => theirs.push([stage, term])]
                  : op === "transformNormal"
                    ? [S.property("mat3", "m")]
                    : args;
              node = ref[key](...params);
            } finally {
              S.setCurrentStack(current);
            }
            if (!assign && op === "toneMapping") {
              const hash = node.customCacheKey();
              expect(
                node.setToneMapping(T.LinearToneMapping).customCacheKey(),
              ).not.toBe(hash);
              expect(
                node.setToneMapping(T.ReinhardToneMapping).getToneMapping(),
              ).toBe(args[0]);
            }
            if (!assign && op === "renderOutput")
              expect(
                node.setToneMapping(T.NoToneMapping).getToneMapping(),
              ).toBe(args[0]);
            const flow = builder.flowStagesNode(assign ? stack : node);
            const term = compact(assign ? flow.code : flow.result);
            const definitions = compact(builder.getCodes("fragment"));
            const params =
              op === "debug"
                ? [(stage, term) => ours.push([stage, term])]
                : op === "transformNormal"
                  ? [Native.fromExpression(b.uniform("m", "mat3"))]
                  : args;
            const result = x[key](...params);
            if (assign) {
              expect(result).toBe(x);
              expect(node).toBe(ref);
              expect(term).toContain("x=");
            }
            const value = result.build(b);
            // r187 declares ToneMappingNode as vec3 but its setup and generated
            // expression both return vec4, carrying the original alpha.
            const output =
              op === "toneMapping" && !assign ? node.setup(builder) : node;
            expect(b.typeOf(value), key).toBe(output.getNodeType(builder));
            b.output.color = Native.vec4(result).build(b);
            const graph = b.graph();
            const { vertex, fragment } = emitShaderGraphGlsl(graph);
            if (varying) {
              expect(term).toContain("nodeVarying0");
              expect(vertex).toContain("v_value0 =");
              expect(fragment).toContain("= v_value0;");
              continue;
            }
            if (op === "transformNormal") {
              expect(term).toContain("normalize((transpose(inverse(m))*x))");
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
              expect(definitions).toContain(
                "fract((sin(mod(dot(uv,vec2(12.9898,78.233)),3.141592653589793))*43758.5453))",
              );
              const v =
                Math.sin((input[0] * 12.9898 + input[1] * 78.233) % Math.PI) *
                43758.5453;
              const r = v - Math.floor(v);
              expect(out).toEqual(assign ? [r, r, 0, 1] : [r, r, r, r]);
            } else if (
              op === "workingToColorSpace" ||
              op === "colorSpaceToWorking"
            ) {
              const encode = op === "workingToColorSpace";
              expect(definitions).toContain(encode ? "0.0031308" : "0.04045");
              expect(term).toContain("x.xyz),x.w)");
              const color = new T.Color(...rgba);
              const expected = encode
                ? color.convertLinearToSRGB()
                : color.convertSRGBToLinear();
              expected
                .toArray()
                .forEach((v, i) => expect(out[i]).toBeCloseTo(v, 5));
              expect(out[3]).toBe(input[3]);
            } else if (op === "toneMapping") {
              expect(term).toContain("x.xyz,1.25),x.w)");
              expect(definitions).toContain(
                "nodeConst0/(nodeConst0+vec3(1.0))",
              );
              expect(out).toEqual(
                input.map((v, i) =>
                  i === 3 ? v : (v * 1.25) / (v * 1.25 + 1),
                ),
              );
            } else if (op === "renderOutput") {
              expect(term).toContain("clamp(x.w,0.0,1.0)");
              expect(definitions).toContain("color.xyz/vec3(color.w)");
              expect(definitions).toContain("color.xyz*vec3(color.w)");
              out.forEach((v, i) => expect(v).toBeCloseTo(input[i], 6));
              expect(
                evaluateScreenGraph(graph, { uniforms: { x: [1, 1, 1, -1] } }),
              ).toEqual([0, 0, 0, 0]);
            } else if (op === "element") {
              expect(term).toContain("x[1u]");
              expect(out).toEqual(assign ? [2, 2, 2, 1] : [2, 2, 2, 2]);
            } else {
              if (op === "debug") {
                expect(theirs).toEqual([[builder, "x"]]);
                expect(ours).toEqual([[b, "n0"]]);
              } else if (assign)
                expect(term).toMatch(/(node(?:Var|Const)0)=x;x=\1;/);
              expect(out).toEqual([input, input, input, input]);
            }
          }
      } finally {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  );
});

it("uses explicit display defaults and rejects unrepresentable modes and input shapes", () => {
  const b = new ShaderGraphBuilder("screen");
  const input = Native.vec4(0.25, 0.25, 0.25, 1);
  expect(b.typeOf(input.renderOutput().build(b))).toBe("vec4");
  expect(b.typeOf(input.toneMapping(T.LinearToneMapping).build(b))).toBe(
    "vec4",
  );
  expect(() => input.toneMapping(T.CustomToneMapping)).toThrow(/tone/);
  expect(() => input.workingToColorSpace("unknown")).toThrow(/color/);
  expect(() => Native.float().element(1).build(b)).toThrow(/vector/);
  expect(() => input.toVarAssign()).toThrow(/toVar/);
});
