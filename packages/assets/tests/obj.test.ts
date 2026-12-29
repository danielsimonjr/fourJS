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

  it("rejects invalid numeric components and primitive references", async () => {
    const loader = createObjLoader();
    for (const record of [
      "v 1 2",
      "v 1e+1000 0 0",
      "v 0xff 0 0",
      "v + 0 0",
      "v - 0 0",
      "v . 0 0",
      "v 1E 0 0",
      "v 1e- 0 0",
      "v +1.5e2x 0 0",
      "f + 1 2",
      "f 9007199254740993 1 2",
      "f /1 1 2",
      "f 1/ 1 2",
      "vx 1 2",
      "x 1 2",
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
      "p",
      "p 1/1",
      "l 1",
      "l 1/1/1 2",
      "l 1 2/1/1",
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

  it("expands polylines into adjacent segments and keeps independent line, point and triangle ranges", async () => {
    const mesh = await createObjLoader().load(
      new Response(`v 0 0 0 1 0 0
v 2 0 0 0 1 0
v 2 1 0 0 0 1
vt 0 0
vt 1 0
vt 1 1
o mixed
g paths
l -3/1 -2/2 -1/3
p -1 -3
f 1 2 3
usemtl border
l 3 1
p 2`),
      "paths.obj",
    );
    expect(mesh.lines?.mode).toBe("lines");
    expect([...mesh.lines!.positions]).toEqual([
      0, 0, 0, 2, 0, 0, 2, 0, 0, 2, 1, 0, 2, 1, 0, 0, 0, 0,
    ]);
    expect([...mesh.lines!.uvs!]).toEqual([0, 0, 1, 0, 1, 0, 1, 1, 0, 0, 0, 0]);
    expect(
      mesh.lines!.ranges.map((r) => [r.firstVertex, r.vertexCount, r.material]),
    ).toEqual([
      [0, 4, ""],
      [4, 2, "border"],
    ]);
    expect([...mesh.lines!.colors!.slice(4, 12)]).toEqual([
      0, 1, 0, 1, 0, 1, 0, 1,
    ]);
    expect(mesh.points?.mode).toBe("points");
    expect([...mesh.points!.positions]).toEqual([2, 1, 0, 0, 0, 0, 2, 0, 0]);
    expect([...mesh.points!.colors!]).toEqual([
      0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 0, 1,
    ]);
    expect(
      mesh.points!.ranges.map((r) => [
        r.firstVertex,
        r.vertexCount,
        r.material,
      ]),
    ).toEqual([
      [0, 2, ""],
      [2, 1, "border"],
    ]);
    expect(mesh.ranges).toHaveLength(1);
    expect(mesh.ranges[0]).toMatchObject({
      groups: ["paths"],
      objectName: "mixed",
      vertexCount: 3,
    });
  });

  it("retains vertex-only files as point clouds with their source colors and ranges", async () => {
    const mesh = await createObjLoader().load(
      new Response("o cloud\nv 1 2 3 1 0 0\ng tail\nv 4 5 6"),
      "cloud.obj",
    );
    expect(mesh.positions).toHaveLength(0);
    expect(mesh.lines).toBeUndefined();
    expect([...mesh.points!.positions]).toEqual([1, 2, 3, 4, 5, 6]);
    expect([...mesh.points!.colors!]).toEqual([1, 0, 0, 1, 1, 1, 1, 1]);
    expect(
      mesh.points!.ranges.map((r) => [r.firstVertex, r.vertexCount, r.groups]),
    ).toEqual([
      [0, 1, []],
      [1, 1, ["tail"]],
    ]);
    const empty = await createObjLoader().load(
      new Response("# empty"),
      "empty.obj",
    );
    expect(empty.points).toBeUndefined();
  });

  it("accounts for expanded lines and duplicated point references in the decoded limit", async () => {
    const loader = createObjLoader({ maximumDecodedBytes: 64 });
    await expect(
      loader.load(new Response(quad + "\nl 1 2 3 4"), "lines.obj"),
    ).rejects.toThrow("maximumDecodedBytes");
    await expect(
      loader.load(new Response(quad + "\np 1 1 1"), "points.obj"),
    ).rejects.toThrow("maximumDecodedBytes");
    for (const record of ["l 1//1 2", "l 1 2//1"]) {
      await expect(
        createObjLoader().load(
          new Response(quad + "\nvn 0 0 1\n" + record),
          "bad.obj",
        ),
      ).rejects.toThrow("position and UV");
    }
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
it("triangulates a concave OBJ face in both winding orders with corner-specific UV indices", async () => {
  const input =
    "v 0 0 0\nv 3 0 0\nv 3 3 0\nv 1 1 0\nv 0 3 0\nvt 0\nvt .25\nvt .5\nvt .75\nvt 1\n";
  const corners = ["2/5", "3/4", "4/3", "5/2", "1/1"];
  for (const sign of [1, -1]) {
    const face = sign === 1 ? corners : [...corners].reverse();
    const mesh = await createObjLoader().load(
      new Response(input + "f " + face.join(" ")),
      "notch.obj",
    );
    const p = mesh.positions;
    let area = 0;
    const uv = new Map([
      ["3,0", 1],
      ["3,3", 0.75],
      ["1,1", 0.5],
      ["0,3", 0.25],
      ["0,0", 0],
    ]);
    for (let i = 0; i < p.length; i += 3)
      expect(mesh.uvs![(i / 3) * 2]).toBe(uv.get(p[i] + "," + p[i + 1]));
    for (let i = 0; i < p.length; i += 9) {
      const cross =
        sign *
        ((p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) -
          (p[i + 4] - p[i + 1]) * (p[i + 6] - p[i]));
      expect(cross).toBeGreaterThan(0);
      area += cross / 2;
    }
    expect(area).toBe(6);
  }
});
it("bounds temporary polygon data and reports degenerate polygon input with its OBJ line", async () => {
  await expect(
    createObjLoader({ maximumDecodedBytes: 224 }).load(
      new Response(quad + "\nf 1 2 3 4"),
      "limited.obj",
    ),
  ).rejects.toThrow(/polygon exceeds maximumDecodedBytes/);
  await expect(
    createObjLoader().load(
      new Response("v 0 0 0\nv 1 0 0\nv 2 0 0\nv 3 0 0\nf 1 2 3 4"),
      "flat.obj",
    ),
  ).rejects.toMatchObject({ context: { loader: "obj", line: 5 } });
});

it("parses signed decimal slices, Unicode whitespace and long index lists", async () => {
  const points = Array.from({ length: 40 }, (_, i) => (i % 3) + 1);
  const mesh = await createObjLoader().load(
    new Response(`  v\u00a0-.125\u2003+1.5E+1\f-2.e-1
v 12345678901234567 0.123456789012345678 +1
v 0 0 0
f +1 0000000000000002 -1
p ${points.join(" ")}`),
    "decimal.obj",
  );
  expect(mesh.positions).toEqual(
    Float32Array.of(
      -0.125,
      15,
      -0.2,
      Number("12345678901234567"),
      Number("0.123456789012345678"),
      1,
      0,
      0,
      0,
    ),
  );
  expect(mesh.points?.positions).toEqual(
    Float32Array.from(
      points.flatMap((i) => [...mesh.positions.slice(3 * (i - 1), 3 * i)]),
    ),
  );
});
