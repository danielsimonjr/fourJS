import { expect, it } from "vitest";
import {
  analyzeShaderGraph,
  NodeMaterialBuilder,
  ShaderFunction,
  ShaderGraphBuilder,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import {
  GLSLNodeBuilder,
  NodeAttribute,
  NodeFunctionInput,
  NodeUniform,
  NodeVar,
  NodeVarying,
  WGSLNodeBuilder,
} from "three/webgpu";
import { attribute, uniform } from "three/tsl";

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
    const Reference = gl ? GLSLNodeBuilder : WGSLNodeBuilder;
    const reference = new Reference(null, {
      backend: {},
      debug: { diagnostics: {} },
      hasFeature: () => false,
    });
    const declaration = gl
      ? "float shade(vec2 coord, float gain, uint mask) { return coord.x * gain + float(mask & 1u); }"
      : "fn shade(coord: vec2<f32>, gain: f32, mask: u32) -> f32 { return coord.x * gain + f32(mask & 1u); }";
    const parsed = reference.parser.parseFunction(declaration);
    const fn = shaderFunction();
    for (const input of parsed.inputs)
      expect(input).toBeInstanceOf(NodeFunctionInput);
    expect(fn.inputs).toEqual(
      parsed.inputs.map(({ name, type }) => ({ name, type })),
    );
    expect(fn.resultType).toBe(parsed.type);
    expect(parsed.getCode(fn.definition.name)).toContain("mask & 1u");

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
      const attr = new NodeAttribute(
        "coord",
        "vec2",
        attribute("coord", "vec2"),
      );
      reference.attributes.push(attr);
      expect(analysis.reflection.customAttributes).toEqual([
        { name: attr.name, type: attr.type, rate: "vertex" },
      ]);
      expect(reference.getAttributes("vertex")).toContain(
        gl ? "in vec2 coord;" : "coord : vec2<f32>",
      );
      expect(vs).toContain(
        gl ? "in vec2 a_named_coord;" : "attr_vertex_coord : vec2<f32>",
      );

      reference.setShaderStage("fragment");
      const binding = reference.getUniformFromNode(
        uniform(0),
        "float",
        "fragment",
        "gain",
      );
      expect(binding).toBeInstanceOf(NodeUniform);
      expect(
        reference.getUniformFromNode(binding.node, "float", "fragment", "gain"),
      ).toBe(binding);
      expect(emitted.uniforms).toEqual([
        { name: binding.name, type: binding.type },
      ]);
      reference.getBindings();
      expect(reference.getUniforms("fragment")).toContain(
        gl ? "float gain;" : "gain : f32",
      );
      expect(fs).toContain(gl ? "uniform float u_gain;" : "node.u[0].x");
      for (const value of [0.25, 0.75]) {
        binding.value = value;
        material.setUniform(binding.name, value);
        expect(material.getUniform(binding.name)[0]).toBe(binding.node.value);
      }

      const descriptors = [
        new NodeVarying("coordV", "vec2"),
        new NodeVarying("indexV", "uint"),
      ];
      for (const descriptor of descriptors)
        descriptor.needsInterpolation = true;
      reference.varyings.push(...descriptors);
      expect(analysis.varyingSources).toEqual([field.nodeId, vertex.nodeId]);
      expect(
        analysis.varyingSources.map((id) => analysis.nodeTypes[id]),
      ).toEqual(descriptors.map((v) => v.type));
      const original = reference.getVaryings("fragment");
      expect(original).toContain(gl ? "in vec2 coordV;" : "coordV : vec2<f32>");
      expect(original).toContain(
        gl ? "flat in uint indexV;" : "@interpolate(flat, either) indexV : u32",
      );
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

      const local = new NodeVar("sampleValue", fn.resultType);
      (reference.vars.fragment ??= []).push(local);
      expect(reference.getVars("fragment")).toContain(
        gl ? "float sampleValue;" : "var sampleValue : f32;",
      );
      expect(analysis.nodeTypes[first.nodeId]).toBe(local.type);
      expect(analysis.nodeTypes[mutable.value.nodeId]).toBe(local.type);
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
