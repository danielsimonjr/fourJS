import { ColorManagement } from "@fourjs/math";
import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderConvertColorSpace,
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
