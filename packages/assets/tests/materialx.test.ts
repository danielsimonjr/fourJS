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

it("retains sampled combinations and rejects malformed texture connections", async () => {
  for (const [from, to, error] of [
    ['value="color.png"', 'value=""', /image filename/],
    ['nodename="secondary"', 'nodename="mask"', /texture coordinate input/],
    [
      'name="index" value="1"',
      'name="index" value="2"',
      /texture coordinate set/,
    ],
    ['output="opacity"', 'output="missing"', /Missing MaterialX input/],
  ] as const)
    await expect(load(texturedUnlit.replace(from, to))).rejects.toThrow(error);
  for (const xml of [
    texturedUnlit.replaceAll("multiply", "add"),
    texturedUnlit.replace(
      'name="in1" value="2,1,0.5"',
      'name="in1" nodename="mask"',
    ),
  ]) {
    const surface = (await load(xml)).materials[0];
    expect(surface.expressions?.get("emission_color")?.kind).toBe("math");
    expect(surface.inputs.has("emission_color")).toBe(false);
  }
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
    ['<rgbtohsv name="result" type="color3"/>', [0, 0, 0]],
    [
      '<rgbtohsv name="result"><input name="in" value="-2,-1,-3"/></rgbtohsv>',
      [0, 0, -1],
    ],
    [
      '<rgbtohsv name="result"><input name="in" value="1,0,0.5"/></rgbtohsv>',
      [11 / 12, 1, 1],
    ],
    [
      '<rgbtohsv name="result"><input name="in" value="0,1,0.5"/></rgbtohsv>',
      [5 / 12, 1, 1],
    ],
    [
      '<rgbtohsv name="result"><input name="in" value="0,0.5,1"/></rgbtohsv>',
      [7 / 12, 1, 1],
    ],
    [
      '<hsvtorgb name="result"><input name="in" value="-0.5,1,2"/></hsvtorgb>',
      [0, 2, 2],
    ],
    [
      '<hsvtorgb name="result"><input name="in" value=".25,.00001,2"/></hsvtorgb>',
      [2, 2, 2],
    ],
    [
      '<add name="result" type="color3"><input name="in2" value=".25"/></add>',
      [0.25, 0.25, 0.25],
    ],
    ['<multiply name="result" type="float"/>', [0]],
    [
      '<divide name="result" type="vector2"><input name="in1" value="2,-3"/></divide>',
      [2, -3],
    ],
    ['<rotate2d name="result" type="vector2"/>', [0, 0]],
    [
      '<rotate3d name="result" type="vector3"><input name="in" value="1,2,3"/></rotate3d>',
      [1, 2, 3],
    ],
    ['<invert name="result" type="float"/>', [1]],
    [
      '<modulo name="result" type="float"><input name="in1" value="-.25"/></modulo>',
      [0.75],
    ],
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
    '<rotate2d name="result" type="vector3"/>',
    '<rotate2d name="result" type="vector2"><input name="amount" value="1,2"/></rotate2d>',
    '<rotate3d name="result" type="vector3"><input name="axis" value="0,0,0"/></rotate3d>',
    '<rotate3d name="result" type="vector3"><input name="axis" value="1,0"/></rotate3d>',
    '<rgbtohsv name="result" type="float"/>',
    '<hsvtorgb name="result"><input name="in" value="1,1"/></hsvtorgb>',
  ])
    await expect(load(vectorGraph(nodes))).rejects.toThrow(/component counts/);
  const image =
    '<image name="img"><input name="file" value="map.png"/></image>';
  const surface = (
    await load(
      vectorGraph(
        image +
          '<normalize name="result"><input name="in" nodename="img"/></normalize>',
      ),
    )
  ).materials[0];
  expect(surface.expressions?.get("base_color")).toMatchObject({
    kind: "math",
    operator: "normalize",
    components: 3,
  });
});

it("retains sampled channels, fixed indices and missing combine inputs", async () => {
  const image =
    '<image name="paint" type="color3"><input name="file" value="paint.png"/></image>';
  const mask =
    '<image name="mask" type="float"><input name="file" value="mask.png"/></image>';
  const sampled = `<separate3 name="split"><input name="in" nodename="paint" type="color3"/></separate3>
    <extract name="red" type="float"><input name="in" type="color3" nodename="paint"/></extract>
    <combine3 name="rgb" type="color3"><input name="in1" nodename="split" output="outb"/><input name="in2" nodename="red"/></combine3>
    <combine2 name="result" type="color4"><input name="in1" nodename="rgb"/></combine2>`;
  const surface = (await load(vectorGraph(image + sampled))).materials[0];
  const source = {
    kind: "image",
    components: 3,
    image: { url: "paint.png", texCoord: 0 },
  };
  const zero = { kind: "constant", components: 1, value: [0] };
  expect(surface.expressions?.get("base_color")).toMatchObject({
    kind: "compose",
    components: 4,
    inputs: [
      {
        kind: "compose",
        components: 3,
        inputs: [
          { kind: "channel", source, index: 2 },
          { kind: "channel", source, index: 0 },
          zero,
        ],
      },
      zero,
    ],
  });
  const dynamic =
    '<extract name="result" type="float"><input name="in" type="color3" nodename="paint"/><input name="index" nodename="mask"/></extract>';
  await expect(load(vectorGraph(image + mask + dynamic))).rejects.toThrow(
    /constant index/,
  );
});

