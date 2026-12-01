import { expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { GLSLNodeBuilder, WGSLNodeBuilder } from "three/webgpu";
import { label, setName, uniform, vec4 } from "three/tsl";

for (const [language, Reference, emit] of [
  ["GLSL", GLSLNodeBuilder, emitShaderGraphGlsl],
  ["WGSL", WGSLNodeBuilder, emitShaderGraphWgsl],
]) {
  it(`binds independently named shader inputs like r187 setName and label in ${language}`, () => {
    const reference = new Reference(null, {
      backend: {},
      debug: { diagnostics: {} },
      hasFeature: () => false,
    });
    reference.setShaderStage("fragment");
    const original = [uniform(0), uniform(0), uniform(0).setName("fixedGain")];
    const color = vec4(
      setName(original[0], "redGain"),
      label(original[1], "greenGain"),
      setName(original[2], "unusedName"),
      1,
    );
    const flow = reference.flowStagesNode(color, "vec4");
    reference.getBindings();
    const declarations = reference.getUniforms("fragment");
    const names = ["redGain", "greenGain", "fixedGain"];
    expect(
      reference.uniforms.fragment.map((binding) => binding.name).sort(),
    ).toEqual([...names].sort());
    expect(declarations).not.toContain("unusedName");
    expect(reference.context.nodeName).toBeUndefined();

    const builder = new NodeMaterialBuilder();
    const inputs = names.map((name) => builder.uniform(name, "float"));
    builder.output.color = builder.vec4(...inputs, 1);
    const material = builder.build();
    try {
      const program = emit(material.graph);
      expect(program.uniforms.map(({ name }) => name).sort()).toEqual(
        [...names].sort(),
      );
      for (const name of names) {
        expect(declarations).toContain(name);
        expect(flow.result).toContain(name);
      }
      for (const values of [
        [0.125, 0.5, 0.875],
        [0.75, 0.25, 0],
      ]) {
        for (const [i, name] of names.entries()) {
          material.setUniform(name, values[i]);
          original[i].value = values[i];
        }
        expect(names.map((name) => material.getUniform(name)[0])).toEqual(
          names.map(
            (name) =>
              reference.uniforms.fragment.find(
                (binding) => binding.name === name,
              ).value,
          ),
        );
      }
    } finally {
      material.dispose();
    }
  });
}
