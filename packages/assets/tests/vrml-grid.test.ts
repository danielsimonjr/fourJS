import { expect, it } from "vitest";
import { createVrmlLoader } from "../src/index.js";
const load = (
  g: string,
  options: Parameters<typeof createVrmlLoader>[0] = {},
) =>
  createVrmlLoader(options).load(
    new Response("#VRML V2.0 utf8\nShape {geometry " + g + "}"),
    "grid.wrl",
  );
const grid =
  "ElevationGrid {xDimension 3 zDimension 2 xSpacing 2 zSpacing 0.5 height [0 1 2 3 4 5] colorPerVertex FALSE color Color {color [1 0 0,0 1 0]} normalPerVertex FALSE normal Normal {vector [0 1 0,0 0 1]} }";
it("builds rectangular row-major terrain, UVs and one color/normal per quad", async () => {
  const g = (await load(grid)).nodes[0].geometry!;
  expect([...g.positions.slice(0, 12)]).toEqual([
    0, 0, 0, 0, 3, 0.5, 2, 4, 0.5, 0, 0, 0,
  ]);
  expect(g.positions.length).toBe(36);
  expect([...g.uvs!.slice(0, 6)]).toEqual([0, 0, 0, 1, 0.5, 1]);
  expect([...g.colors!.slice(20, 28)]).toEqual([1, 0, 0, 1, 0, 1, 0, 1]);
  expect([...g.normals!.slice(15, 21)]).toEqual([0, 1, 0, 0, 0, 1]);
  const manual = (
    await load(
      grid.replace(
        "colorPerVertex FALSE",
        "ccw FALSE texCoord TextureCoordinate {point [0 0,0 0,0 0,1 1,1 1,1 1]} colorPerVertex FALSE",
      ),
    )
  ).nodes[0].geometry!;
  expect([...manual.uvs!.slice(0, 6)]).toEqual([0, 0, 1, 1, 1, 1]);
  expect(
    (await load("ElevationGrid {zDimension 9007199254740991}")).nodes[0]
      .geometry!.positions.length,
  ).toBe(0);
});
it("decodes colored PointSet and all primitive component controls", async () => {
  const p = (
    await load(
      "PointSet {coord Coordinate {point [1 2 3,4 5 6]} color Color {color [1 0 0,0 1 0]}}",
    )
  ).nodes[0].geometry!;
  expect(p.mode).toBe("points");
  expect([...p.colors!]).toEqual([1, 0, 0, 1, 0, 1, 0, 1]);
  expect(p.normals).toBeUndefined();
  expect((await load("Box {}")).nodes[0].primitive).toEqual({
    kind: "Box",
    size: [2, 2, 2],
  });
  expect((await load("Sphere {}")).nodes[0].primitive).toEqual({
    kind: "Sphere",
    radius: 1,
  });
  expect((await load("Cone {bottom FALSE}")).nodes[0].primitive).toMatchObject({
    kind: "Cone",
    radius: 1,
    top: false,
    bottom: false,
    side: true,
  });
  expect(
    (await load("Cylinder {top FALSE bottom TRUE side FALSE}")).nodes[0]
      .primitive,
  ).toMatchObject({ kind: "Cylinder", top: false, bottom: true, side: false });
  for (const g of [
    "Box {size 0 2 2}",
    "Sphere {radius -1}",
    "Cone {height 0}",
    "Cylinder {radius 0}",
    "ElevationGrid {xDimension 1.5}",
    "ElevationGrid {zDimension -1}",
    "ElevationGrid {xDimension -1}",
    "ElevationGrid {zDimension 2.5}",
    "ElevationGrid {xSpacing 0}",
    "ElevationGrid {zSpacing -1}",
    "ElevationGrid {xDimension 2 zDimension 2 height [1]}",
    "ElevationGrid {xDimension 3 zDimension 1 xSpacing 3e38 height [1 1 1]}",
  ])
    await expect(load(g)).rejects.toThrow();
  await expect(
    load("Sphere {}", { maximumDecodedBytes: 2000 }),
  ).rejects.toThrow();
});