it("packs scalar, vector and color channels using their declared defaults", async () => {
  const cases: [string, string, string, number[]][] = [
    ["combine2", "vector2", '<input name="in2" value="2"/>', [0, 2]],
    [
      "combine2",
      "color4",
      '<input name="in1" value=".2,.4,.6"/>',
      [0.2, 0.4, 0.6, 0],
    ],
    ["combine2", "vector4", '<input name="in2" value=".7"/>', [0, 0, 0, 0.7]],
    ["combine2", "vector4", '<input name="in2" value="4,5"/>', [0, 0, 4, 5]],
    ["combine3", "color3", '<input name="in3" value=".4"/>', [0, 0, 0.4]],
    ["combine3", "vector3", '<input name="in2" value=".5"/>', [0, 0.5, 0]],
    ["combine4", "color4", '<input name="in2" value=".7"/>', [0, 0.7, 0, 0]],
    ["combine4", "vector4", '<input name="in4" value=".6"/>', [0, 0, 0, 0.6]],
  ];
  for (const [kind, type, inputs, expected] of cases) {
    const xml = vectorGraph(
      `<${kind} name="result" type="${type}">${inputs}</${kind}>`,
    );
    expect((await load(xml)).materials[0].inputs.get("base_color")).toEqual(
      expected,
    );
  }
  const paired =
    '<combine2 name="result" nodedef="ND_combine2_vector4VV"><input name="in1" value="2,3"/></combine2>';
  expect(
    (await load(vectorGraph(paired))).materials[0].inputs.get("base_color"),
  ).toEqual([2, 3, 0, 0]);
});

it("reads vector, color and serialized matrix columns by a connected index", async () => {
  for (const [source, result, numbers, expected] of [
    ["vector2", "float", "1,2", [2]],
    ["vector3", "float", "1,2,3", [2]],
    ["color3", "float", "3,5,7", [5]],
    ["vector4", "float", "1,2,3,4", [2]],
    ["color4", "float", "5,6,7,8", [6]],
    ["matrix33", "vector3", "1,2,3,4,5,6,7,8,9", [4, 5, 6]],
    [
      "matrix44",
      "vector4",
      "1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16",
      [5, 6, 7, 8],
    ],
  ] as const) {
    const nodes = `<constant name="index" type="integer"><input name="value" value="1"/></constant>
      <extract name="result" type="${result}"><input name="in" type="${source}" value="${numbers}"/>
      <input name="index" nodename="index"/></extract>`;
    expect(
      (await load(vectorGraph(nodes))).materials[0].inputs.get("base_color"),
    ).toEqual(expected);
  }
  const defaults = '<extract name="result" nodedef="ND_extract_matrix33"/>';
  expect(
    (await load(vectorGraph(defaults))).materials[0].inputs.get("base_color"),
  ).toEqual([0, 0, 0]);
});

it("preserves independent named and default outputs of shared graph nodes", async () => {
  for (const [kind, type, values, last] of [
    ["separate2", "vector2", ".2,.5", "outy"],
    ["separate3", "vector3", ".2,.3,.5", "outz"],
    ["separate3", "color3", ".2,.3,.5", "outb"],
    ["separate4", "vector4", ".2,.3,.4,.5", "outw"],
    ["separate4", "color4", ".2,.3,.4,.5", "outa"],
  ]) {
    const graph = `<nodegraph name="palette"><${kind} name="split" type="multioutput"><input name="in" type="${type}" value="${values}"/></${kind}>
      <output name="last" nodename="split" output="${last}"/><output name="first" nodename="split"/></nodegraph>
      <combine3 name="result" type="color3"><input name="in1" nodegraph="palette" output="last"/>
      <input name="in2" nodegraph="palette" output="first"/><input name="in3" nodegraph="palette" output="last"/></combine3>`;
    expect(
      (await load(vectorGraph(graph))).materials[0].inputs.get("base_color"),
    ).toEqual([0.5, 0.2, 0.5]);
  }
  const direct =
    '<constant name="color" type="color3"><input name="value" value=".1,.3,.7"/></constant>' +
    '<combine2 name="result" type="vector2"><input name="in1" nodename="color" output="outb"/><input name="in2" nodename="color" output="outx"/></combine2>';
  expect(
    (await load(vectorGraph(direct))).materials[0].inputs.get("base_color"),
  ).toEqual([0.7, 0.1]);
});

