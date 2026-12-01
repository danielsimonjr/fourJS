import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  StandardMaterial,
  PointMaterial,
} from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { OrthographicCamera } from "@fourjs/scene";
import { ShaderMaterialProperties } from "../src/shader-material-properties.js";
import { Texture } from "../src/texture.js";

const names =
  "alphaTest color shininess emissive opacity specular specularIntensity specularColor specularStrength reflectivity roughness diffuseRoughness metalness normal clearcoat clearcoatRoughness clearcoatNormal rotation sheen sheenRoughness anisotropy iridescence iridescenceIOR iridescenceThickness transmission thickness ior attenuationDistance attenuationColor lineScale lineDashSize lineGapSize lineWidth lineDashOffset pointSize dispersion retroreflectivity lightMap ao anisotropyVector".split(
    " ",
  );
it("binds reachable material values and releases neutral maps without disposing source textures", () => {
  const owned = new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([20, 40, 60, 255]),
    role: "data",
  });
  const src = new StandardMaterial(),
    camera = new OrthographicCamera();
  for (const name of names) {
    const b = new NodeMaterialBuilder(),
      bindings = new ShaderMaterialProperties(b, src);
    const n = bindings.read(name);
    expect(bindings.read(name)).toBe(n);
    const type = b.typeOf(n),
      rgb =
        type === "vec3" ? n : type === "vec2" ? b.vec3(n, 0) : b.vec3(n, n, n);
    b.output.color = b.vec4(rgb, 1);
    const material = b.build(),
      draw = {
        item: { material, worldMatrix: new Matrix4() },
        view: { camera },
      };
    bindings.update(draw);
    const fallback = material.reflection.textures.length
      ? material.getTexture(material.reflection.textures[0].name)
      : null;
    if (name === "color") {
      src.map = owned;
      bindings.update(draw);
      expect(material.getTexture("material_map")).toBe(owned);
      src.map = null;
      bindings.update(draw);
      expect(material.getTexture("material_map")).toBe(fallback);
    }
    if (name === "attenuationDistance")
      expect(
        Number.isFinite(material.getUniform("material_attenuationDistance")[0]),
      ).toBe(true);
    bindings.dispose();
    if (fallback) expect(fallback.disposed).toBe(true);
    expect(owned.disposed).toBe(false);
    material.dispose();
  }
  src.dispose();
  owned.dispose();
});

it("accepts per-slot coordinates and explicit material values while leaving other bindings untouched", () => {
  const b = new NodeMaterialBuilder(),
    src = new PointMaterial({ size: 7 });
  const details = {
    uv: () => b.attribute("uv1"),
    specular: [0.9, 0.6, 0.2],
    pointSize: 2,
    reflectivity: 0.8,
    normalSpace: "object",
  };
  const values = new ShaderMaterialProperties(b, src, details);
  expect(() => values.read("unknown")).toThrow(/Unknown shader/);
  const color = values
    .read("color")
    .add(values.read("specular"))
    .multiply(values.read("pointSize"))
    .multiply(values.read("reflectivity"));
  b.output.color = b.vec4(
    color
      .add(b.uniform("external", "vec3"))
      .add(b.sampler("externalMap").swizzle("xyz")),
    1,
  );
  const m = b.build();
  m.setUniform("external", [3, 4, 5]);
  values.update({ item: { material: m } });
  expect(m.getUniform("material_pointSize")[0]).toBe(2);
  expect(m.getUniform("material_reflectivity")[0]).toBeCloseTo(0.8);
  expect([...m.getUniform("external")]).toEqual([3, 4, 5]);
  expect(m.getTexture("externalMap")).toBeNull();
  expect(m.reflection.attributes).toContain("uv1");
  values.dispose();
  m.dispose();
  src.dispose();
});
