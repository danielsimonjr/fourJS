import { expect, it } from "vitest";
import {
  createToonShaderMaterial,
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  ShaderFunction,
  analyzeShaderGraph,
} from "../src/index.js";

it("builds all four authored-light styles and binds their default and custom ink", () => {
  for (const style of ["rim", "bands", "hatching", "dotted"] as const) {
    const material = createToonShaderMaterial({ style });
    expect([...material.getUniform("lightDirection")]).toEqual([0, 0, 0]);
    expect(material.getUniform("baseColor")[0]).toBeCloseTo(
      style === "bands" ? 0.854992608 : 1,
    );
    if (style !== "rim")
      expect(material.getUniform("lineColor1")[0]).toBeCloseTo(
        style === "bands" ? 0.2158605 : 0,
      );
    expect(analyzeShaderGraph(material.graph).varyingSources.length).toBe(
      style === "rim" ? 2 : 1,
    );
    material.dispose();
  }
  const band = createToonShaderMaterial({
    style: "bands",
    baseColor: [0.1, 0.2, 0.3],
    lineColors: [
      [1, 0, 1],
      [0, 1, 0],
    ],
  });
  expect([...band.getUniform("lineColor1")]).toEqual([1, 0, 1]);
  expect([...band.getUniform("lineColor2")]).toEqual([0, 1, 0]);
  band.dispose();
  expect(() =>
    createToonShaderMaterial({ style: "unknown" as "bands" }),
  ).toThrow(RangeError);
});
it("keeps interpolated inputs in their vertex stage, including through reusable shader functions", () => {
  const f = new NodeMaterialBuilder(),
    source = f.attribute("normal").normalize(),
    surface = f.interpolate(source);
  f.output.color = f.vec4(surface, f.fragmentPixel().swizzle("x"));
  const fn = new ShaderFunction({
    name: "shade",
    graph: f.graph(),
    parameters: [],
  });
  const outer = new NodeMaterialBuilder();
  outer.output.color = fn.call(outer);
  const analysis = analyzeShaderGraph(outer.graph());
  const id = analysis.varyingSources[0];
  expect(analysis.colorReachable[id]).toBe(false);
  expect(analysis.offsetReachable[id]).toBe(true);
  for (const kind of ["pixel", "interpolate"]) {
    const screen = new ShaderGraphBuilder("screen");
    screen.output.color =
      kind === "pixel"
        ? screen.vec4(screen.fragmentPixel(), 0, 1)
        : screen.interpolate(screen.sampler("source"));
    expect(() => screen.graph()).toThrow(/surface/);
  }
  const b = new NodeMaterialBuilder();
  b.output.color = b
    .interpolate(b.modelMatrix())
    .multiply(b.constant([1, 1, 1, 1]));
  expect(() => b.graph()).toThrow(/scalar or vector/);
  const nested = new NodeMaterialBuilder();
  nested.output.color = nested.vec4(
    nested.interpolate(nested.interpolate(nested.attribute("normal"))),
    1,
  );
  expect(() => nested.graph()).toThrow(/fragment-stage/);
});
