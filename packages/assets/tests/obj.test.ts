import { describe, expect, it } from "vitest";
import { createObjLoader } from "../src/index.js";

const quad = `v 0 0 0
v 2 0 0
v 2 1 0
v 0 1 0`;

describe("Wavefront OBJ polygon mesh loading", () => {
  it("triangulates a quad in r187 order with independent relative position, UV and normal indices", async () => {
    const text = `${quad}
vt 0
vt 1 0 0
vt 1 1
vt 0 1
vn 0 0 -1
f -4/-1/-1 -3/-2/-1 \\
-2/-3/-1 -1/-4/-1 # quad`;
    const mesh = await createObjLoader().load(
      new Response(text.replaceAll("\n", "\r\n")),
      "quad.obj",
    );
    expect([...mesh.positions]).toEqual([
      0, 0, 0, 2, 0, 0, 2, 1, 0, 0, 0, 0, 2, 1, 0, 0, 1, 0,
    ]);
    expect([...mesh.uvs!]).toEqual([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0]);
    expect([...mesh.normals]).toEqual([
      0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
    ]);
  });

  it("preserves material libraries, objects, group membership and contiguous material spans", async () => {
    const mesh = await createObjLoader().load(
      new Response(`mtllib first.mtl second.mtl
${quad}
o roof
g top building
usemtl copper patina
s off
f 1 2 3
s 2
g back
usemtl slate
f 1 3 4`),
      "house.obj",
    );
    expect(mesh.ranges).toEqual([
      {
        objectName: "roof",
        groups: ["top", "building"],
        material: "copper patina",
        smoothing: "off",
        firstVertex: 0,
        vertexCount: 3,
      },
      {
        objectName: "roof",
        groups: ["back"],
        material: "slate",
        smoothing: "2",
        firstVertex: 3,
        vertexCount: 3,
      },
    ]);
    expect(mesh.materialLibraries).toEqual(["first.mtl", "second.mtl"]);
    expect(mesh.uvs).toBeUndefined();
    expect(mesh.colors).toBeUndefined();
    expect([...mesh.normals.slice(0, 3)]).toEqual([0, 0, 1]);
  });

  it("fills missing UVs, normals and colors independently; accepts homogeneous vertex records", async () => {
    const mesh = await createObjLoader().load(
      new Response(`v 0 0 0 .5 0 1 .25
v 1 0 0 1
v 0 1 0 0 1 0
vt .125 .5
vn 1 0 0
f 1/1 2//1 3`),
      "mixed.obj",
    );
    expect([...mesh.normals]).toEqual([0, 0, 1, 1, 0, 0, 0, 0, 1]);
    expect([...mesh.uvs!]).toEqual([0.125, 0.5, 0, 0, 0, 0]);
    expect(mesh.colors![0]).toBeCloseTo(0.21404114, 6);
    expect([...mesh.colors!.slice(1)]).toEqual([
      0, 1, 0.25, 1, 1, 1, 1, 0, 1, 0, 1,
    ]);
    const flat = await createObjLoader().load(
      new Response(quad + "\nf 1 1 1"),
      "point.obj",
    );
    expect([...flat.normals]).toEqual(Array<number>(9).fill(0));
  });

  it("rejects invalid numeric components, topology and mixed primitive types", async () => {
    const loader = createObjLoader();
    for (const record of [
      "v 1 2",
      "v 1e+1000 0 0",
      "v 0xff 0 0",
      "v 0 0 0 100 0 0",
      "vn 0 0",
      "vt",
      "vt 1 2 3 4",
      "f 1 2",
      "f 1 2 5",
      "f 0 1 2",
      "f -5 1 2",
      "f 1.5 2 3",
      "f 1// 2 3",
      "f 1///1 2 3",
      "f 1/1 2 3",
      "f 1//1 2 3",
      "p 1",
      "l 1 2",
      "g a \\",
    ]) {
      await expect(
        loader.load(new Response(quad + "\n" + record), "bad.obj"),
      ).rejects.toMatchObject({ code: "UNTRUSTED_INPUT_REJECTED" });
    }
    await expect(
      loader.load(new Response("g " + "a".repeat(65536)), "long.obj"),
    ).rejects.toThrow("record exceeds");
  });

  it("bounds source tables, expanded triangle streams and metadata before allocation", async () => {
    const config = { maximumDecodedBytes: 160 };
    const loader = createObjLoader(config);
    config.maximumDecodedBytes = 1000;
    await expect(
      loader.load(new Response(quad + "\nf 1 2 3 4"), "big.obj"),
    ).rejects.toThrow("maximumDecodedBytes");
    await expect(
      loader.load(new Response("mtllib " + "a ".repeat(30)), "names.obj"),
    ).rejects.toThrow("maximumDecodedBytes");
    await expect(
      createObjLoader({ maximumBytes: 4 }).load(new Response(quad), "big.obj"),
    ).rejects.toThrow("maximumBytes");
    expect(() => createObjLoader({ maximumBytes: Infinity })).toThrow(
      RangeError,
    );
    expect(() => createObjLoader({ maximumDecodedBytes: 0 })).toThrow(
      RangeError,
    );
  });
});
