import { expect, it } from "vitest";
import { createVrmlLoader } from "@fourjs/assets";
import { instantiateVrml } from "../src/vrml.js";
const make = async (g: string) =>
  instantiateVrml(
    await createVrmlLoader().load(
      new Response(
        "#VRML V2.0 utf8\nShape {appearance Appearance {material Material {emissiveColor 1 0 0}} geometry " +
          g +
          "}",
      ),
      "primitive.wrl",
    ),
  );
it("produces native geometry and respects individual cap flags and cap-only bounds", async () => {
  for (const g of [
    "Box {}",
    "Sphere {}",
    "Cone {}",
    "Cylinder {}",
    "Cylinder {top FALSE bottom FALSE}",
  ]) {
    const inst = await make(g);
    expect(inst.meshes[0].geometry.indices!.length).toBeGreaterThan(20);
    inst.dispose();
  }
  for (const [g, y, verts] of [
    ["Cone {side FALSE}", -1, 48],
    ["Cylinder {side FALSE top FALSE}", -1, 48],
    ["Cylinder {side FALSE bottom FALSE}", 1, 48],
    ["Cylinder {side FALSE top FALSE bottom FALSE}", 0, 0],
  ] as const) {
    const inst = await make(g),
      geom = inst.meshes[0].geometry;
    expect(geom.vertexCount).toBe(verts);
    for (let i = 1; i < geom.positions.length; i += 3)
      expect(geom.positions[i]).toBe(y);
    inst.dispose();
  }
  const skin = await make("Cylinder {top FALSE}");
  expect(skin.meshes[0].geometry.vertexCount).toBe(144);
  skin.dispose();
  const p = await make("PointSet {coord Coordinate {point [0 0 0]}}");
  expect(p.meshes[0].material.unlit).toBe(true);
  expect(p.meshes[0].geometry.mode).toBe("points");
  p.dispose();
});
it("matches r187 vertex positions, normal directions and texture coordinates for round primitives", async () => {
  const { VRMLLoader } = await import("three/addons/loaders/VRMLLoader.js");
  for (const shape of ["Sphere {}", "Cylinder {}", "Cone {}"]) {
    const ref = new VRMLLoader().parse(
      "#VRML V2.0 utf8\nShape {geometry " + shape + "}",
      "",
    ).children[0] as import("three").Mesh;
    const attrs = ref.geometry.attributes,
      native = await make(shape),
      g = native.meshes[0].geometry;
    const key = (v: number[]) => v.map((x) => Math.round(x * 10000)).join(",");
    const expected = new Set<string>();
    for (let i = 0; i < attrs.position.count; i++)
      expected.add(
        key([
          attrs.position.getX(i),
          attrs.position.getY(i),
          attrs.position.getZ(i),
          attrs.normal.getX(i),
          attrs.normal.getY(i),
          attrs.normal.getZ(i),
          attrs.uv.getX(i),
          attrs.uv.getY(i),
        ]),
      );
    const actual = new Set<string>();
    for (let i = 0; i < g.vertexCount; i++)
      actual.add(
        key([
          ...g.positions.slice(3 * i, 3 * i + 3),
          ...g.normals!.slice(3 * i, 3 * i + 3),
          ...g.uvs!.slice(2 * i, 2 * i + 2),
        ]),
      );
    expect(actual).toEqual(expected);
    native.dispose();
    ref.geometry.dispose();
  }
});
it("places rectangular terrain on the VRML97 axes and matches r187 heights and point samples", async () => {
  const { VRMLLoader } = await import("three/addons/loaders/VRMLLoader.js");
  const shape =
    "ElevationGrid {xDimension 3 zDimension 2 xSpacing 2 zSpacing 0.5 height [0 1 2 3 4 5]}";
  const g = (await make(shape)).meshes[0].geometry;
  const reference = new VRMLLoader().parse(
    "#VRML V2.0 utf8\nShape {geometry " + shape + "}",
    "",
  ).children[0] as import("three").Mesh;
  const pos = reference.geometry.attributes.position;
  const nativeSamples = new Set<string>(),
    refSamples = new Set<string>();
  for (let i = 0; i < g.vertexCount; i++)
    nativeSamples.add(
      Array.from(g.positions.slice(3 * i, 3 * i + 3)).join(","),
    );
  // r187 uses the row for X and column for Z. Transform its positions back to VRML97's columns-along-X convention.
  for (let i = 0; i < pos.count; i++)
    refSamples.add([pos.getZ(i) * 4, pos.getY(i), pos.getX(i) / 4].join(","));
  expect(nativeSamples).toEqual(refSamples);
  reference.geometry.dispose();
  g.dispose();
});
