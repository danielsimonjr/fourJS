import { expect, it } from "vitest";
import { createMaterialXLoader } from "../src/index.js";
const fixture = `<materialx version="1.39">
<surfacematerial name="paint"><input name="surfaceshader" nodename="lacquer"/></surfacematerial>
<standard_surface name="lacquer"><input name="base_color" nodename="color"/><input name="specular_roughness" value=".25"/></standard_surface>
<constant name="color"><input name="value" value="0.2,0.4,0.6"/></constant>
</materialx>`;
const load = (s: string, options = {}) =>
  createMaterialXLoader(options).load(new Response(s), "paint.mtlx");
it("resolves forward references and named constants", async () => {
  const {
    materials: [m],
  } = await load(fixture);
  expect([m.name, m.shader]).toEqual(["paint", "lacquer"]);
  expect(Object.fromEntries(m.inputs)).toEqual({
    base_color: [0.2, 0.4, 0.6],
    specular_roughness: [0.25],
  });
});
it("reports invalid connections, properties and bounded allocations", async () => {
  for (const bad of [
    fixture.replace('nodename="lacquer"', 'nodename="missing"'),
    fixture.replace("<constant", "<noise3d").replace("</constant", "</noise3d"),
    fixture.replace("0.2,0.4,0.6", "nan"),
    fixture.replace('value=".25"', 'value=""'),
    fixture.replace('name="color"', 'name="lacquer"'),
    "<other/>",
  ])
    await expect(load(bad)).rejects.toThrow();
  await expect(load(fixture, { maximumBytes: 1 })).rejects.toThrow(
    /maximumBytes/,
  );
  await expect(load(fixture, { maximumDecodedBytes: 1 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
});
it("evaluates scoped graph outputs, shared inputs and scalar broadcasts", async () => {
  const graph = `<nodegraph name="NG"><input name="tint" value="0.2, 0.4, 0.6"/>
 <constant name="color"><input name="value" interfacename="tint"/></constant>
 <multiply name="scale"><input name="in1" nodename="color"/><input name="in2" value="2"/></multiply>
 <add name="sum"><input name="in1" nodename="scale"/><input name="in2" nodename="scale"/></add>
 <output name="result" nodename="sum"/></nodegraph>`;
  const xml = fixture
    .replace(
      'name="base_color" nodename="color"',
      'name="base_color" nodegraph="NG" output="result"',
    )
    .replace("</materialx>", graph + "</materialx>");
  expect((await load(xml)).materials[0].inputs.get("base_color")).toEqual([
    0.8, 1.6, 2.4,
  ]);
  for (const bad of [
    xml.replace('nodename="sum"', 'nodename="missing"'),
    xml.replace('interfacename="tint"', 'nodename="sum"'),
    xml.replace('value="2"', 'value="1,2"'),
  ])
    await expect(load(bad)).rejects.toThrow();
});

const texturedUnlit = `<materialx version="1.39" fileprefix="maps/">
  <nodegraph name="NG" fileprefix="sign/">
    <texcoord name="secondary"><input name="index" value="1"/></texcoord>
    <image name="paint" type="color3" colorspace="srgb_texture">
      <input name="file" type="filename" value="color.png"/>
      <input name="texcoord" nodename="secondary"/>
    </image>
    <image name="mask" type="float"><input name="file" type="filename" value="mask.png"/></image>
    <multiply name="tint"><input name="in1" value="2,1,0.5"/><input name="in2" nodename="paint"/></multiply>
    <multiply name="coverage"><input name="in1" nodename="mask"/><input name="in2" value="0.75"/></multiply>
    <output name="out" nodename="tint"/><output name="opacity" nodename="coverage"/>
  </nodegraph>
  <surface_unlit name="backlit"><input name="emission_color" nodegraph="NG"/><input name="opacity" nodegraph="NG" output="opacity"/></surface_unlit>
  <surfacematerial name="front"><input name="surfaceshader" nodename="backlit"/></surfacematerial>
  <surfacematerial name="back"><input name="surfaceshader" nodename="backlit"/></surfacematerial>
</materialx>`;

it("retains shared unlit shader factors, image URLs and independent UV sets", async () => {
  const { materials } = await createMaterialXLoader().load(
    new Response(texturedUnlit),
    "https://example.test/signs/lamp.mtlx",
  );
  expect(materials.map((m) => [m.name, m.shader, m.category])).toEqual([
    ["front", "backlit", "surface_unlit"],
    ["back", "backlit", "surface_unlit"],
  ]);
  for (const surface of materials) {
    expect(Object.fromEntries(surface.inputs)).toEqual({
      emission_color: [2, 1, 0.5],
      opacity: [0.75],
    });
    expect(Object.fromEntries(surface.images!)).toEqual({
      emission_color: {
        url: "https://example.test/signs/maps/sign/color.png",
        colorSpace: "srgb_texture",
        texCoord: 1,
      },
      opacity: {
        url: "https://example.test/signs/maps/sign/mask.png",
        colorSpace: undefined,
        texCoord: 0,
      },
    });
  }
});

it("identifies unsupported image combinations and malformed texture connections", async () => {
  for (const [from, to, error] of [
    ['value="color.png"', 'value=""', /image filename/],
    ['nodename="secondary"', 'nodename="mask"', /texture coordinate input/],
    [
      'name="index" value="1"',
      'name="index" value="2"',
      /texture coordinate set/,
    ],
    [
      'name="in1" value="2,1,0.5"',
      'name="in1" nodename="mask"',
      /one image multiplied/,
    ],
    ['output="opacity"', 'output="missing"', /Missing MaterialX input/],
  ] as const)
    await expect(load(texturedUnlit.replace(from, to))).rejects.toThrow(error);
  await expect(
    load(texturedUnlit.replaceAll("multiply", "add")),
  ).rejects.toThrow(/one image multiplied/);
});

function vectorGraph(nodes: string) {
  return (
    '<materialx version="1.39">' +
    nodes +
    '<standard_surface name="surface"><input name="base_color" nodename="result"/></standard_surface>' +
    '<surfacematerial name="material"><input name="surfaceshader" nodename="surface"/></surfacematerial></materialx>'
  );
}

it("evaluates connected vector geometry and scalar or per-channel mix weights", async () => {
  const cases: [string, number[]][] = [
    [
      '<dotproduct name="result"><input name="in1" value="2,-1"/><input name="in2" value="1,3"/></dotproduct>',
      [-1],
    ],
    [
      '<crossproduct name="result"><input name="in1" value="2,1,0"/><input name="in2" value="1,-3,4"/></crossproduct>',
      [4, -8, -7],
    ],
    [
      '<magnitude name="result"><input name="in" value="1,2,2,4"/></magnitude>',
      [5],
    ],
    [
      '<distance name="result"><input name="in1" value="3,1"/><input name="in2" value="0,-3"/></distance>',
      [5],
    ],
    [
      '<constant name="direction"><input name="value" value="3,4,0"/></constant><normalize name="result"><input name="in" nodename="direction"/></normalize>',
      [0.6, 0.8, 0],
    ],
    [
      '<normalize name="result"><input name="in" value="0.000001,0"/></normalize>',
      [0, 0],
    ],
    [
      '<mix name="result" type="color3"><input name="bg" value=".25,.5,1"/><input name="fg" value="1,3,2"/><input name="mix" value="0,0.5,2"/></mix>',
      [0.25, 1.75, 3],
    ],
    [
      '<mix name="result" type="vector2"><input name="fg" value="4,8"/><input name="mix" value=".25"/></mix>',
      [1, 2],
    ],
    ['<mix name="result" type="color4"/>', [0, 0, 0, 0]],
    [
      '<crossproduct name="result"><input name="in2" value="1,2,3"/></crossproduct>',
      [0, 0, 0],
    ],
    ['<distance name="result"><input name="in2" value="3,4"/></distance>', [5]],
    ['<dotproduct name="result"/>', [0]],
    ['<normalize name="result" type="vector4"/>', [0, 0, 0, 0]],
  ];
  for (const [nodes, expected] of cases) {
    const {
      materials: [surface],
    } = await load(vectorGraph(nodes));
    expect(surface.inputs.get("base_color"), nodes).toEqual(expected);
  }
});

it("validates vector ranks, mix weights and dynamic image connections", async () => {
  for (const nodes of [
    '<crossproduct name="result"><input name="in1" value="0,1"/></crossproduct>',
    '<dotproduct name="result"><input name="in1" value="1,2"/><input name="in2" value="1,2,3"/></dotproduct>',
    '<magnitude name="result"><input name="in" value="1"/></magnitude>',
    '<normalize name="result" type="vector3"><input name="in" value="1,2"/></normalize>',
    '<mix name="result" type="vector3"><input name="mix" value="1,0"/></mix>',
    '<mix name="result" type="float"><input name="bg" value="1,2"/></mix>',
    '<mix name="result" type="matrix33"/>',
  ])
    await expect(load(vectorGraph(nodes))).rejects.toThrow(/component counts/);
  const image =
    '<image name="img"><input name="file" value="map.png"/></image>';
  await expect(
    load(
      vectorGraph(
        image +
          '<normalize name="result"><input name="in" nodename="img"/></normalize>',
      ),
    ),
  ).rejects.toThrow(/constant inputs/);
});
