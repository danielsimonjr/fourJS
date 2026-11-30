import { expect, it } from "vitest";
import { instantiateMaterialXSurface } from "../src/materialx.js";
it("maps coat tint, partial transmission, film and emission to native physical parameters", () => {
  const inputs = new Map(
    Object.entries({
      base_color: [1, 0.5, 0],
      coat: [1],
      coat_color: [0.5, 1, 1],
      transmission: [0.5],
      transmission_color: [0, 0, 1],
      thin_film_thickness: [425],
      emission: [2],
      emission_color: [0, 0.25, 0.5],
      opacity: [0.6, 0.6, 0.6],
    }),
  );
  const m = instantiateMaterialXSurface({
    name: "paint",
    shader: "standard",
    category: "standard_surface",
    inputs,
  });
  expect([...m.baseColor]).toEqual([0.25, 0.25, 0.5, 1]);
  expect([...m.emissive]).toEqual([0, 0.5, 1]);
  expect(m.transmission).toBe(0.5);
  expect(m.thickness).toBe(1);
  expect(m.transparent).toBe(true);
  expect(m.opacity).toBeCloseTo(0.6);
  expect([...m.iridescenceThicknessRange]).toEqual([425, 425]);
  inputs.set("coat", [1, 2]);
  expect(() =>
    instantiateMaterialXSurface({
      name: "bad",
      shader: "standard",
      category: "standard_surface",
      inputs,
    }),
  ).toThrow(/coat/);
});
it("loads and maps OpenPBR units, thin-walled absorption and dielectric coat reflectance", async () => {
  const { createMaterialXLoader } = await import("@fourjs/assets");
  const xml = `<materialx><open_pbr_surface name="glass">
 <input name="transmission_weight" value=".8"/><input name="transmission_depth" value="2"/>
 <input name="geometry_thin_walled" value="true"/><input name="coat_weight" value=".6"/>
 <input name="coat_ior" value="1.5"/><input name="thin_film_weight" value=".3"/>
 <input name="thin_film_thickness" value=".42"/><input name="fuzz_roughness" value=".25"/>
 <input name="transmission_dispersion_scale" value=".9"/><input name="transmission_dispersion_abbe_number" value="60"/>
 </open_pbr_surface><surfacematerial name="Glass"><input name="surfaceshader" nodename="glass"/></surfacematerial></materialx>`;
  const {
    materials: [surface],
  } = await createMaterialXLoader().load(new Response(xml), "glass.mtlx");
  const m = instantiateMaterialXSurface(surface);
  expect(m.clearcoat).toBeCloseTo(0.6);
  expect(m.sheenRoughness).toBeCloseTo(0.125);
  expect(m.dispersion).toBeCloseTo(0.3);
  expect(m.attenuationDistance).toBe(2);
  expect(m.thickness).toBe(0);
  expect([...m.iridescenceThicknessRange]).toEqual([420, 420]);
});
it("keeps glTF mask, blend and opaque behavior distinct and uses metallic defaults", () => {
  for (const mode of [0, 1, 2]) {
    const inputs = new Map(
      Object.entries({
        alpha_mode: [mode],
        alpha: [0.4],
        alpha_cutoff: [0.3],
        attenuation_color: [0.7, 0.6, 0.5],
        emissive: [0, 0.5, 0.75],
        emissive_strength: [2],
      }),
    );
    const m = instantiateMaterialXSurface({
      name: "paint",
      shader: "gltf",
      category: "gltf_pbr",
      inputs,
    });
    expect(m.metalness).toBe(1);
    expect(m.roughness).toBe(1);
    expect(m.baseColor[3]).toBeCloseTo(mode === 0 ? 1 : 0.4);
    expect(m.alphaCutoff).toBe(mode === 1 ? 0.3 : null);
    expect(m.transparent).toBe(mode === 2);
    expect(m.attenuationDistance).toBe(1);
    expect([...m.emissive]).toEqual([0, 1, 1.5]);
  }
});
