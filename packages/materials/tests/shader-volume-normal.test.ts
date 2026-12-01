import { expect, it } from "vitest";
import { NodeMaterialBuilder, shaderVolumeNormal } from "../src/index.js";

it("compiles six filtered volume reads into one reflected texture binding", () => {
  const b = new NodeMaterialBuilder();
  const uv = b.uniform("uvw", "vec3");
  b.output.color = b.vec4(
    shaderVolumeNormal(b, "density", uv),
    b.sampler("density", undefined, "3d").swizzle("x"),
  );
  const material = b.build();
  try {
    expect(material.reflection.textures).toHaveLength(1);
    expect(material.reflection.textures[0]).toMatchObject({
      name: "density",
      dimension: "3d",
    });
    expect(
      material.graph.nodes.filter((n) => n.kind === "texture"),
    ).toHaveLength(7);
    expect(() => shaderVolumeNormal(b, "density", b.uv())).toThrow(/vec3/);
  } finally {
    material.dispose();
  }
});
