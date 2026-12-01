import { expect, it } from "vitest";
import { NodeMaterialBuilder, ShaderGraphBuilder } from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import { TextureHelper } from "../src/texture-helper.js";

it.each(["2d", "cube", "array", "3d"] as const)(
  "binds the live %s source and owns only its mesh resources",
  (dimension) => {
    const layered = dimension === "array" || dimension === "3d";
    const texture = new Texture({
      width: 1,
      height: 1,
      dimension,
      ...(layered && { depth: 3 }),
    });
    const helper = new TextureHelper(texture, 2, 4, 6);
    expect(helper.material.getTexture("texture0")).toBe(texture);
    expect(helper.geometry.vertexCount).toBe(
      layered ? 12 : dimension === "cube" ? 24 : 4,
    );
    if (layered)
      expect(
        [0, 4, 8].map((i) => helper.geometry.positions[3 * i + 2]),
      ).toEqual([-3, 0, 3]);
    helper.dispose();
    expect(helper.material.disposed).toBe(true);
    expect(helper.geometry.disposed).toBe(true);
    expect(texture.disposed).toBe(false);
    if (dimension !== "2d") {
      texture.source = { width: 1, height: 1 };
      expect(helper.material.getTexture("texture0")).toBeNull();
      expect(() => helper.material.setTexture("texture0", texture)).toThrow(
        /dimension/,
      );
    }
    texture.dispose();
    expect(() => new TextureHelper(texture)).toThrow();
  },
);
it("checks dimensioned graph coordinates, conflicts, screen domains and one-layer helpers", () => {
  const cube = new Texture({ width: 1, height: 1, dimension: "cube" });
  const graph = new NodeMaterialBuilder();
  graph.output.color = graph.texture(cube);
  const reflected = graph.build();
  expect(reflected.getTexture("texture0")).toBe(cube);
  reflected.dispose();
  graph.output.color = graph.texture(cube, graph.vec2(0, 0));
  expect(() => graph.graph()).toThrow(/texture uv must be vec3; got vec2/);
  const screen = new ShaderGraphBuilder("screen");
  screen.output.color = screen.sampler("cube", screen.vec3(0, 0, 1), "cube");
  expect(() => screen.graph()).toThrow(/domain/);
  const surface = new NodeMaterialBuilder();
  surface.output.color = surface
    .sampler("same")
    .add(surface.sampler("same", surface.vec3(1, 0, 0), "3d"));
  expect(() => surface.graph()).toThrow(/conflicting/);
  const array = new Texture({
    width: 1,
    height: 1,
    dimension: "array",
    depth: 1,
  });
  expect(() => new TextureHelper(array, 1, Infinity)).toThrow();
  const helper = new TextureHelper(array);
  expect(helper.geometry.vertexCount).toBe(4);
  helper.dispose();
  array.dispose();
  cube.dispose();
});
