import { expect, it } from "vitest";
import { createColladaSceneLoader } from "@fourjs/assets";
import { instantiateCollada } from "../src/collada.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function documentFor(diffuse, placement = "1") {
  return `<COLLADA version="1.4.1"><asset><unit meter="1"/><up_axis>Y_UP</up_axis></asset><library_images><image id="i"><init_from>ink.png</init_from></image></library_images><library_effects><effect id="e"><profile_COMMON><technique><phong>
 <diffuse>${diffuse}</diffuse><emission><color>.2 .4 .8 1</color></emission><specular><color>.9 .6 .3 1</color></specular>
 </phong><extra><technique profile="GOOGLEEARTH"><double_sided>${placement}</double_sided></technique></extra></technique></profile_COMMON></effect></library_effects>
 <library_materials><material id="m"><instance_effect url="#e"/></material></library_materials>
 <library_geometries><geometry id="g"><mesh><source id="p"><float_array id="a" count="9">0 0 0 1 0 0 0 1 0</float_array><technique_common><accessor source="#a" count="3" stride="3"><param name="X"/><param name="Y"/><param name="Z"/></accessor></technique_common></source><vertices id="v"><input semantic="POSITION" source="#p"/></vertices><triangles count="1" material="m"><input semantic="VERTEX" source="#v" offset="0"/><p>0 1 2</p></triangles></mesh></geometry></library_geometries>
 <library_visual_scenes><visual_scene id="s"><node><instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="m" target="#m"/></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>`;
}
const parse = (text) => createColladaSceneLoader().parse(text);
it("matches r187 diffuse, specular and emissive channels in working space and double-sided selection", async () => {
  for (const side of [0, 1]) {
    const scene = instantiateCollada(
      await parse(documentFor("<color>.15 .5 .75 1</color>", side)),
    );
    const actual = scene.meshes[0].material,
      expected = recording(`double_sided ${side}`);
    for (const [a, e] of [
      [actual.baseColor, expected.color],
      [actual.specularColor, expected.specular],
      [actual.emissive, expected.emissive],
    ])
      e.forEach((c, i) => expect(a[i]).toBeCloseTo(c, 6));
    expect(actual.side).toBe(expected.double ? "double" : "front");
    scene.dispose();
  }
});
const texture = (fields) =>
  `<texture texture="i"><extra><technique profile="MAYA">${fields}</technique></extra></texture>`;
it("matches r187 map placement with mirrored tiling, axis wrapping and offsets", async () => {
  const effect = documentFor(
    texture(
      "<wrapU>TRUE</wrapU><wrapV>false</wrapV><offsetU>.25</offsetU><offsetV>-.125</offsetV><repeatU>-2</repeatU><repeatV>3</repeatV>",
    ),
  );
  const ref = recording("map placement");
  const asset = await parse(effect),
    map = asset.materials.get("m").channels.get("diffuse");
  expect(map.wrapS).toBe(ref.wrapS);
  expect(map.wrapT).toBe(ref.wrapT);
  const scene = instantiateCollada(asset);
  const r = scene.meshes[0].material.textureTransformRows;
  for (const [u, v] of [
    [0, 0],
    [1, 1],
    [0.25, 0.75],
  ]) {
    expect([(1 + r[0]) * u + r[2], (1 + r[5]) * v + r[6]]).toEqual([
      ref.repeat[0] * u + ref.offset[0],
      ref.repeat[1] * v + ref.offset[1],
    ]);
  }
  scene.dispose();
});
