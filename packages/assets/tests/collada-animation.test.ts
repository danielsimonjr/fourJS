import { expect, it } from "vitest";
import {
  applyColladaTransformAnimation,
  createColladaSceneLoader,
  sampleColladaTrack,
} from "../src/index.js";
function src(
  id: string,
  type: string,
  words: string[],
  param: string,
  stride = 1,
) {
  return (
    '<source id="' +
    id +
    '"><' +
    type +
    ' id="' +
    id +
    '-v" count="' +
    words.length +
    '">' +
    words.join(" ") +
    "</" +
    type +
    '><technique_common><accessor source="#' +
    id +
    '-v" count="3" stride="' +
    stride +
    '"><param name="value" type="' +
    param +
    '"/></accessor></technique_common></source>'
  );
}
const anim =
  '<animation id="parent"><animation id="walk">' +
  src("t", "float_array", ["0", "1", "2"], "float") +
  src(
    "v",
    "float_array",
    ["1", "2", "3", "0", "5", "6", "7", "0", "9", "10", "11", "0"],
    "float3",
    4,
  ) +
  src("i", "Name_array", ["STEP", "LINEAR", "LINEAR"], "name") +
  '<sampler id="s"><input semantic="INPUT" source="#t"/><input semantic="OUTPUT" source="#v"/><input semantic="INTERPOLATION" source="#i"/></sampler><channel source="#s" target="node/location"/></animation></animation>';
const clip =
  '<library_animation_clips><animation_clip id="loop" name="Walk" start="0.25" end="1.75"><instance_animation url="#parent"/><instance_animation url="#walk"/></animation_clip></library_animation_clips>';
const xml =
  "<COLLADA><library_animations>" +
  anim +
  "</library_animations>" +
  clip +
  '<library_visual_scenes><visual_scene id="scene"><node id="node"><translate sid="location">0 0 0</translate></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#scene"/></scene></COLLADA>';
const load = (s: string) =>
  createColladaSceneLoader().load(new Response(s), "test.dae");
