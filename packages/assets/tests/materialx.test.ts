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
