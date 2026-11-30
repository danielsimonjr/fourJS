import { createUsdLoader } from "@fourjs/assets";
import { expect, it } from "vitest";
import { instantiateUsd } from "../src/index.js";
const load = async (usd: string) =>
  instantiateUsd(
    await createUsdLoader().load(
      new Response("#usda 1.0\n" + usd),
      "shapes.usda",
    ),
  );
it.each([
  ["Cube", "double size=4", [2, 2, 2]],
  ["Sphere", "double radius=.5", [0.5, 0.5, 0.5]],
  ["Cylinder", 'double height=6 token axis="X"', [3, 1, 1]],
  ["Cone", 'double height=4 token axis="Y"', [1, 2, 1]],
  ["Capsule", "double height=4 double radius=1", [1, 1, 3]],
])("matches the schema extent for %s", async (type, props, extent) => {
  const s = await load(
    "def " +
      type +
      ' "P" {' +
      props +
      " color3f[] primvars:displayColor=[(.5,1,0)] float[] primvars:displayOpacity=[.7]}",
  );
  const m = s.meshes[0];
  const pts = m.geometry.positions;
  for (let j = 0; j < 3; j++)
    expect(Math.max(...pts.filter((_, i) => i % 3 === j))).toBeCloseTo(
      extent[j],
    );
  expect(m.material.vertexColors).toBe(true);
  expect(m.material.transparent).toBe(true);
  s.dispose();
});
it.each([
  'def Cylinder "P" {token axis="bad"}',
  'def Cube "P" {double size=-1}',
  'def Sphere "P" {color3f[] primvars:displayColor=[(.1)]}',
])("rejects invalid analytic value %s", async (body) => {
  await expect(load(body)).rejects.toThrow();
});