it("groups nested animations and samples padded vector channels across step and linear keys", async () => {
  const s = await load(xml),
    [c] = s.animations,
    [t] = c.tracks;
  expect(c.tracks).toHaveLength(1);
  expect([c.name, c.start, c.end, t.target]).toEqual([
    "Walk",
    0.25,
    1.75,
    "node/location",
  ]);
  for (const [time, expected] of [
    [-1, [1, 2, 3]],
    [0.5, [1, 2, 3]],
    [1, [5, 6, 7]],
    [1.5, [7, 8, 9]],
    [3, [9, 10, 11]],
  ] as const)
    expect([...sampleColladaTrack(t, time)]).toEqual(expected);
  expect(() => sampleColladaTrack(t, NaN)).toThrow();
  const fallback = await load(
    xml
      .replace(clip, "")
      .replace('<input semantic="INTERPOLATION" source="#i"/>', ""),
  );
  expect([fallback.animations[0].start, fallback.animations[0].end]).toEqual([
    0, 2,
  ]);
  expect([
    ...sampleColladaTrack(fallback.animations[0].tracks[0], 0.5),
  ]).toEqual([3, 4, 5]);
});
it("rejects bad track data, samplers, clip references and ranges", async () => {
  for (const [a, b] of [
    ["0 1 2", "0 0 2"],
    ["STEP LINEAR LINEAR", "STEP BAD LINEAR"],
    ['source="#s"', 'source="#missing"'],
    ['url="#walk"', 'url="#missing"'],
    ['end="1.75"', 'end="-2"'],
    ['source="#v-v"', 'source="#no"'],
    ['source="#t"', 'source="#absent"'],
    ['type="float3"', 'type="float9"'],
    ['stride="4"', 'stride="2"'],
    ['id="walk"', 'id="parent"'],
  ])
    await expect(load(xml.replace(a, b))).rejects.toThrow();
});
it("applies whole, component and matrix element channels atomically", async () => {
  const scene = await load(
    xml.replace(
      "</translate>",
      '</translate><matrix sid="m">1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1</matrix>',
    ),
  );
  const c = scene.animations[0],
    t = c.tracks[0],
    scalar = { ...t, width: 1, values: Float32Array.of(1, 3, 5) };
  const clip = {
    ...c,
    tracks: [
      t,
      { ...scalar, target: "node/location.X" },
      { ...scalar, target: "node/m(2)(3)" },
    ],
  };
  expect(applyColladaTransformAnimation(scene, clip, 1)).toBe(1);
  expect([...scene.nodes[0].matrix.slice(12, 15)]).toEqual([3, 6, 10]);
  for (const target of ["node/m(4)(3)", "node/location(4)", "node/m"]) {
    expect(() =>
      applyColladaTransformAnimation(
        scene,
        { ...c, tracks: [t, { ...scalar, target }] },
        0,
      ),
    ).toThrow();
    expect([...scene.nodes[0].matrix.slice(12, 15)]).toEqual([3, 6, 10]);
  }
});
it("inverts Bezier key time before evaluating independently curved vector components", async () => {
  const data = (id: string, values: number[]) =>
    src(id, "float_array", values.map(String), "float4", 4);
  const tangents =
    data("incoming", [0, 1, 0, 2, 0.7, 7, 0.8, 9, 2, 9, 2, 10]) +
    data("outgoing", [0.1, 3, 0.4, 4, 1, 5, 1, 6, 2, 9, 2, 10]);
  const controls =
    '<input semantic="IN_TANGENT" source="#incoming"/><input semantic="OUT_TANGENT" source="#outgoing"/>';
  const document = xml
    .replace(
      src(
        "v",
        "float_array",
        ["1", "2", "3", "0", "5", "6", "7", "0", "9", "10", "11", "0"],
        "float3",
        4,
      ),
      src("v", "float_array", ["1", "2", "5", "6", "9", "10"], "float2", 2),
    )
    .replace('<sampler id="s">', tangents + '<sampler id="s">' + controls)
    .replace("STEP LINEAR LINEAR", "BEZIER LINEAR LINEAR");
  const [track] = (await load(document)).animations[0].tracks;
  expect(sampleColladaTrack(track, 0.425)[0]).toBeCloseTo(
    (1 + 3 * 3 + 3 * 7 + 5) / 8,
    6,
  );
  expect(sampleColladaTrack(track, 0.575)[1]).toBeCloseTo(
    (2 + 3 * 4 + 3 * 9 + 6) / 8,
    6,
  );
  expect([...sampleColladaTrack(track, 0)]).toEqual([1, 2]);
  expect([...sampleColladaTrack(track, 1.5)]).toEqual([7, 8]);
  const shared =
    src(
      "incoming",
      "float_array",
      ["0", "1", "2", "0.7", "7", "9", "2", "9", "10"],
      "float3",
      3,
    ) +
    src(
      "outgoing",
      "float_array",
      ["0.1", "3", "4", "1", "5", "6", "2", "9", "10"],
      "float3",
      3,
    );
  const [sharedTrack] = (await load(document.replace(tangents, shared)))
    .animations[0].tracks;
  expect([...sampleColladaTrack(sharedTrack, 0.425)]).toEqual([4.5, 5.875]);
  expect(() =>
    sampleColladaTrack({ ...track, incoming: undefined }, 0.5),
  ).toThrow(/controls/);
  await expect(
    load(document.replace('type="float4"', 'type="float2"')),
  ).rejects.toThrow(/dimensions/);
  for (const [from, to] of [
    ["0.7 7", "1.1 7"],
    ["0.7 7", "NaN 7"],
    ['source="#outgoing"', 'source="#absent"'],
  ])
    await expect(load(document.replace(from, to))).rejects.toThrow();
});
