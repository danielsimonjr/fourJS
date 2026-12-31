import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  PointMaterial,
  ShaderPointMaterial,
  shaderPointSpriteClipPosition,
  ShaderGraphBuilder,
} from "../src/index.js";

it("starts with one perspective-attenuated pixel and accepts finite nonnegative sizes", () => {
  const material = new PointMaterial();
  expect([
    material.size,
    material.sizeAttenuation,
    material.side,
    material.unlit,
  ]).toEqual([1, true, "double", true]);
  material.size = 0;
  for (const invalid of [-1, Infinity, NaN])
    expect(() => {
      material.size = invalid;
    }).toThrow(RangeError);
  expect(material.size).toBe(0);
  material.dispose();
});

it("preserves authored color, opacity cutout and fixed size", () => {
  const material = new PointMaterial({
    size: 8,
    sizeAttenuation: false,
    baseColor: [0.2, 0.4, 0.6, 0.8],
    alphaCutoff: 0.5,
    vertexColors: true,
  });
  expect(material.baseColor).toEqual([0.2, 0.4, 0.6, 0.8]);
  expect([
    material.size,
    material.sizeAttenuation,
    material.alphaCutoff,
    material.vertexColors,
  ]).toEqual([8, false, 0.5, true]);
  material.dispose();
});

it("reads lower-left sprite or primitive coordinates and validates live size changes", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(b.pointUV("sprite"), 1, 1);
  const mat = new ShaderPointMaterial(b.graph(), {
    size: 7,
    sizeAttenuation: false,
  });
  expect(mat.reflection.attributes).toEqual(["uv"]);
  expect([mat.size, mat.sizeAttenuation, mat.side]).toEqual([
    7,
    false,
    "double",
  ]);
  expect(() => {
    mat.size = NaN;
  }).toThrow(RangeError);
  mat.size = 4;
  expect(mat.size).toBe(4);
  b.output.color = b.vec4(b.pointUV(), 1, 1);
  b.output.positionOffset = b.vec3(b.pointUV(), 0);
  expect(() => b.build()).toThrow("fragment-stage only");
  const s = new ShaderGraphBuilder("screen");
  s.output.color = s.vec4(s.pointUV(), 1, 1);
  expect(() => s.graph()).toThrow("pointUV requires a surface graph");
  mat.dispose();
});

it("uses a centered unit quad and a live physical size for each instance", () => {
  const b = new NodeMaterialBuilder();
  const center = b.customAttribute("center", "vec3", "instance");
  const size = b.customAttribute("size", "vec2", "instance");
  b.output.clipPosition = shaderPointSpriteClipPosition(
    b,
    center,
    size,
    b.uniform("viewportSize", "vec2"),
  );
  b.output.color = b.vec4(1, 1, 1, 1);
  const material = b.build();
  expect(material.reflection.attributes).toContain("position");
  expect(material.reflection.uniforms.map(({ name }) => name)).toContain(
    "viewportSize",
  );
  expect(
    material.graph.nodes
      .filter((n) => n.kind === "customAttribute")
      .map((n) => n.name),
  ).toEqual(["center", "size"]);
  material.dispose();
});

it("can project repeated centers using UV corners and requires a clip output in this mode", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(1, 0, 0, 1);
  expect(
    () => new ShaderPointMaterial(b.graph(), { projectCenters: true }),
  ).toThrow(/clipPosition/);
  b.output.clipPosition = shaderPointSpriteClipPosition(
    b,
    b.attribute("position"),
    10,
    [64, 64],
    0,
    b.uv().subtract(0.5),
  );
  const material = new ShaderPointMaterial(b.graph(), { projectCenters: true });
  expect(material.projectCenters).toBe(true);
  expect(material.reflection.attributes).toContain("uv");
  material.dispose();
});