it("infers omitted signatures from connected constants and applies zero defaults", async () => {
  for (const [graph, expected] of [
    [
      '<extract name="result"><input name="in" value="9,8,7,6"/></extract>',
      [9],
    ],
    [
      '<extract name="result"><input name="in" value="1,2,3,4,5,6,7,8,9"/></extract>',
      [1, 2, 3],
    ],
    ['<extract name="result" type="vector4"/>', [0, 0, 0, 0]],
    ['<extract name="result" type="vector3"/>', [0, 0, 0]],
    ['<extract name="result"/>', [0]],
    ['<separate4 name="result"/>', [0]],
    [
      '<combine2 name="result"><input name="in1" value="1,2"/></combine2>',
      [1, 2, 0, 0],
    ],
    ['<combine2 name="result" nodedef="ND_combine2_vector4VF"/>', [0, 0, 0, 0]],
    ['<combine2 name="result" nodedef="ND_combine2_color4CF"/>', [0, 0, 0, 0]],
  ] as const)
    expect(
      (await load(vectorGraph(graph))).materials[0].inputs.get("base_color"),
    ).toEqual(expected);
});

it("rejects malformed routing ranks, indices and requested channels", async () => {
  for (const node of [
    '<combine2 name="result" type="color4"><input name="in1" value="1,2"/></combine2>',
    '<combine3 name="result" type="vector4"/>',
    '<combine2 name="result" type="matrix44"/>',
    '<combine2 name="result" type="color2"/>',
    '<extract name="result"><input name="in" type="integer" value="1"/></extract>',
    '<extract name="result"><input name="in" value="1,2,3,4,5"/></extract>',
    '<extract name="result"><input name="in" type="matrix33" value="1,2,3"/></extract>',
    '<extract name="result"><input name="index" value="-1"/></extract>',
    '<extract name="result"><input name="index" value="0,1"/></extract>',
    '<extract name="result"><input name="in" type="vector2" value="1,2"/><input name="index" value="2"/></extract>',
    '<extract name="result" nodedef="ND_extract_vector2"><input name="index" value="2"/></extract>',
    '<extract name="result"><input name="index" value="0.5"/></extract>',
    '<extract name="result" type="vector3"><input name="in" value="1,2,3"/></extract>',
    '<separate3 name="result"><input name="in" value="1,2"/></separate3>',
  ])
    await expect(load(vectorGraph(node))).rejects.toThrow(/Invalid MaterialX/);
  const node = '<separate2 name="result"/>';
  for (const output of ["outz", "unknown"])
    await expect(
      load(
        vectorGraph(node).replace(
          'nodename="result"',
          `nodename="result" output="${output}"`,
        ),
      ),
    ).rejects.toThrow(/channel/);
  const image =
    '<image name="result" type="color3"><input name="file" value="a.png"/></image>';
  const routed = (
    await load(
      vectorGraph(image).replace(
        'nodename="result"',
        'nodename="result" output="outb"',
      ),
    )
  ).materials[0];
  expect(routed.expressions?.get("base_color")).toMatchObject({
    kind: "channel",
    index: 2,
    components: 1,
  });
});

it("retains MaterialX procedural coordinates and typed default endpoints", async () => {
  const expr = async (kind: string, type: string, ports = "") =>
    (
      await load(
        vectorGraph(`<${kind} name="result" type="${type}">${ports}</${kind}>`),
      )
    ).materials[0].expressions?.get("base_color");
  for (const op of ["ramplr", "ramptb", "ramp4", "splitlr", "splittb"]) {
    const node = await expr(op, "color3");
    expect(node).toMatchObject({
      kind: "coordinate",
      operator: op,
      components: 3,
    });
    if (node?.kind !== "coordinate")
      throw new Error("Missing coordinate operation");
    expect(node.inputs).toContainEqual({ kind: "uv", index: 0, components: 2 });
    expect(node.inputs[0]).toMatchObject({ value: [0, 0, 0] });
    if (op.startsWith("split"))
      expect(node.inputs.at(-1)).toMatchObject({ value: [0.5] });
  }
  expect(await expr("place2d", "vector2")).toMatchObject({
    inputs: [
      { value: [0, 0] },
      { value: [0, 0] },
      { value: [1, 1] },
      { value: [0] },
      { value: [0, 0] },
      { value: [0] },
    ],
  });
  for (const clock of ["time", "frame"]) {
    expect(await expr(clock, "float")).toMatchObject({
      kind: clock,
      components: 1,
    });
    await expect(expr(clock, "color3")).rejects.toThrow(/float output/);
  }
  expect(await expr("heighttonormal", "vector3")).toMatchObject({
    operator: "heighttonormal",
    inputs: [{ value: [0] }, { value: [1] }, { kind: "uv", index: 0 }],
  });
  await expect(expr("heighttonormal", "color3")).rejects.toThrow(/output type/);
  await expect(
    expr("heighttonormal", "vector3", '<input name="scale" value="1,2"/>'),
  ).rejects.toThrow(/width/);
  await expect(expr("ramplr", "matrix33")).rejects.toThrow(/output type/);
  await expect(expr("place2d", "color3")).rejects.toThrow(/output type/);
  await expect(
    expr("splitlr", "float", '<input name="center" value="0,1"/>'),
  ).rejects.toThrow(/width/);
  await expect(
    expr("texcoord", "vector2", '<input name="index" value="3"/>'),
  ).rejects.toThrow(/coordinate set/);
});
