import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  shaderBlurredTexture,
  shaderVolumeNormal,
  shaderParallaxCorrectNormal,
} from "../src/index.js";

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

it("derives the mip bias from the same texture it samples", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = shaderBlurredTexture(
    b,
    "albedo",
    b.uv(),
    b.uniform("blur", "float"),
  );
  const m = b.build();
  try {
    expect(m.reflection.textures).toEqual([{ name: "albedo" }]);
    const nodes = m.graph.nodes;
    const sample = nodes.at(-1);
    expect(sample).toMatchObject({ kind: "texture", name: "albedo" });
    if (sample?.kind !== "texture" || sample.bias === undefined)
      throw Error("Expected mip bias");
    expect(nodes[sample.bias]).toMatchObject({
      kind: "binary",
      op: "multiply",
    });
    expect(nodes).toContainEqual(
      expect.objectContaining({ kind: "textureSize", name: "albedo" }),
    );
  } finally {
    m.dispose();
  }
});

it("feeds box-projected world reflections to a cube texture through a serializable graph", () => {
  const b = new NodeMaterialBuilder();
  const world = b.interpolate(
    b
      .modelMatrix()
      .multiply(b.vec4(b.attribute("position"), 1))
      .swizzle("xyz"),
  );
  const ray = shaderParallaxCorrectNormal(
    b,
    b.cubeDirection(),
    b.uniform("roomSize", "vec3"),
    b.uniform("probeCenter", "vec3"),
    world,
  );
  expect(b.typeOf(ray)).toBe("vec3");
  b.output.color = b.sampler("room", ray, "cube");
  const material = b.build();
  try {
    expect(material.reflection.textures).toEqual([
      { name: "room", dimension: "cube" },
    ]);
    expect(JSON.parse(JSON.stringify(material.graph))).toEqual(material.graph);
  } finally {
    material.dispose();
  }
});
