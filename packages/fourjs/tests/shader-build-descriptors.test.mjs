import { expect, it } from "vitest";
import {
  analyzeShaderGraph,
  NodeMaterialBuilder,
  ShaderFunction,
  ShaderGraphBuilder,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";

function shaderFunction() {
  const b = new ShaderGraphBuilder();
  const gain = b.uniform("gain", "float");
  const coord = b.uniform("coord", "vec2");
  const mask = b.integer("uint", 0);
  const masked = mask.bitAnd(b.integer("uint", 1));
  const result = coord
    .swizzle("x")
    .multiply(gain)
    .add(b.packed("uintToFloat", masked));
  b.output.color = b.vec4(result, result, result, 1);
  return new ShaderFunction({
    name: "shade",
    graph: b.graph(),
    parameters: ["coord", "gain", "mask"],
    integerParameters: { mask: mask.nodeId },
    result: result.nodeId,
  });
}

for (const language of ["GLSL", "WGSL"]) {
  it(`reflects r187 function inputs and emits typed attributes, varyings, uniforms and locals in ${language}`, () => {
    const gl = language === "GLSL";
    const fn = shaderFunction();
    // three r187 parses the same inputs and result type from the GLSL declaration
    // "float shade(vec2 coord, float gain, uint mask)" and from its WGSL form
    // "fn shade(coord: vec2<f32>, gain: f32, mask: u32) -> f32".
    expect(fn.inputs).toEqual([
      { name: "coord", type: "vec2" },
      { name: "gain", type: "float" },
      { name: "mask", type: "uint" },
    ]);
    expect(fn.resultType).toBe("float");

    const builder = new NodeMaterialBuilder();
    const field = builder.customAttribute("coord", "vec2");
    const vertex = builder.meshIndex("vertex");
    const varying = builder.interpolate(field);
    const gain = builder.uniform("gain", "float");
    const scalar = fn.call(builder, varying, gain, vertex);
    const mutable = builder.variable(scalar);
    const first = mutable.value;
    mutable.assign(first.add(gain));
    builder.output.color = builder.vec4(
      varying.swizzle("x"),
      first,
      mutable.value,
      1,
    );
    const material = builder.build();
    try {
      const graph = material.graph;
      const analysis = analyzeShaderGraph(graph);
      const emitted = gl
        ? emitShaderGraphGlsl(graph)
        : emitShaderGraphWgsl(graph);
      const vs = gl ? emitted.vertex : emitted.code,
        fs = gl ? emitted.fragment : emitted.code;
      // Names and types follow the r187 NodeAttribute, NodeUniform, NodeVarying
      // and NodeVar descriptors for the same values.
      expect(analysis.reflection.customAttributes).toEqual([
        { name: "coord", type: "vec2", rate: "vertex" },
      ]);
      expect(vs).toContain(
        gl ? "in vec2 a_named_coord;" : "attr_vertex_coord : vec2<f32>",
      );

      expect(emitted.uniforms).toEqual([{ name: "gain", type: "float" }]);
      expect(fs).toContain(gl ? "uniform float u_gain;" : "node.u[0].x");
      for (const value of [0.25, 0.75]) {
        material.setUniform("gain", value);
        expect(material.getUniform("gain")[0]).toBe(value);
      }

      expect(analysis.varyingSources).toEqual([field.nodeId, vertex.nodeId]);
      expect(
        analysis.varyingSources.map((id) => analysis.nodeTypes[id]),
      ).toEqual(["vec2", "uint"]);
      expect(fs).toContain(
        gl
          ? `in vec2 v_value${field.nodeId};`
          : `v_value${field.nodeId} : vec2<f32>`,
      );
      expect(fs).toContain(
        gl
          ? `flat in uint v_value${vertex.nodeId};`
          : `@interpolate(flat) v_value${vertex.nodeId} : u32`,
      );

      expect(analysis.nodeTypes[first.nodeId]).toBe("float");
      expect(analysis.nodeTypes[mutable.value.nodeId]).toBe("float");
      expect(fs).toContain(
        gl ? `float n${first.nodeId} =` : `let n${first.nodeId} : f32 =`,
      );
      expect(fs).toContain(
        gl
          ? `float n${mutable.value.nodeId} =`
          : `let n${mutable.value.nodeId} : f32 =`,
      );
      expect(fs).toContain(`n${first.nodeId} + n${gain.nodeId}`);
    } finally {
      material.dispose();
    }
  });
}
