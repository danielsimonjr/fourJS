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
it("resolves a named image graph to a native texture, constant tint and secondary UV stream", async () => {
  const { createMaterialXLoader } = await import("@fourjs/assets");
  const { Texture } = await import("@fourjs/render");
  const xml = `<materialx fileprefix="maps/"><nodegraph name="NG" fileprefix="coat/">
 <texcoord name="uv"><input name="index" value="1"/></texcoord><image name="paint" type="color3" colorspace="srgb_texture">
 <input name="file" type="filename" value="red.png"/><input name="texcoord" nodename="uv"/></image>
 <multiply name="tinted"><input name="in1" nodename="paint"/><input name="in2" value=".2,.4,.6"/></multiply>
 <output name="out" nodename="tinted"/></nodegraph>
 <standard_surface name="shader"><input name="base_color" nodegraph="NG" output="out"/></standard_surface>
 <surfacematerial name="mat"><input name="surfaceshader" nodename="shader"/></surfacematerial></materialx>`;
  const loader = createMaterialXLoader();
  const load = (text: string) =>
    loader.load(new Response(text), "https://example.test/models/surface.mtlx");
  const {
    materials: [surface],
  } = await load(xml);
  const image = surface.images!.get("base_color");
  expect(image).toEqual({
    url: "https://example.test/models/maps/coat/red.png",
    colorSpace: "srgb_texture",
    texCoord: 1,
  });
  const tex = new Texture({ width: 1, height: 1 });
  const material = instantiateMaterialXSurface(surface, (descriptor, slot) => {
    expect(descriptor).toEqual(image);
    expect(slot).toBe("map");
    return tex;
  });
  expect(material.map).toBe(tex);
  expect([...material.baseColor].slice(0, 3)).toEqual([0.2, 0.4, 0.6]);
  expect(material.textureTransformRows?.[3]).toBe(1);
  for (const bad of [
    xml.replace('value="1"', 'value="2"'),
    xml.replace('value="red.png"', 'value=""'),
    xml.replace("<multiply", "<add").replace("</multiply", "</add"),
  ])
    await expect(load(bad)).rejects.toThrow();
  material.dispose();
  tex.dispose();
});
it("premultiplies MaterialX unlit emission independently from transmitted background alpha", async () => {
  const { createMaterialXLoader } = await import("@fourjs/assets");
  const doc = `<materialx><surface_unlit name="u"><input name="opacity" value=".5"/><input name="emission" value="2"/><input name="emission_color" value=".25,.5,.75"/><input name="transmission" value=".75"/><input name="transmission_color" value="1,0,0"/></surface_unlit><surfacematerial name="m"><input name="surfaceshader" nodename="u"/></surfacematerial></materialx>`;
  const {
    materials: [surface],
  } = await createMaterialXLoader().load(new Response(doc), "m.mtlx");
  const material = instantiateMaterialXSurface(surface);
  expect(material.unlit).toBe(true);
  expect(material.transparent).toBe(true);
  expect(material.blendMode).toBe("premultiplied");
  expect(material.baseColor).toEqual([0.25, 0.5, 0.75, 0.375]);
});
