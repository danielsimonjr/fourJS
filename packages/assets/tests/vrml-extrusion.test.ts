import { expect, it } from "vitest";
import { VRMLLoader } from "three/addons/loaders/VRMLLoader.js";
import type { Mesh } from "three";
import { createVrmlLoader } from "../src/index.js";

const text = (fields: string) =>
  "#VRML V2.0 utf8\nShape {geometry Extrusion {" + fields + "}}";
const get = async (fields: string) =>
  (await createVrmlLoader().load(new Response(text(fields)), "sweep.wrl"))
    .nodes[0].geometry!;
it("matches r187 side triangles, winding and crease normals for scaled and rotated sections", async () => {
  for (const ccw of ["TRUE", "FALSE"]) {
    const fields =
      "beginCap FALSE endCap FALSE spine [0 0 0,0 2 0,0 3 0] scale [1 1,0.8 1.5,0.5 0.5] orientation [0 1 0 0,0 1 0 0.6,0 1 0 1.2] creaseAngle 0.75 ccw " +
      ccw;
    const native = await get(fields),
      ref = new VRMLLoader().parse(text(fields), "").children[0] as Mesh;
    const geometry = ref.geometry;
    expect([...native.positions]).toEqual([
      ...geometry.getAttribute("position").array,
    ]);
    const other = geometry.getAttribute("normal").array;
    native.normals!.forEach((v, i) => expect(v).toBeCloseTo(other[i], 5));
    expect(Math.min(...native.uvs!)).toBe(0);
    expect(Math.max(...native.uvs!)).toBe(1);
    geometry.dispose();
  }
});
it("closes both caps, triangulates concave sections and preserves open ribbons", async () => {
  const g = await get("");
  expect(g.positions.length / 3).toBe(36);
  expect(g.solid).toBe(true);
  for (let i = 24; i < 36; i++)
    expect(g.normals![i * 3 + 1]).toBe(i < 30 ? -1 : 1);
  const concave = await get(
    "crossSection [0 0,0 2,1 1,2 2,2 0,0 0] endCap FALSE solid FALSE",
  );
  expect(concave.positions.length / 3).toBe(39);
  expect(concave.solid).toBe(false);
  const open = await get("crossSection [0 0,1 0]");
  expect(open.positions.length).toBe(18);
  const tip = await get("scale [1 1,0 0]");
  expect(tip.positions.length / 3).toBe(30);
  const ccw = await get("crossSection [0 0,1 0,1 1,0 1] beginCap FALSE");
  expect(ccw.positions.length / 3).toBe(24);
});
it("fits horizontal and curved spine frames with finite normals on coincident and closed sections", async () => {
  const horizontal = await get(
    "spine [0 0 0,2 0 0] scale 2 1 orientation 0 1 0 0",
  );
  expect(
    new Set(
      horizontal.positions
        .filter((_, i) => i % 3 === 0)
        .map((x) => Math.round(x)),
    ),
  ).toEqual(new Set([0, 2]));
  for (const spine of [
    "0 0 0,0 1 0,0 1 0,1 2 0,1 2 1",
    "0 0 0,0 1 0,1 1 0,0 0 0",
    "0 0 0,1 0 0,0 0 0",
    "0 0 0,0 -1 0",
  ]) {
    const g = await get("spine [" + spine + "]");
    expect(g.positions.every(Number.isFinite)).toBe(true);
    expect(g.normals!.every(Number.isFinite)).toBe(true);
  }
});
it("rejects malformed sweeps and charges generated rings before allocation", async () => {
  for (const fields of [
    "crossSection [0 1 2]",
    "spine [0 0 0]",
    "spine [0 0 0,0 0 0]",
    "scale 1 2 3",
    "scale -1 1",
    "orientation 0 0 0 1",
    "orientation 1 1",
    "crossSection [3e38 3e38,1 1] scale 2 2",
  ])
    await expect(get(fields)).rejects.toThrow(/Extrusion/);
  const fields =
    "spine [" +
    Array.from({ length: 100 }, (_, i) => "0 " + i + " 0").join(",") +
    "]";
  await expect(
    createVrmlLoader({ maximumDecodedBytes: 20000 }).load(
      new Response(text(fields)),
      "large.wrl",
    ),
  ).rejects.toThrow(/maximumDecodedBytes/);
});
