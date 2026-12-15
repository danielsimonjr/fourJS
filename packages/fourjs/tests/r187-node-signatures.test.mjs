import { expect, it } from "vitest";
import * as T from "three/webgpu";
import * as S from "three/tsl";
import { ShaderGraphBuilder, ShaderFunction } from "@fourjs/materials";
import { WgpuTextureCache } from "@fourjs/render-webgpu";
import { parseThreeTextureResources } from "../src/three-texture.js";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";

function color(graph, value) {
  graph.output.color =
    graph.typeOf(value) === "float"
      ? graph.vec4(value, 0, 0, 1)
      : graph.vec4(value, 1);
}

function candidate(name, type, parameters = ["x"]) {
  const reference = S.Fn(([x, y]) => x.add(y ?? 1)).setLayout({
    name,
    type,
    inputs: parameters.map((name) => ({ name, type })),
  });
  const graph = new ShaderGraphBuilder("screen");
  const [x, y] = parameters.map((name) => graph.uniform(name, type));
  const result = x.add(y ?? 1);
  color(graph, result);
  const native = new ShaderFunction({
    name,
    parameters,
    graph: graph.graph(),
    result: result.nodeId,
  });
  return { reference, native };
}

it("matches r187 overload arity, exact matches and declaration order for equally ranked conversions", () => {
  withObservedMethods(
    {
      FunctionOverloadingNode:
        "getCandidateFn generateNodeType setup isCacheable",
    },
    () => {
      const renderer = new T.WebGPURenderer({
        canvas: { width: 1, height: 1, style: {} },
      });
      const pair = candidate("pair", "float", ["x", "y"]);
      const scalar = candidate("incFloat", "float");
      const vector = candidate("incVector", "vec3");
      for (const [type, input, first, second, match, argument, expected] of [
        ["float", 2, vector, scalar, scalar, "x", [3, 0, 0, 1]],
        ["vec3", [2, 3, 4], scalar, vector, vector, "x", [3, 4, 5, 1]],
        ["vec2", [2, 3], scalar, vector, scalar, "x.x", [3, 0, 0, 1]],
        ["vec2", [2, 3], vector, scalar, vector, "vec3(x,0.0)", [3, 4, 1, 1]],
      ]) {
        const candidates = [pair, first, second];
        const builder = new T.GLSLNodeBuilder(null, renderer);
        builder.setShaderStage("fragment");
        const call = new T.FunctionOverloadingNode(
          candidates.map((c) => c.reference),
          S.property(type, "x"),
        );
        expect(call.isCacheable(builder)).toBe(false);
        expect(call.getCandidateFn(builder)).toBe(match.reference);
        const caller = new ShaderGraphBuilder("screen");
        const overload = ShaderFunction.overload(
          ...candidates.map((c) => c.native),
        );
        const value = overload(caller, caller.uniform("x", type));
        expect(caller.typeOf(value)).toBe(call.getNodeType(builder));
        expect(builder.flowStagesNode(call).result.replace(/\s+/g, "")).toBe(
          match.native.definition.name + "(" + argument + ")",
        );
        expect(builder.getCodes("fragment").replace(/\s+/g, "")).toContain(
          match === scalar ? "return(x+1.0);" : "return(x+vec3(1.0));",
        );
        color(caller, value);
        expect(
          evaluateScreenGraph(caller.graph(), { uniforms: { x: input } }),
        ).toEqual(expected);
      }
    },
  );
});

it("matches r187 texture filtering across magnification, minification and mip-level interpolation", () => {
  withObservedMethods({ NodeBuilder: "isFilteredTexture" }, () => {
    const builder = new T.NodeBuilder(null, null, null);
    for (const magFilter of [T.NearestFilter, T.LinearFilter]) {
      for (const minFilter of [
        T.NearestFilter,
        T.LinearFilter,
        T.NearestMipmapNearestFilter,
        T.LinearMipmapNearestFilter,
        T.NearestMipmapLinearFilter,
        T.LinearMipmapLinearFilter,
      ]) {
        const source = new T.DataTexture(new Uint8Array(64), 4, 4);
        source.magFilter = magFilter;
        source.minFilter = minFilter;
        source.generateMipmaps = true;
        const meta = { textures: {}, images: {} };
        const imported = parseThreeTextureResources({
          textures: [source.toJSON(meta)],
          images: Object.values(meta.images),
        });
        const gpu = createRecordingGpu();
        const cache = new WgpuTextureCache(gpu.device);
        try {
          expect(
            cache.acquireResource(imported.resolveTexture(source.uuid)),
          ).toBeTruthy();
          const sampler = gpu
            .callsOf("device.createSampler")
            .map((call) => call.args[0])
            .find((descriptor) =>
              descriptor.label.startsWith("fourJS:sampler:"),
            );
          const filters = [
            sampler.magFilter,
            sampler.minFilter,
            sampler.mipmapFilter,
          ];
          expect(filters.includes("linear")).toBe(
            builder.isFilteredTexture(source),
          );
        } finally {
          cache.dispose();
          imported.dispose();
          source.dispose();
        }
      }
    }
  });
});
