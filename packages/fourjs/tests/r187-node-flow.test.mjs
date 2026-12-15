import { expect, it } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
import {
  ShaderGraphBuilder,
  shaderFn,
  shaderGetCurrentStack,
  shaderIf,
  shaderSwitch,
} from "@fourjs/materials";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import * as Native from "../src/compat/tsl.js";

it("preserves typed struct members and array indexing from an r187 kernel", () => {
  withObservedMethods(
    {
      ArrayElementNode: "getMemberType",
      ArrayNode:
        "generate generateNodeType getArrayCount getElementType getMemberType",
      IndexNode: "generate isCacheable",
      MemberNode: "generate generateNodeType hasMember isCacheable",
      Node: "get toArray",
      NodeBuilder: "generateArray generateStruct getStructTypeFromNode",
      StructNode: "generate generateNodeType getMemberType isCacheable",
      StructTypeNode: "generateNodeType getMemberType setup",
      VarNode: "getElementType getMemberType",
    },
    () => {
      const renderer = new T.WebGPURenderer({
        canvas: { width: 32, height: 32, style: {} },
      });
      renderer.hasFeature = (name) => name === "subgroups";
      renderer._bindings = { getSharedBindGroup: (g) => g };
      const words = new T.StorageBufferNode(
        new T.StorageBufferAttribute(new Float32Array(8 * 4), 4),
        "vec4",
        8,
      ).setName("words");
      const Pixel = S.struct({ color: "vec3", alpha: "float" }, "Pixel");
      const kernel = S.Fn(() => {
        const red = Pixel({ color: S.vec3(1, 0, 0), alpha: S.float(0.25) });
        const blue = Pixel({ color: S.vec3(0, 0, 1), alpha: S.float(0.75) });
        const table = S.array([red, blue]).toVar("table");
        const value = table.element(S.localId.x.mod(2));
        const color = value.get("color");
        const alpha = value.get("alpha");
        const factors = S.float(0.125).toArray(8).toVar("factors");
        words
          .element(S.localId.x)
          .assign(S.vec4(color, alpha.add(factors.element(S.localId.x))));
      })().compute(8, [8]);
      const b = new T.WGSLNodeBuilder(kernel, renderer);
      b.compute = kernel;
      b.build();

      const wgsl = b.computeShader.replace(/\s+/g, "");
      expect(wgsl).toContain("structPixel{color:vec3<f32>,alpha:f32}");
      expect(wgsl).toContain("Pixel(vec3<f32>(1.0,0.0,0.0),0.25)");
      expect(wgsl).toContain("Pixel(vec3<f32>(0.0,0.0,1.0),0.75)");
      expect(wgsl).toContain("table=array<Pixel,2>(nodeVar0,nodeVar1)");
      expect(wgsl).toContain(
        "factors=array<f32,8>(" + Array(8).fill("0.125").join(",") + ")",
      );
      expect(wgsl).toContain(
        "vec4<f32>(table[(localId.x%2u)].color,(table[(localId.x%2u)].alpha+factors[localId.x]))",
      );

      // Screen graphs lower record fields to typed tables. Supply the same
      // indices as the kernel and evaluate all eight lanes on the CPU.
      const pixel = Native.struct({ color: "vec3", alpha: "float" });
      const first = pixel({ color: Native.vec3(1, 0, 0), alpha: 0.25 });
      const second = pixel({ color: Native.vec3(0, 0, 1), alpha: 0.75 });
      const uv = Native.uv();
      const field = (name) =>
        Native.array([first.get(name), second.get(name)]).element(uv.x);
      const factor = Native.float(0.125).toVar();
      const array = factor.toArray(8);
      factor.assign(0.5);
      expect(array.getArrayCount()).toBe(8);
      const graph = new ShaderGraphBuilder("screen");
      graph.output.color = Native.vec4(
        field("color"),
        field("alpha").add(array.element(uv.y)),
      ).build(graph);
      for (let lane = 0; lane < 8; lane++)
        expect(
          evaluateScreenGraph(graph.graph(), { uv: [lane % 2, lane] }),
        ).toEqual(lane % 2 ? [0, 0, 1, 0.875] : [1, 0, 0, 0.375]);
    },
  );
});

