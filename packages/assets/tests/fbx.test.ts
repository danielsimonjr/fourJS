import { expect, it } from "vitest";
import { createFbxLoader } from "../src/index.js";

const fixture = `; FBX 7.4.0 project file
FBXHeaderExtension: {
  FBXVersion: 7400
}
Objects: {
  Geometry: 9007199254740999, "Geometry::panel; {left}", "Mesh" {
    Vertices: *15 {
      a: 0,0,0, 3,0,0, 3,2,0,
        1,1,0, 0,2,0
    }
    PolygonVertexIndex: *5 {
      a: 0,1,2,3,-5
    }
  }
  Geometry: 2, "Geometry::curve", "NurbsCurve" {
  }
}
`;
const load = (text: string, options = {}) =>
  createFbxLoader(options).load(new Response(text), "mesh.fbx");
it("preserves FBX identifiers, winding and area across a concave polygon", async () => {
  const { meshes } = await load(fixture);
  expect(meshes).toHaveLength(1);
  const [mesh] = meshes;
  expect([mesh.id, mesh.name]).toEqual(["9007199254740999", "panel; {left}"]);
  expect(mesh.indices.length).toBe(9);
  let area = 0;
  for (let i = 0; i < 9; i += 3) {
    const [a, b, c] = Array.from(mesh.indices.slice(i, i + 3), (index) =>
      mesh.positions.subarray(index * 3, index * 3 + 2),
    );
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    expect(cross).toBeGreaterThan(0);
    area += cross / 2;
  }
  expect(area).toBe(4.5);
});
it("checks file limits, topology, declared lengths and input dialect", async () => {
  for (const bad of [
    fixture.replace("7400", "6100"),
    fixture.replace("*15", "*14"),
    fixture.replace("-5", "-6"),
    fixture.replace("-5", "4"),
    fixture.replace("0,1,2,3,-5", "0,-2,2,3,-5"),
    fixture.replace("0,0,0", "bad,0,0"),
    fixture.replace("Objects:", "Other:"),
    fixture + "}",
    fixture + "Extra: {",
    fixture.replace("Objects:", "[]:"),
  ])
    await expect(load(bad)).rejects.toThrow();
  await expect(load(fixture, { maximumBytes: 16 })).rejects.toThrow(
    /maximumBytes/,
  );
  await expect(load(fixture, { maximumDecodedBytes: 16 })).rejects.toThrow(
    /maximumDecodedBytes/,
  );
});

it("rejects malformed ASCII records and incomplete geometry arrays", async () => {
  for (const [text, message] of [
    [fixture + 'Bad: "unfinished', /Invalid FBX token/],
    [fixture + "Bad: value:", /Unexpected FBX colon/],
    [fixture + "{", /Invalid FBX nesting/],
    [fixture + "Group:{".repeat(130), /Invalid FBX nesting/],
    [fixture.replace("Vertices:", "Unknown:"), /Vertices array count/],
    [fixture.replace("a: 0,0,0", "unknown: 0,0,0"), /Vertices array count/],
    [
      fixture.replace("*15", "*14").replace("1,1,0, 0,2,0", "1,1,0, 0,2"),
      /vertex components/,
    ],
    [fixture.replace("0,0,0", '"",0,0'), /coordinate/],
    [fixture.replace("0,1,2,3,-5", '"",1,2,3,-5'), /control point/],
    [fixture.replace("0,1,2,3,-5", "0,1.5,2,3,-5"), /control point/],
  ] as const)
    await expect(load(text)).rejects.toThrow(message);
});

it("accepts CR and CRLF records with quoted escaped names", async () => {
  for (const newline of ["\r", "\r\n"]) {
    const renamed = fixture
      .replace("panel; {left}", String.raw`a\"b\\c`)
      .replaceAll("\n", newline);
    expect((await load(renamed)).meshes[0].name).toBe('a"b\\c');
  }
});
