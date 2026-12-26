import { expect, it } from "vitest";
import {
  applyColladaTransformAnimation,
  createColladaSceneLoader,
} from "../src/index.js";
const fixture =
  '<COLLADA><asset><unit meter="0.01"/><up_axis>Z_UP</up_axis></asset><library_nodes><node id="part" sid="bone" type="JOINT"><matrix>1 0 0 4 0 1 0 5 0 0 1 6 0 0 0 1</matrix><instance_geometry url="#mesh"><bind_material><technique_common><instance_material symbol="body" target="#steel"/></technique_common></bind_material></instance_geometry></node></library_nodes><library_visual_scenes><visual_scene id="empty"/><visual_scene id="active"><node name="assembly"><translate>1 2 3</translate><rotate>0 0 2 90</rotate><scale>2 3 4</scale><instance_node url="#part"/><node><instance_node url="#part"/></node></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#active"/></scene></COLLADA>';
const load = (xml: string) =>
  createColladaSceneLoader().load(new Response(xml), "test.dae");
it("resolves the active scene, library instances, transforms and per-instance material symbols", async () => {
  const { scene, metersPerUnit, upAxis, nodes } = await load(fixture);
  expect([scene, metersPerUnit, upAxis]).toEqual(["active", 0.01, "Z_UP"]);
  const [root] = nodes;
  expect(Array.from(root.matrix, (n) => (Math.abs(n) < 1e-8 ? 0 : n))).toEqual([
    0, 2, 0, 0, -3, 0, 0, 0, 0, 0, 4, 0, 1, 2, 3, 1,
  ]);
  const [a, b] = root.children;
  expect(a.matrix.slice(12, 15)).toEqual(Float32Array.of(4, 5, 6));
  expect(a.geometries[0].materials.get("body")).toBe("steel");
  expect(a.joint).toBe(true);
  expect(a.sid).toBe("bone");
  expect(b.children[0]).toEqual(a);
  expect(b.children[0]).not.toBe(a);
});
it("validates scene and node references, cycles and authored transforms", async () => {
  for (const [old, value] of [
    ['url="#active"', 'url="#missing"'],
    ['url="#part"', 'url="#missing"'],
    ["<matrix>", '<instance_node url="#part"/><matrix>'],
    ['<node name="assembly">', '<node id="part">'],
    ["0 0 2 90", "0 0 0 90"],
    ["<scale>2 3 4", "<scale>1 2"],
    ["Z_UP", "Q_UP"],
    ['meter="0.01"', 'meter="0"'],
  ])
    await expect(load(fixture.replace(old, value))).rejects.toThrow();
  expect((await load(fixture.replace(/<asset>.*?<\/asset>/, ""))).upAxis).toBe(
    "Y_UP",
  );
});
it("builds a local camera basis from an eye, target and non-orthogonal up vector", async () => {
  const xml = fixture.replace(
    /<translate>.*?<\/scale>/,
    "<lookat>2 0 0 0 0 0 1 2 0</lookat>",
  );
  expect(Array.from((await load(xml)).nodes[0].matrix, (n) => n || 0)).toEqual([
    0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 2, 0, 0, 1,
  ]);
  for (const values of ["1 0 0", "2 0 0 2 0 0 0 1 0", "2 0 0 0 0 0 1 0 0"])
    await expect(
      load(xml.replace("2 0 0 0 0 0 1 2 0", values)),
    ).rejects.toThrow();
});
it("composes a skew in authored order and normalizes the two axes", async () => {
  const transform = (values: string) =>
    fixture.replace(
      /<rotate>.*?<\/scale>/,
      `<skew>${values}</skew><scale>2 3 4</scale>`,
    );
  const matrix = (await load(transform("-45 0 3 0 4 0 0"))).nodes[0].matrix;
  expect(Array.from(matrix)).toEqual([
    2, 0, 0, 0, -3, 3, 0, 0, 0, 0, 4, 0, 1, 2, 3, 1,
  ]);
  for (const invalid of ["0", "90 1 0 0 0 1 0", "30 0 0 0 1 0 0"])
    await expect(load(transform(invalid))).rejects.toThrow();
});

it("animates the skew angle independently of its two axes", async () => {
  const scene = await load(
    fixture
      .replace(
        '<node name="assembly">',
        '<node id="assembly"><skew sid="shear">0 1 0 0 0 1 0</skew>',
      )
      .replace(/<translate>.*?<\/scale>/, ""),
  );
  applyColladaTransformAnimation(
    scene,
    {
      id: "tilt",
      name: "tilt",
      start: 0,
      end: 1,
      tracks: [
        {
          target: "assembly/shear.ANGLE",
          times: Float64Array.of(0, 1),
          values: Float32Array.of(0, 45),
          width: 1,
          interpolation: ["LINEAR", "LINEAR"],
        },
      ],
    },
    1,
  );
  expect(scene.nodes[0].matrix[1]).toBeCloseTo(1);
});

it("resolves 128 levels of local node instances", async () => {
  const definitions = Array.from(
    { length: 126 },
    (_, i) => `<node id="n${i}"><instance_node url="#n${i + 1}"/></node>`,
  ).join("");
  const { nodes } = await load(
    `<COLLADA><library_nodes>${definitions}<node id="n126" type="JOINT"/></library_nodes>
     <library_visual_scenes><visual_scene id="active">
     <node><instance_node url="#n0"/></node></visual_scene></library_visual_scenes>
     <scene><instance_visual_scene url="#active"/></scene></COLLADA>`,
  );
  let node = nodes[0];
  for (let i = 1; i < 128; i++) node = node.children[0];
  expect(node.id).toBe("n126");
  expect(node.joint).toBe(true);
});
