import { expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";

for (const [language, emit] of [
  ["GLSL", emitShaderGraphGlsl],
  ["WGSL", emitShaderGraphWgsl],
]) {
  it(`binds independently named shader inputs like r187 setName and label in ${language}`, () => {
    // three r187 keeps these uniform bindings from setName(uniform(0), "redGain"),
    // label(uniform(0), "greenGain") and an already named "fixedGain" uniform.
    const names = ["redGain", "greenGain", "fixedGain"];

    const builder = new NodeMaterialBuilder();
    const inputs = names.map((name) => builder.uniform(name, "float"));
    builder.output.color = builder.vec4(...inputs, 1);
    const material = builder.build();
    try {
      const program = emit(material.graph);
      expect(program.uniforms.map(({ name }) => name).sort()).toEqual(
        [...names].sort(),
      );
      for (const values of [
        [0.125, 0.5, 0.875],
        [0.75, 0.25, 0],
      ]) {
        for (const [i, name] of names.entries())
          material.setUniform(name, values[i]);
        expect(names.map((name) => material.getUniform(name)[0])).toEqual(
          values,
        );
      }
    } finally {
      material.dispose();
    }
  });
}
