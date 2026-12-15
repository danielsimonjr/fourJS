import { expect, it } from "vitest";
import {
  GLSLNodeBuilder,
  WGSLNodeBuilder,
  NodeVarying,
  InterpolationSamplingType,
  InterpolationSamplingMode,
} from "three/webgpu";
import { NodeMaterialBuilder, analyzeShaderGraph } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";

it("matches r187 flat and centroid declarations while sharing vertex work across modes", () => {
  const b = new NodeMaterialBuilder();
  const x = b.attribute("position").swizzle("x");
  const smooth = b.interpolate(x),
    flat = b.interpolate(x, "flat"),
    centroid = b.interpolate(x, "centroid");
  b.output.color = b.vec4(smooth, flat, centroid, b.interpolate(x, "centroid"));
  b.output.clipDistances = [x];
  const graph = b.graph(),
    analysis = analyzeShaderGraph(graph);
  expect(analysis.varyingSources).toEqual([x.nodeId]);
  expect(analysis.varyingFields).toHaveLength(3);
  const { vertex, fragment } = emitShaderGraphGlsl(graph);
  const { code } = emitShaderGraphWgsl(graph);
  const renderer = {
    backend: {},
    debug: { diagnostics: {} },
    hasFeature: () => false,
  };
  const gl = new GLSLNodeBuilder(null, renderer),
    gpu = new WGSLNodeBuilder(null, renderer);
  for (const { source, mode } of analysis.varyingFields) {
    const name = "v_value" + source + (mode ? "_" + mode : "");
    const [type, sampling] =
      mode === "centroid"
        ? [
            InterpolationSamplingType.PERSPECTIVE,
            InterpolationSamplingMode.CENTROID,
          ]
        : mode === "flat"
          ? [InterpolationSamplingType.FLAT, InterpolationSamplingMode.EITHER]
          : [null, null];
    for (const builder of [gl, gpu]) {
      const field = new NodeVarying(name, "float", type, sampling);
      field.needsInterpolation = true;
      builder.varyings.push(field);
    }
    expect(code).toContain("output." + name + " = n" + source + ";");
    expect(fragment).toContain(" = " + name + ";");
  }
  const normalize = (s) => s.replaceAll(/\s+/g, "");
  for (const [stage, src] of [
    ["vertex", vertex],
    ["fragment", fragment],
  ]) {
    const wgsl = gpu
      .getVaryings(stage)
      .split("\n")
      .filter((s) => s.includes("@location"));
    expect(wgsl).toHaveLength(3);
    for (const line of wgsl)
      expect(normalize(code)).toContain(normalize(line).replace(/,$/, ""));
    const declarations = gl
      .getVaryings(stage)
      .split("\n")
      .filter((s) => s.includes("v_value"));
    expect(declarations).toHaveLength(3);
    // GLSL ES defaults to smooth interpolation for floating-point varyings.
    for (const line of declarations)
      expect(normalize(src)).toContain(normalize(line.replace("smooth ", "")));
  }
  expect(code).toContain("@location(3) clip0");
  expect(code.match(/@interpolate\(perspective, centroid\)/g)).toHaveLength(1);
  expect(code.match(/@interpolate\(flat, either\)/g)).toHaveLength(1);
});

it("keeps the unqualified float and integer defaults distinct from explicitly selected flat sampling", () => {
  const b = new NodeMaterialBuilder();
  const index = b.meshIndex("vertex");
  const convert = (v) => b.packed("uintToFloat", v);
  b.output.color = b.vec4(
    convert(index),
    convert(b.interpolate(index)),
    convert(b.interpolate(index, "flat")),
    1,
  );
  const graph = b.graph();
  const { code } = emitShaderGraphWgsl(graph);
  const { fragment } = emitShaderGraphGlsl(graph);
  expect(code).toContain("@interpolate(flat) v_value0 : u32");
  expect(code).toContain("@interpolate(flat, either) v_value0_flat : u32");
  expect(fragment).toContain("flat in uint v_value0;");
  expect(fragment).toContain("flat in uint v_value0_flat;");
});
