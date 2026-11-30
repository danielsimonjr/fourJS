import { expect, it } from "vitest";
import { createColladaSceneLoader } from "../src/index.js";
const camera =
  '<library_cameras><camera id="cam"><optics><technique_common><perspective><xfov>90</xfov><aspect_ratio>2</aspect_ratio><znear>0.1</znear><zfar>100</zfar></perspective></technique_common></optics></camera></library_cameras>';
const lights =
  '<library_lights><light id="sun"><technique_common><spot><color>0.2 0.6 3</color><linear_attenuation>2</linear_attenuation><falloff_angle>60</falloff_angle><falloff_exponent>4</falloff_exponent></spot></technique_common></light></library_lights>';
const node =
  '<node><instance_camera url="#cam"/><instance_light url="#sun"/></node>';
const xml =
  "<COLLADA>" +
  camera +
  lights +
  '<library_visual_scenes><visual_scene id="s">' +
  node +
  node +
  '</visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>';
const load = (s: string) =>
  createColladaSceneLoader().load(new Response(s), "camera.dae");
it("resolves shared optics and spot illumination at both scene nodes", async () => {
  const s = await load(xml);
  const c = s.cameras.get("cam")!,
    l = s.lights.get("sun")!;
  expect(c.vertical).toBeCloseTo(53.13010235415598, 10);
  expect(c.aspect).toBeCloseTo(2);
  expect([c.near, c.far]).toEqual([0.1, 100]);
  expect(l).toMatchObject({
    type: "spot",
    color: [0.2, 0.6, 3],
    attenuation: [1, 2, 0],
    falloffAngle: 60,
    falloffExponent: 4,
  });
  for (const n of s.nodes) {
    expect(n.cameras[0]).toBe(c);
    expect(n.lights[0]).toBe(l);
  }
});
it("derives orthographic extents and reads ambient, directional and point sources", async () => {
  for (const type of ["ambient", "directional", "point"]) {
    const s = await load(
      xml
        .replaceAll("perspective", "orthographic")
        .replace("<xfov>90</xfov>", "<ymag>3</ymag>")
        .replace(
          /<spot>.*?<\/spot>/,
          "<" + type + "><color>1 1 1</color></" + type + ">",
        ),
    );
    expect(s.cameras.get("cam")).toMatchObject({
      horizontal: 6,
      vertical: 3,
      aspect: 2,
      projection: "orthographic",
    });
    expect(s.lights.get("sun")).toMatchObject({ type, attenuation: [1, 0, 0] });
  }
});
it("rejects unresolved instances, malformed colors, ambiguous optics and invalid clip ranges", async () => {
  for (const [a, b] of [
    ['url="#cam"', 'url="#other"'],
    ['url="#sun"', 'url="#other"'],
    ["0.2 0.6 3", "1 2"],
    ["0.1</znear>", "100</znear>"],
    ["90</xfov>", "180</xfov>"],
    ["2</linear_attenuation>", "-1</linear_attenuation>"],
    ["2</aspect_ratio>", "1 2</aspect_ratio>"],
    ["</perspective>", "</perspective><orthographic/>"],
    ["</spot>", "</spot><ambient/>"],
    ['id="cam"', 'id=""'],
  ])
    await expect(load(xml.replace(a, b))).rejects.toThrow();
});
it("derives an absent projection axis at unit aspect and rejects incomplete projection ranges", async () => {
  const square = xml.replace(/<aspect_ratio>[^<]+<\/aspect_ratio>/, "");
  expect((await load(square)).cameras.get("cam")?.vertical).toBeCloseTo(90);
  expect(
    (await load(square.replaceAll("xfov", "yfov"))).cameras.get("cam")
      ?.horizontal,
  ).toBeCloseTo(90);
  for (const [before, after] of [
    ["<xfov>90</xfov>", ""],
    ["<xfov>90</xfov>", "<yfov>0</yfov>"],
    ["<xfov>90</xfov>", "<yfov>180</yfov>"],
    ["<xfov>90</xfov>", "<xfov>0</xfov>"],
    ["<aspect_ratio>2</aspect_ratio>", "<aspect_ratio>0</aspect_ratio>"],
    ["<znear>0.1</znear>", ""],
    ["<znear>0.1</znear>", "<znear>0</znear>"],
    ["<zfar>100</zfar>", ""],
  ])
    await expect(load(xml.replace(before, after))).rejects.toThrow();
});
