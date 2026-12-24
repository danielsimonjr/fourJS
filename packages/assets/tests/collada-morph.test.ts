import { expect, it } from "vitest";
import { createColladaSceneLoader, sampleColladaMorph } from "../src/index.js";
function source(
  id: string,
  type: string,
  values: string,
  count: number,
  stride: number,
  params: string[],
) {
  const fields = params.map((name) => '<param name="' + name + '"/>').join("");
  return (
    '<source id="' +
    id +
    '"><' +
    type +
    ' id="' +
    id +
    '-a" count="' +
    values.split(" ").length +
    '">' +
    values +
    "</" +
    type +
    '><technique_common><accessor source="#' +
    id +
    '-a" stride="' +
    stride +
    '" count="' +
    count +
    '">' +
    fields +
    "</accessor></technique_common></source>"
  );
}
function geometry(id: string, values: string, face: string) {
  return (
    '<geometry id="' +
    id +
    '"><mesh>' +
    source(id + "-p", "float_array", values, 3, 3, ["X", "Y", "Z"]) +
    '<vertices id="v"><input semantic="POSITION" source="#' +
    id +
    '-p"/></vertices>' +
    face +
    "</mesh></geometry>"
  );
}
const face =
  '<triangles count="1"><input semantic="VERTEX" source="#v" offset="0"/><p>2 0 1</p></triangles>';
const controller =
  '<controller id="controller"><morph source="#base" method="NORMALIZED">' +
  source("ids", "IDREF_array", "unused target", 1, 2, ["", "MORPH_TARGET"]) +
  source("weights", "float_array", "0.5", 1, 1, ["MORPH_WEIGHT"]) +
  '<targets><input semantic="MORPH_TARGET" source="#ids"/><input semantic="MORPH_WEIGHT" source="#weights"/></targets></morph></controller>';
const xml =
  "<COLLADA><library_geometries>" +
  geometry("base", "0 0 0 2 0 0 0 2 0", face) +
  geometry("target", "0 0 2 4 0 4 0 4 6", "") +
  "</library_geometries><library_controllers>" +
  controller +
  '</library_controllers><library_visual_scenes><visual_scene id="s"><node><instance_controller url="#controller"/></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>';
const load = (s: string) =>
  createColladaSceneLoader().load(new Response(s), "m.dae");
it.each([
  ["NORMALIZED", [0, 3, 3, 0, 0, 1, 3, 0, 2]],
  ["RELATIVE", [0, 4, 3, 0, 0, 1, 4, 0, 2]],
] as const)(
  "samples %s indexed geometry even when a target has no faces",
  async (method, expected) => {
    const s = await load(xml.replace("NORMALIZED", method)),
      m = s.nodes[0].morphs[0],
      d = s.draws[0];
    expect(s.morphs.get("controller")).toBe(m);
    expect([...sampleColladaMorph(m, d)]).toEqual(expected);
    expect(sampleColladaMorph(m, d, [0])).toEqual(
      d.attributes.get("POSITION")!.array,
    );
    expect(() => sampleColladaMorph(m, d, [])).toThrow();
    expect(() => sampleColladaMorph(m, d, [NaN])).toThrow();
  },
);
it("rejects invalid targets, sources, accessors, controller methods and weights", async () => {
  for (const [a, b] of [
    ["unused target", "unused absent"],
    ['source="#ids"', 'source="#missing"'],
    ['method="NORMALIZED"', 'method="invalid"'],
    ["0.5</float_array>", "NaN</float_array>"],
    ["unused target</IDREF_array>", "unused</IDREF_array>"],
    ['stride="2" count="1"', 'stride="1" count="1"'],
    ['source="#ids-a"', 'source="#none"'],
  ])
    await expect(load(xml.replace(a, b))).rejects.toThrow();
});

it("charges every repeated mention of a morph target against the decoded byte budget", async () => {
  const vertices = 30_000;
  const points = "1 2 3 ".repeat(vertices).trim();
  const big = (id: string, faces: string) =>
    geometry(id, points, faces).replace(
      'stride="3" count="3"',
      'stride="3" count="' + vertices + '"',
    );
  const document = (mentions: number) =>
    "<COLLADA><library_geometries>" +
    big("base", face) +
    big("target", "") +
    '</library_geometries><library_controllers><controller id="controller"><morph source="#base">' +
    source(
      "ids",
      "IDREF_array",
      "target ".repeat(mentions).trim(),
      mentions,
      1,
      ["MORPH_TARGET"],
    ) +
    source(
      "weights",
      "float_array",
      "0 ".repeat(mentions).trim(),
      mentions,
      1,
      ["MORPH_WEIGHT"],
    ) +
    '<targets><input semantic="MORPH_TARGET" source="#ids"/><input semantic="MORPH_WEIGHT" source="#weights"/></targets></morph></controller>' +
    '</library_controllers><library_visual_scenes><visual_scene id="s"><node><instance_controller url="#controller"/></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>';
  const few = await load(document(3));
  expect(few.morphs.get("controller")!.targets).toHaveLength(3);
  await expect(load(document(20_000))).rejects.toMatchObject({
    code: "UNTRUSTED_INPUT_REJECTED",
    message: expect.stringContaining("maximumDecodedBytes"),
  });
});
