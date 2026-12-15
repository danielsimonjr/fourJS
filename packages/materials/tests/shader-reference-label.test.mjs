import { expect, it } from "vitest";
import { ShaderReferenceNode } from "../src/shader-reference.js";
import { ShaderGraphBuilder } from "../src/node-material-builder.js";
import { NodeMaterial } from "../src/node-material.js";
it("keeps earlier binding names stable when a property reader is renamed and retargeted", () => {
  const ref = new ShaderReferenceNode("light.power", "float", {
    light: { power: 3 },
  });
  const b = new ShaderGraphBuilder();
  const derived = ref.bind(b);
  const named = ref.label("first").bind(b);
  const renamed = ref.setName("second").bind(b);
  b.output.color = b.vec4(derived.node, named.node, renamed.node, 1);
  const material = new NodeMaterial(b.graph());
  expect([derived.name, named.name, renamed.name]).toEqual([
    "ref_light_power",
    "first",
    "second",
  ]);
  for (const power of [3, 5]) {
    ref.updateReference({ light: { power } });
    for (const { name, read } of [derived, named, renamed]) {
      material.setUniform(name, read());
      expect(material.getUniform(name)[0]).toBe(power);
    }
  }
  material.dispose();
});
