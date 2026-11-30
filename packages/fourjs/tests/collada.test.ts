import { expect, it } from "vitest";
import { createColladaSceneLoader } from "@fourjs/assets";
import { resolveWorldTransforms, Group } from "@fourjs/scene";
import { instantiateCollada } from "../src/index.js";
const pos =
  '<source id="p"><float_array id="a" count="9">0 0 0 1 0 0 0 1 0</float_array><technique_common><accessor source="#a" count="3" stride="3"><param name="X"/><param name="Y"/><param name="Z"/></accessor></technique_common></source>';
const geometry =
  '<library_geometries><geometry id="g"><mesh>' +
  pos +
  '<vertices id="v"><input semantic="POSITION" source="#p"/></vertices><triangles count="1" material="slot"><input semantic="VERTEX" source="#v" offset="0"/><input semantic="COLOR" source="#p" offset="0"/><input semantic="TEXCOORD" source="#p" offset="0" set="1"/><p>0 1 2</p></triangles></mesh></geometry></library_geometries>';
const material =
  '<library_images><image id="im"><init_from>x.png</init_from></image></library_images><library_effects><effect id="fx"><profile_COMMON><technique><phong><diffuse><texture texture="im" texcoord="uv"/></diffuse><transparent opaque="A_ONE"><color>1 1 1 0.5</color></transparent><shininess><float>30</float></shininess></phong></technique></profile_COMMON></effect></library_effects><library_materials><material id="m"><instance_effect url="#fx"/></material></library_materials>';
const instance =
  '<instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="slot" target="#m"><bind_vertex_input semantic="uv" input_semantic="TEXCOORD" input_set="1"/></instance_material></technique_common></bind_material></instance_geometry>';
const xml =
  '<COLLADA><asset><unit meter="0.01"/><up_axis>Z_UP</up_axis></asset>' +
  geometry +
  material +
  '<library_nodes><node id="part"><translate>0 0 5</translate>' +
  instance +
  '</node></library_nodes><library_visual_scenes><visual_scene id="s"><node><instance_node url="#part"/><instance_node url="#part"/></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>';
