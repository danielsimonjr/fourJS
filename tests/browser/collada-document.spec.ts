import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";
import { zip } from "../../packages/assets/tests/model-zip.js";

test("matches world vertices, unit conversion and Phong colors from r187 DAE and KMZ parsing", async ({
  page,
}) => {
  const output = await build({
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: {
        entry: fileURLToPath(
          new URL("fixtures/collada-document-page.ts", import.meta.url),
        ),
        formats: ["es"],
      },
    },
  });
  const bundle = Array.isArray(output) ? output[0] : output;
  if (!("output" in bundle)) throw new Error("Missing COLLADA fixture");
  await page.goto("/");
  for (const item of bundle.output)
    if (item.type === "chunk")
      await page.addScriptTag({ type: "module", content: item.code });
  await page.waitForFunction(
    () => typeof window.colladaDocument === "function",
  );
  const xml = `<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset><unit meter="0.25"/><up_axis>Z_UP</up_axis></asset>
  <library_effects><effect id="effect"><profile_COMMON><technique sid="common"><phong>
    <diffuse><color>.2 .4 .6 1</color></diffuse><specular><color>.8 .3 .1 1</color></specular>
  </phong></technique></profile_COMMON></effect></library_effects>
  <library_materials><material id="paint"><instance_effect url="#effect"/></material></library_materials>
  <library_geometries><geometry id="g"><mesh><source id="p"><float_array id="array" count="9">0 0 0 1 0 0 0 1 0</float_array>
    <technique_common><accessor source="#array" count="3" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
    <vertices id="v"><input semantic="POSITION" source="#p"/></vertices>
    <triangles count="1" material="slot"><input semantic="VERTEX" source="#v" offset="0"/><p>0 1 2</p></triangles></mesh></geometry></library_geometries>
  <library_visual_scenes><visual_scene id="world"><node id="placed"><translate>1 2 3</translate><instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="slot" target="#paint"/></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes>
  <scene><instance_visual_scene url="#world"/></scene></COLLADA>`;
  const manifest =
    "<kml><Placemark><Model><Link><href>models/chosen.dae</href></Link></Model></Placemark></kml>";
  const archive = Array.from(
    zip(
      [
        ["other.dae", "<invalid/>"],
        ["doc.kml", manifest],
        ["models/chosen.dae", xml],
      ],
      true,
      true,
    ),
  );
  for (const packed of [undefined, archive]) {
    const actual = await page.evaluate(
      ({ xml, packed }) => window.colladaDocument(xml, packed),
      { xml, packed },
    );
    for (const [values, reference] of [
      [actual.vertices, actual.referenceVertices],
      [actual.color, actual.referenceColor],
      [actual.specular, actual.referenceSpecular],
    ]) {
      expect(values.length).toBe(reference.length);
      for (const [index, value] of values.entries())
        expect(value).toBeCloseTo(reference[index], 6);
    }
    expect(actual.vertices).toHaveLength(9);
    for (const [index, value] of [0.25, 0.75, -0.5].entries())
      expect(actual.vertices[index]).toBeCloseTo(value, 6);
  }
});
