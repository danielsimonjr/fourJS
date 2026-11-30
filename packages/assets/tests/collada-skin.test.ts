import { expect, it } from "vitest";
import {
  createColladaSceneLoader,
  sampleColladaSkin,
  sampleColladaSkinGeometry,
} from "../src/index.js";
const mat = (x: number, y: number) => `1 0 0 ${x} 0 1 0 ${y} 0 0 1 0 0 0 0 1`;
function source(
  id: string,
  kind: string,
  text: string,
  params: string[],
  stride: number,
  count: number,
) {
  return `<source id="${id}"><${kind} id="${id}A" count="${text.split(" ").length}">${text}</${kind}><technique_common><accessor source="#${id}A" stride="${stride}" count="${count}">${params.map((p) => `<param name="${p}"/>`).join("")}</accessor></technique_common></source>`;
}
const geometry = `<library_geometries><geometry id="g"><mesh>${source("p", "float_array", "1 0 0 0 2 0 0 0 3", ["X", "Y", "Z"], 3, 3)}<vertices id="vs"><input semantic="POSITION" source="#p"/></vertices><triangles count="1" material="paint"><input semantic="VERTEX" source="#vs" offset="0"/><p>2 0 1</p></triangles></mesh></geometry></library_geometries>`;
const xml = `<COLLADA>${geometry}<library_controllers><controller id="s"><skin source="#g"><bind_shape_matrix>${mat(2, 0)}</bind_shape_matrix>${source("j", "Name_array", "hip hand", ["JOINT"], 1, 2)}${source("b", "float_array", mat(0, 0) + " " + mat(0, -2), ["TRANSFORM"], 16, 2)}${source("w", "float_array", "1 3", ["WEIGHT"], 1, 2)}<joints><input semantic="JOINT" source="#j"/><input semantic="INV_BIND_MATRIX" source="#b"/></joints><vertex_weights count="3"><input semantic="WEIGHT" source="#w" offset="0"/><input semantic="JOINT" source="#j" offset="2"/><vcount>2 1 0</vcount><v>0 9 0 1 9 1 0 9 -1</v></vertex_weights></skin></controller></library_controllers><library_visual_scenes><visual_scene id="active"><node><translate>4 0 0</translate><node id="rig" sid="hip" type="JOINT"><translate>0 1 0</translate><node sid="hand" type="JOINT"><translate>0 6 0</translate></node></node></node><node sid="hand"/><node><instance_controller url="#s"><skeleton>#rig</skeleton><bind_material><technique_common><instance_material symbol="paint" target="#red"/></technique_common></bind_material></instance_controller></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#active"/></scene></COLLADA>`;
const load = (s: string) =>
  createColladaSceneLoader().load(new Response(s), "test.dae");