it("instantiates shared native meshes with material-selected UVs, authored axes and units", async () => {
  const asset = await createColladaSceneLoader().load(
      new Response(xml),
      "test.dae",
    ),
    inst = instantiateCollada(asset);
  const [a, b] = inst.meshes;
  expect(a.geometry).toBe(b.geometry);
  expect(a.material).toBe(b.material);
  expect([...a.geometry.uvs!]).toEqual([0, 0, 1, 0, 0, 1]);
  expect([...a.geometry.normals!]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  expect(a.geometry.colors![3]).toBe(1);
  expect(a.material.transparent).toBe(true);
  resolveWorldTransforms(inst.scene);
  expect(a.transform.worldMatrix.elements[13]).toBeCloseTo(0.05);
  asset.nodes[0].children[0].matrix[14] = 10;
  inst.syncTransforms();
  resolveWorldTransforms(inst.scene);
  expect(a.transform.worldMatrix.elements[13]).toBeCloseTo(0.1);
  expect(b.transform.worldMatrix.elements[13]).toBeCloseTo(0.05);
  const parent = new Group();
  parent.add(inst.scene);
  inst.dispose();
  expect(inst.scene.parent).toBeNull();
  expect(a.geometry.disposed).toBe(true);
});
it("maps constant color, luminance transparency, line lists and fallback material", async () => {
  const load = (s: string) =>
    createColladaSceneLoader().load(new Response(s), "test.dae");
  const constant = xml
    .replaceAll("phong", "constant")
    .replace(
      '<diffuse><texture texture="im" texcoord="uv"/></diffuse>',
      "<emission><color>0.4 0.2 0.1 1</color></emission>",
    )
    .replace("A_ONE", "RGB_ZERO")
    .replace("1 1 1 0.5", "0.5 0.5 0.5 1")
    .replace("Z_UP", "X_UP")
    .replace('<triangles count="1"', '<lines count="1"')
    .replace("0 1 2</p></triangles>", "1 2</p></lines>");
  const a = instantiateCollada(await load(constant));
  expect(a.meshes[0].material.unlit).toBe(true);
  expect(a.meshes[0].material.transparent).toBe(true);
  expect(a.meshes[0].geometry.mode).toBe("lines");
  a.dispose();
  const asset = await load(
    xml
      .replace(material, "")
      .replaceAll('target="#m"', 'target="#unknown"')
      .replace("Z_UP", "Y_UP"),
  );
  const d = asset.draws[0];
  d.attributes.delete("COLOR_0");
  d.attributes.set("NORMAL", {
    width: 3,
    array: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
  });
  const uvs = Float32Array.of(0, 0, 1, 0, 0, 1);
  d.attributes.set("TEXCOORD_0", { width: 2, array: uvs });
  const b = instantiateCollada(asset);
  expect(b.meshes[0].geometry.uvs).toEqual(uvs);
  expect(b.meshes[0].material.transparent).toBe(false);
  b.dispose();
  d.attributes.set("COLOR_0", {
    width: 4,
    array: new Float32Array(12).fill(1),
  });
  d.attributes.delete("POSITION");
  expect(() => instantiateCollada(asset)).toThrow(/position/);
});
it("keeps separate geometries for different material UV bindings and honors scalar transparency", async () => {
  const asset = await createColladaSceneLoader().load(
    new Response(
      xml.replace(
        "<shininess>",
        "<transparency><float>0.5</float></transparency><shininess>",
      ),
    ),
    "t",
  );
  const g = asset.nodes[0].children[1].geometries[0];
  asset.nodes[0].children[1].geometries = [
    { ...g, textureCoordinates: new Map() },
  ];
  const inst = instantiateCollada(asset);
  expect(inst.meshes[0].geometry).not.toBe(inst.meshes[1].geometry);
  expect(inst.meshes[1].geometry.uvs).toBeUndefined();
  inst.dispose();
});
it("deforms independent morph instances and retains their authored material symbols", async () => {
  const target =
    '<geometry id="target"><mesh>' +
    pos.replace("0 0 0 1 0 0 0 1 0", "0 0 1 1 0 1 0 1 1") +
    '<vertices id="v"><input semantic="POSITION" source="#p"/></vertices></mesh></geometry>';
  const controller =
    '<library_controllers><controller id="bend"><morph source="#g"><source id="ids"><IDREF_array id="names" count="1">target</IDREF_array><technique_common><accessor source="#names" count="1"><param name="MORPH_TARGET"/></accessor></technique_common></source><source id="w"><float_array id="ws" count="1">0.25</float_array><technique_common><accessor source="#ws" count="1"><param name="MORPH_WEIGHT"/></accessor></technique_common></source><targets><input semantic="MORPH_TARGET" source="#ids"/><input semantic="MORPH_WEIGHT" source="#w"/></targets></morph></controller></library_controllers>';
  const asset = await createColladaSceneLoader().load(
    new Response(
      xml
        .replace(
          "</library_geometries>",
          target + "</library_geometries>" + controller,
        )
        .replace(
          '<instance_geometry url="#g">',
          '<instance_controller url="#bend">',
        )
        .replace("</instance_geometry>", "</instance_controller>"),
    ),
    "bend.dae",
  );
  const inst = instantiateCollada(asset),
    [a, b] = inst.meshes;
  expect(inst.morphs).toHaveLength(2);
  expect(a.geometry).not.toBe(b.geometry);
  expect(a.material).toBe(b.material);
  expect(a.geometry.positions[2]).toBe(0.25);
  expect(a.geometry.uvs).toEqual(Float32Array.of(0, 0, 1, 0, 0, 1));
  inst.morphs[0].setWeights([0.75]);
  expect(a.geometry.positions[2]).toBe(0.75);
  expect(b.geometry.positions[2]).toBe(0.25);
  expect(asset.draws[0].attributes.get("POSITION")!.array[2]).toBe(0);
  expect(() => inst.morphs[0].setWeights([])).toThrow();
  expect(() => inst.morphs[0].setWeights([Number.MAX_VALUE])).toThrow(
    /overflow/,
  );
  expect(a.geometry.positions[2]).toBe(0.75);
  inst.dispose();
  expect(a.geometry.disposed).toBe(true);
  expect(b.geometry.disposed).toBe(true);
});
