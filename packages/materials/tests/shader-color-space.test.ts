import { ColorManagement } from "@fourjs/math";
import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderConvertColorSpace,
  shaderWorkingLuminanceCoefficients,
  shaderPremultiplyAlpha,
  shaderUnpremultiplyAlpha,
} from "../src/index.js";

it("resolves working color spaces at graph construction and preserves identity conversions", () => {
  const graph = new ShaderGraphBuilder("screen"),
    rgba = graph.uniform("color", "vec4"),
    management = new ColorManagement("display-p3-linear");
  expect(shaderConvertColorSpace(graph, rgba)).toBe(rgba);
  expect(
    shaderConvertColorSpace(graph, rgba, { source: "", target: "srgb" }),
  ).toBe(rgba);
  expect(
    shaderConvertColorSpace(graph, rgba, { source: "linear", target: "" }),
  ).toBe(rgba);
  expect(() =>
    shaderConvertColorSpace(graph, rgba, { source: "not-registered" }),
  ).toThrow(/Unknown RGB/);
  const toWorking = shaderConvertColorSpace(graph, rgba, {
    source: "srgb",
    management,
  });
  management.enabled = false;
  expect(
    shaderConvertColorSpace(graph, rgba, { source: "srgb", management }),
  ).toBe(rgba);
  graph.output.color = shaderPremultiplyAlpha(
    graph,
    shaderUnpremultiplyAlpha(graph, toWorking),
  );
  expect(graph.graph().nodes).toContainEqual(
    expect.objectContaining({ kind: "constant", type: "mat3" }),
  );
  expect(graph.typeOf(graph.output.color)).toBe("vec4");
});

it("snapshots the default, registered and reassigned working luminance weights", () => {
  const graph = new ShaderGraphBuilder("screen"),
    management = new ColorManagement("display-p3-linear");
  const defaultWeights = shaderWorkingLuminanceCoefficients(graph);
  const p3 = shaderWorkingLuminanceCoefficients(graph, management);
  management.define({
    custom: {
      ...management.getSpace("linear"),
      luminanceCoefficients: [0.25, 0.5, 0.25],
    },
  });
  management.workingColorSpace = "custom";
  const custom = shaderWorkingLuminanceCoefficients(graph, management);
  graph.output.color = graph.vec4(defaultWeights.add(p3).add(custom), 1);
  expect(
    graph
      .graph()
      .nodes.flatMap((node) =>
        node.kind === "constant" && node.type === "vec3" ? [node.value] : [],
      ),
  ).toEqual([
    [0.2126, 0.7152, 0.0722],
    [0.2289, 0.6917, 0.0793],
    [0.25, 0.5, 0.25],
  ]);
});
