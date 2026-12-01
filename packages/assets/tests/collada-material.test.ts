import { expect, it } from "vitest";
import { createColladaSceneLoader } from "../src/index.js";
const params =
  '<newparam sid="surf"><surface type="2D"><init_from>pic</init_from></surface></newparam><newparam sid="tex"><sampler2D><source>surf</source><wrap_s>WRAP</wrap_s><wrap_t>CLAMP</wrap_t><minfilter>LINEAR</minfilter></sampler2D></newparam><newparam sid="tint"><float4>0 0 0 1</float4></newparam>';
const shading =
  '<blinn><diffuse><texture texture="tex" texcoord="uv"/></diffuse><emission><param ref="tint"/></emission><shininess><float>12</float></shininess><transparent opaque="RGB_ZERO"><color>1 1 1 1</color></transparent></blinn>';
const image =
  '<library_images><image id="pic"><init_from><ref>maps/a.png</ref></init_from></image></library_images>';
const effect =
  '<library_effects><effect id="fx"><profile_COMMON>' +
  params +
  "<technique>" +
  shading +
  "</technique></profile_COMMON></effect></library_effects>";
const mat =
  '<library_materials><material id="m"><instance_effect url="#missing"/></material><material id="m" name="paint"><instance_effect url="#fx"><setparam ref="tint"><float4>1 2 3 1</float4></setparam></instance_effect></material></library_materials>';
const draw =
  '<instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="s" target="#m"><bind_vertex_input semantic="uv" input_semantic="TEXCOORD" input_set="2"/></instance_material></technique_common></bind_material></instance_geometry>';
const xml =
  "<COLLADA>" +
  image +
  effect +
  mat +
  '<library_visual_scenes><visual_scene id="s"><node>' +
  draw +
  '</node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>';
const load = (s: string) =>
  createColladaSceneLoader().load(new Response(s), "model.dae");
it("resolves common shading, surface and sampler indirection, instance overrides and UV bindings", async () => {
  const scene = await load(xml),
    m = scene.materials.get("m")!,
    g = scene.nodes[0].geometries[0];
  expect(m).toMatchObject({
    id: "m",
    name: "paint",
    shading: "blinn",
    opaqueMode: "RGB_ZERO",
  });
  expect(m.channels.get("diffuse")).toMatchObject({
    image: "pic",
    uri: "maps/a.png",
    texcoord: "uv",
    wrapS: "WRAP",
    wrapT: "CLAMP",
    minFilter: "LINEAR",
  });
  expect(m.channels.get("emission")).toEqual([1, 2, 3, 1]);
  expect(m.channels.get("shininess")).toBe(12);
  expect(g.textureCoordinates.get("s")?.get("uv")).toBe(2);
  const direct = await load(
    xml.replace("<source>surf</source>", '<instance_image url="#pic"/>'),
  );
  expect(direct.materials.get("m")?.channels.get("diffuse")).toEqual(
    m.channels.get("diffuse"),
  );
});
it("rejects invalid material resources, parameters and UV sets", async () => {
  for (const [a, b] of [
    ['url="#fx"', 'url="#absent"'],
    ['texture="tex"', 'texture="absent"'],
    ['ref="tint"', 'ref="absent"'],
    ["1 1 1 1", "1 2"],
    [">12</float>", ">1 2</float>"],
    ["maps/a.png", ""],
    ['input_set="2"', 'input_set="-1"'],
    ['semantic="uv"', 'semantic=""'],
    ["<blinn>", "<unsupported>"],
    ["<float>12</float>", "<texture/>"],
  ])
    await expect(load(xml.replace(a, b))).rejects.toThrow();
});
it("preserves direct image paths, ignores extension parameters and skips effects outside the common profile", async () => {
  const direct = xml
    .replace('texture="tex"', 'texture="pic"')
    .replace("<ref>maps/a.png</ref>", "maps/a.png")
    .replace(
      "<blinn>",
      "<blinn><extra/><ambient><float3>1 2 3</float3></ambient>",
    )
    .replace("<technique>", "<newparam/><technique>")
    .replace('input_set="2"', "")
    .replace(
      "</instance_material>",
      '<bind_vertex_input semantic="n" input_semantic="NORMAL"/></instance_material>',
    );
  const scene = await load(direct);
  expect(scene.materials.get("m")!.channels.get("ambient")).toEqual([1, 2, 3]);
  expect(scene.materials.get("m")!.channels.get("diffuse")).toMatchObject({
    uri: "maps/a.png",
  });
  expect(
    scene.nodes[0].geometries[0].textureCoordinates.get("s")?.get("uv"),
  ).toBe(0);
  expect(
    (await load(xml.replaceAll("profile_COMMON", "profile_GLSL"))).materials
      .size,
  ).toBe(0);
  for (const invalid of [
    xml.replace(image, image + image),
    xml.replace('image id="pic"', "image"),
    xml.replaceAll("blinn", "unsupported"),
    xml.replace("<source>surf</source>", "<source>missing</source>"),
  ])
    await expect(load(invalid)).rejects.toThrow();
});

it("reads texture placement and wrapping overrides from common profile extras", async () => {
  const withPlacement = (fields: string) =>
    xml.replace(
      'texcoord="uv"/>',
      'texcoord="uv"><extra><technique>' +
        fields +
        "</technique></extra></texture>",
    );
  const data = await load(
    withPlacement(
      "<unused/><repeatU>2</repeatU><repeatV>3</repeatV><offsetU>-1</offsetU><offsetV>.5</offsetV><wrapU>0</wrapU><wrapV>TRUE</wrapV>",
    ).replace(
      "</blinn>",
      "</blinn><extra><technique><double_sided>1</double_sided></technique></extra>",
    ),
  );
  const material = data.materials.get("m")!;
  expect(material.doubleSided).toBe(true);
  expect(material.channels.get("diffuse")).toMatchObject({
    wrapS: "CLAMP",
    wrapT: "REPEAT",
    repeat: [2, 3],
    offset: [-1, 0.5],
  });
  for (const invalid of ["<wrapV>bad</wrapV>", "<repeatU>1 2</repeatU>"])
    await expect(load(withPlacement(invalid))).rejects.toThrow();
});