it("rejects inconsistent member and array initializers", () => {
  const pixel = Native.struct({ color: "vec3", alpha: "float" });
  const b = new ShaderGraphBuilder("screen");
  expect(() => pixel({ alpha: 1 })).toThrow(/number/);
  expect(() => pixel({ alpha: 1, x: 1 })).toThrow(/color/);
  expect(() => pixel({ alpha: 1, color: 1 }).get("color").build(b)).toThrow(
    /vec3/,
  );
  expect(() => Native.array([])).toThrow(/length/);
  expect(() => Native.float().toArray(0.25)).toThrow(/length/);
  expect(() => Native.float().toArray(Number.MAX_SAFE_INTEGER)).toThrow(
    /length/,
  );
});

it("authors each r187 If, ElseIf and Else branch once, with first-match priority", () => {
  withObservedMethods({ StackNode: "Case Default Else ElseIf Switch" }, () => {
    const b = new T.NodeBuilder(
      null,
      { debug: { diagnostics: {} }, coordinateSystem: T.WebGLCoordinateSystem },
      null,
    );
    b.setShaderStage("fragment");
    const events = [];
    for (const useSwitch of [false, true]) {
      const y = S.Fn(() => {
        const key = S.property("float", "key");
        const out = S.float(0).toVar("outputValue");
        if (!useSwitch)
          S.If(key.greaterThan(2), () => {
            events.push("a");
            out.assign(11);
          })
            .ElseIf(key.greaterThan(1), () => {
              events.push("b");
              out.assign(7);
            })
            .Else(() => {
              events.push("c");
              out.assign(5);
            });
        else
          S.Switch(key)
            .Case(1, 2, () => {
              out.addAssign(3);
            })
            .Case(3, () => {
              out.addAssign(4);
            })
            .Default(() => {
              out.addAssign(6);
            });
        return out;
      })();

      const code = b.flowStagesNode(y).code.replace(/\s+/g, "");
      const values = Array.from(
        code.matchAll(/outputValue=(?:\(outputValue\+)?(\d+)\.0\)?;/g),
        (m) => Number(m[1]),
      ).slice(1);
      expect(values).toEqual(useSwitch ? [3, 4, 6] : [11, 7, 5]);
      expect(code).toContain(
        useSwitch ? "((key==1.0)||(key==2.0))" : "(key>2.0)",
      );
      expect(code).toContain(useSwitch ? "(key==3.0)" : "(key>1.0)");
      expect(events).toEqual(["a", "b", "c"]);
      const graph = new ShaderGraphBuilder("screen");
      const actual = [];
      const pick = shaderFn(graph, () => {
        const key = graph.uniform("key", "float");
        if (useSwitch)
          return shaderSwitch(key)
            .case(1, 2, () => 3)
            .case(3, () => 4)
            .defaultValue(() => 6);
        return shaderIf(key.compare(">", 2), () => {
          actual.push("a");
          return 11;
        })
          .elseIf(key.compare(">", 1), () => {
            actual.push("b");
            return 7;
          })
          .elseValue(() => {
            actual.push("c");
            return 5;
          });
      });
      if (!useSwitch) expect(actual).toEqual(events);
      graph.output.color = graph.vec4(pick, 0, 0, 1);
      for (const key of [0, 1, 2, 3, 4]) {
        const expected = useSwitch
          ? key === 1 || key === 2
            ? 0
            : key === 3
              ? 1
              : 2
          : key > 2
            ? 0
            : key > 1
              ? 1
              : 2;
        expect(
          evaluateScreenGraph(graph.graph(), { uniforms: { key } })[0],
        ).toBe(values[expected]);
      }
    }
  });
});

it("restores an outer authoring stack even when a nested body throws", () => {
  const b = new ShaderGraphBuilder("screen");
  shaderFn(b, (outer) => {
    expect(() =>
      shaderFn(b, () => {
        throw Error("inner");
      }),
    ).toThrow(/inner/);
    expect(shaderGetCurrentStack()).toBe(outer);
    const previous = shaderFn(b, () => 3);
    expect(shaderGetCurrentStack()).toBe(outer);
    const branch = shaderIf(1, () => previous);
    const calls = [];
    branch.recordThen(() => calls.push("recorded"));
    expect(calls).toEqual(["recorded"]);
    return branch.elseValue(() => 4);
  });
  expect(shaderGetCurrentStack()).toBeNull();
});
