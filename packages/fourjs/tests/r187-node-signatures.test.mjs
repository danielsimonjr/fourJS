import { expect, it } from "vitest";
import { ShaderGraphBuilder, ShaderFunction } from "@fourjs/materials";
import { WgpuTextureCache } from "@fourjs/render-webgpu";
import { parseThreeTextureResources } from "../src/three-texture.js";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function color(graph, value) {
  graph.output.color =
    graph.typeOf(value) === "float"
      ? graph.vec4(value, 0, 0, 1)
      : graph.vec4(value, 1);
}

function candidate(name, type, parameters = ["x"]) {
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
  return { native };
}

it("matches r187 overload arity, exact matches and declaration order for equally ranked conversions", () => {
  const pair = candidate("pair", "float", ["x", "y"]);
  const scalar = candidate("incFloat", "float");
  const vector = candidate("incVector", "vec3");
  for (const [type, input, first, second, match, expected] of [
    ["float", 2, vector, scalar, scalar, [3, 0, 0, 1]],
    ["vec3", [2, 3, 4], scalar, vector, vector, [3, 4, 5, 1]],
    ["vec2", [2, 3], scalar, vector, scalar, [3, 0, 0, 1]],
    ["vec2", [2, 3], vector, scalar, vector, [3, 4, 1, 1]],
  ]) {
    const candidates = [pair, first, second];
    // `match` is the candidate r187 FunctionOverloadingNode calls.
    const caller = new ShaderGraphBuilder("screen");
    const overload = ShaderFunction.overload(
      ...candidates.map((c) => c.native),
    );
    const value = overload(caller, caller.uniform("x", type));
    expect(caller.typeOf(value)).toBe(match === scalar ? "float" : "vec3");
    color(caller, value);
    expect(
      evaluateScreenGraph(caller.graph(), { uniforms: { x: input } }),
    ).toEqual(expected);
  }
});

it("matches r187 texture filtering across magnification, minification and mip-level interpolation", () => {
  for (const magFilter of ["NearestFilter", "LinearFilter"]) {
    for (const minFilter of [
      "NearestFilter",
      "LinearFilter",
      "NearestMipmapNearestFilter",
      "LinearMipmapNearestFilter",
      "NearestMipmapLinearFilter",
      "LinearMipmapLinearFilter",
    ]) {
      const { uuid, textures, images, filtered } = reference(
        `${magFilter} ${minFilter}`,
      );
      const imported = parseThreeTextureResources({
        textures,
        images,
      });
      const gpu = createRecordingGpu();
      const cache = new WgpuTextureCache(gpu.device);
      try {
        expect(
          cache.acquireResource(imported.resolveTexture(uuid)),
        ).toBeTruthy();
        const sampler = gpu
          .callsOf("device.createSampler")
          .map((call) => call.args[0])
          .find((descriptor) => descriptor.label.startsWith("fourJS:sampler:"));
        const filters = [
          sampler.magFilter,
          sampler.minFilter,
          sampler.mipmapFilter,
        ];
        expect(filters.includes("linear")).toBe(filtered);
      } finally {
        cache.dispose();
        imported.dispose();
      }
    }
  }
});