it("poses a scoped two-bone rig with a bind shape, inverse binds, original vertex indexing and instance materials", async () => {
  const scene = await load(xml),
    instance = scene.nodes[2].skins[0];
  expect(instance.skin).toBe(scene.skins.get("s"));
  expect(instance.materials.get("paint")).toBe("red");
  expect(instance.skeletons).toEqual(["rig"]);
  // Vertex 0 blends hip (7,1,0) and hand (7,5,0) at 1:3. The other two use the bind shape.
  expect([...sampleColladaSkin(scene, instance, scene.draws[0])]).toEqual([
    2, 0, 3, 7, 4, 0, 2, 2, 0,
  ]);
  scene.nodes[0].children[0].children[0].matrix[13] += 4;
  expect(sampleColladaSkin(scene, instance, scene.draws[0])[4]).toBe(7);
});
it("binds globally unique ID references without explicit skeleton roots", async () => {
  const scene = await load(
    xml
      .replaceAll("Name_array", "IDREF_array")
      .replace("hip hand", "rig finger")
      .replace('sid="hand" type', 'id="finger" type')
      .replace("<skeleton>#rig</skeleton>", "")
      .replace(/<bind_shape_matrix>[^<]*<\/bind_shape_matrix>/, ""),
  );
  expect([
    ...sampleColladaSkin(scene, scene.nodes[2].skins[0], scene.draws[0]),
  ]).toEqual([0, 0, 3, 5, 4, 0, 0, 2, 0]);
});
it("rejects malformed skin channels, accessor shapes, inverse binds and influence tuples", async () => {
  for (const [old, value] of [
    ['source="#g"', 'source="#missing"'],
    ['id="s"', 'id=""'],
    ['name="WEIGHT"', 'name="bad"'],
    ['semantic="INV_BIND_MATRIX"', 'semantic="JOINT"'],
    ['source="#b"', 'source="#missing"'],
    ['id="jA"', 'id="other"'],
    ['count="2">hip', 'count="9">hip'],
    ["hip hand", "hip hip"],
    [">1 3<", ">1 NaN<"],
    [
      'source="#bA" stride="16" count="2"',
      'source="#bA" stride="16" count="1"',
    ],
    ["<bind_shape_matrix>1 ", "<bind_shape_matrix>"],
    ['source="#j" offset="2"', 'source="#w" offset="2"'],
    [">2 1 0<", ">2 1 1<"],
    ["0 9 -1", "0 9 -2"],
    ["0 9 0", "2 9 0"],
  ])
    await expect(load(xml.replace(old, value))).rejects.toThrow(/COLLADA/i);
});
it("diagnoses missing roots, joints, ambiguous joint names and incompatible draws", async () => {
  for (const [old, value] of [
    ["#rig</skeleton>", "#bad</skeleton>"],
    ['sid="hip"', 'sid="bad"'],
    ['sid="hip"', 'sid="hand"'],
  ]) {
    const scene = await load(xml.replace(old, value));
    expect(() =>
      sampleColladaSkin(scene, scene.nodes[2].skins[0], scene.draws[0]),
    ).toThrow();
  }
  const scene = await load(xml),
    instance = scene.nodes[2].skins[0],
    draw = scene.draws[0];
  expect(() =>
    sampleColladaSkin(scene, instance, { ...draw, geometry: "bad" }),
  ).toThrow();
  expect(() =>
    sampleColladaSkin(scene, instance, {
      ...draw,
      positionIndices: Uint32Array.of(0, 1, 99),
    }),
  ).toThrow();
});
it("evaluates morph targets before applying the pose and accepts animated weights", async () => {
  const morph = `<controller id="m"><morph source="#g" method="RELATIVE">${source("t", "IDREF_array", "g", ["MORPH_TARGET"], 1, 1)}${source("mw", "float_array", "0.5", ["MORPH_WEIGHT"], 1, 1)}<targets><input semantic="MORPH_TARGET" source="#t"/><input semantic="MORPH_WEIGHT" source="#mw"/></targets></morph></controller>`;
  const scene = await load(
    xml.replace(
      '<controller id="s"><skin source="#g">',
      morph + '<controller id="s"><skin source="#m">',
    ),
  );
  const instance = scene.nodes[2].skins[0],
    draw = scene.draws[0];
  expect([...sampleColladaSkin(scene, instance, draw)]).toEqual([
    2, 0, 4.5, 7.5, 4, 0, 2, 3, 0,
  ]);
  expect([...sampleColladaSkin(scene, instance, draw, [1])]).toEqual([
    2, 0, 6, 8, 4, 0, 2, 4, 0,
  ]);
});

it("transforms authored normals using the weighted linear map and normalizes bind fallbacks", async () => {
  const scene = await load(xml),
    inst = scene.nodes[2].skins[0],
    draw = scene.draws[0];
  expect(sampleColladaSkinGeometry(scene, inst, draw).normals).toBeUndefined();
  draw.attributes.set("NORMAL", {
    width: 3,
    array: Float32Array.of(1, 1, 0, 1, 1, 0, 1, 1, 0),
  });
  scene.nodes[0].matrix[0] = -2;
  const { normals, positions } = sampleColladaSkinGeometry(scene, inst, draw);
  expect(positions).toEqual(sampleColladaSkin(scene, inst, draw));
  expect(normals![0]).toBeCloseTo(Math.SQRT1_2);
  expect(normals![3]).toBeCloseTo(-1 / Math.sqrt(5));
  expect(normals![4]).toBeCloseTo(2 / Math.sqrt(5));
  scene.nodes[0].matrix[0] = 0;
  expect(
    sampleColladaSkinGeometry(scene, inst, draw).normals!.slice(3, 6),
  ).toEqual(new Float32Array(3));
});
