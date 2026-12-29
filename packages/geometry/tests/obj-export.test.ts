import { Matrix4 } from "@fourjs/math";
import { describe, expect, it } from "vitest";
import { BufferGeometry, exportObj } from "../src/index.js";

const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
const uvs = new Float32Array([0, 0, 1, 0, 0, 1]);

describe("ASCII OBJ export", () => {
  it("writes all four face reference layouts with independent one-based indices", () => {
    const meshes = [
      { positions },
      { positions, normals },
      { positions, uvs },
      { positions, normals, uvs },
    ].map((attributes) => ({ geometry: new BufferGeometry(attributes) }));
    const faces = exportObj(meshes)
      .split("\n")
      .filter((line) => line.startsWith("f "));
    expect(faces).toEqual([
      "f 1 2 3",
      "f 4//1 5//2 6//3",
      "f 7/1 8/2 9/3",
      "f 10/4/4 11/5/5 12/6/6",
    ]);
    expect(exportObj([])).toBe("");
    for (const { geometry } of meshes) geometry.dispose();
  });

  it("refuses malformed labels, transforms and nonfinite vertex streams", () => {
    const geometry = new BufferGeometry({
      positions: positions.slice(),
      normals,
    });
    for (const name of ["a\nb", " leading", "#bad", "x\\"]) {
      expect(() => exportObj([{ geometry, objectName: name }])).toThrow(
        RangeError,
      );
    }
    expect(() => exportObj([{ geometry, groups: ["two names"] }])).toThrow(
      RangeError,
    );
    const transform = new Matrix4();
    transform.elements[3] = 0.5;
    expect(() => exportObj([{ geometry, transform }])).toThrow("affine");
    transform.identity();
    transform.elements[0] = 0;
    expect(() => exportObj([{ geometry, transform }])).toThrow("invertible");
    geometry.positions[0] = Infinity;
    expect(() => exportObj([{ geometry }])).toThrow("finite float32");
    geometry.dispose();
  });

  it("validates geometry indices and vertex colors changed after construction", () => {
    const geometry = new BufferGeometry({
      positions,
      indices: new Uint16Array([0, 1, 2]),
      colors: new Float32Array(12),
    });
    geometry.indices![2] = 6;
    expect(() => exportObj([{ geometry }])).toThrow("index");
    geometry.indices![2] = 2;
    geometry.colors![3] = 1.5;
    expect(() => exportObj([{ geometry }])).toThrow("alpha");
    geometry.colors![3] = 1;
    geometry.colors![0] = -1;
    expect(() => exportObj([{ geometry }])).toThrow("colors");
    geometry.dispose();
  });
});

it("preserves object names in readers that share one name for groups and objects", () => {
  const geometry = new BufferGeometry({ positions });
  const text = exportObj([
    { geometry, objectName: "plate", groups: ["parts"] },
    { geometry, objectName: "hinge" },
  ]);
  const declarations = text
    .split("\n")
    .filter((s) => s.startsWith("o ") || s.startsWith("g "));
  expect(declarations).toEqual(["g parts", "o plate", "g ", "o hinge"]);
});

it("writes one OBJ position pool across overlapping material slots and skips incomplete triples", () => {
  const geometry = new BufferGeometry({ positions: new Float32Array(18) });
  geometry.setDrawRange(1, 5);
  geometry.addGroup(0, 5, 1);
  geometry.addGroup(2, 4, 0);
  geometry.addGroup(0, 6, 8);
  geometry.addGroup(5, 1, 0);
  const records = exportObj([{ geometry, material: ["red", "blue"] }]).split(
    "\n",
  );
  expect(records.filter((s) => s.startsWith("v "))).toHaveLength(6);
  expect(
    records.filter((s) => s.startsWith("usemtl") || s.startsWith("f ")),
  ).toEqual(["usemtl blue", "f 2 3 4", "usemtl red", "f 3 4 5"]);
  expect(exportObj([{ geometry, material: [] }])).toBe("");
  geometry.setDrawRange(5, 1);
  expect(exportObj([{ geometry, material: "single" }])).toBe("");
  geometry.dispose();
});

it("preserves distinct world vertices of a triangle far from the origin like r187", () => {
  const translation = 2 ** 25;
  const geometry = new BufferGeometry({ positions });
  const vertices = (obj: string) =>
    obj.split("\n").filter((line) => line.startsWith("v "));
  const written = vertices(
    exportObj([
      { geometry, transform: new Matrix4().makeTranslation(translation, 0, 0) },
    ]),
  );
  // three r187 OBJExporter
  expect(written).toEqual([
    "v 33554432 0 0",
    "v 33554433 0 0",
    "v 33554432 1 0",
  ]);
  expect(new Set(written).size).toBe(3);
});

it("reverses indexed triangles in every face layout and validates the reordered indices", () => {
  const transform = new Matrix4().makeScale(-2, 1, 1);
  const meshes = [{}, { normals }, { uvs }, { normals, uvs }].map(
    (attributes) => ({
      transform,
      geometry: new BufferGeometry({
        ...attributes,
        positions,
        indices: Uint16Array.of(2, 0, 1),
      }),
    }),
  );
  const records = exportObj(meshes, ["parts.mtl"]).split("\n");
  expect(records[0]).toBe("mtllib parts.mtl");
  expect(records.filter((record) => record.startsWith("f "))).toEqual([
    "f 3 2 1",
    "f 6//3 5//2 4//1",
    "f 9/3 8/2 7/1",
    "f 12/6/6 11/5/5 10/4/4",
  ]);
  for (const mesh of meshes) {
    mesh.geometry.indices![1] = 3;
    expect(() => exportObj([mesh])).toThrow(/index/);
    mesh.geometry.dispose();
  }
});

it("writes independent indexed line, texture and point references and rejects stale indices", () => {
  const points = positions.slice(0, 6);
  const lines = [true, false].map(
    (textured) =>
      new BufferGeometry({
        positions: points,
        indices: Uint16Array.of(1, 0),
        mode: "lines",
        uvs: textured ? uvs.slice(0, 4) : undefined,
      }),
  );
  const samples = new BufferGeometry({
    positions: points,
    indices: Uint16Array.of(1, 1, 0),
    mode: "points",
  });
  const geometries = [...lines, samples];
  const meshes = geometries.flatMap((geometry) => [
    { geometry },
    { geometry: geometry.toNonIndexed() },
  ]);
  expect(
    exportObj(meshes)
      .split("\n")
      .filter((line) => /^[lp] /.test(line)),
  ).toEqual([
    "l 2/2 1/1",
    "l 3/3 4/4",
    "l 6 5",
    "l 7 8",
    "p 10",
    "p 10",
    "p 9",
    "p 11",
    "p 12",
    "p 13",
  ]);
  for (const geometry of geometries) {
    geometry.indices![1] = 2;
    expect(() => exportObj([{ geometry }])).toThrow(/index/);
  }
  for (const { geometry } of meshes) geometry.dispose();
});

it("preserves zero normals, promotes linear colors to sRGB and rejects nonfinite stream data", () => {
  const geometry = new BufferGeometry({
    positions,
    uvs: uvs.slice(),
    normals: new Float32Array(9),
    colors: Float32Array.of(0, 0.5, 1, 0.25, 0, 0, 0, 1, 1, 1, 1, 1),
  });
  const mesh = { geometry, transform: new Matrix4() };
  const text = exportObj([mesh]);
  expect(text).toContain("vn 0 0 0");
  expect(text).toContain(
    "v 0 0 0 0 " + Math.fround(1.055 * 0.5 ** (1 / 2.4) - 0.055) + " 1 0.25",
  );
  for (const [stream, index] of [
    [geometry.colors!, 3],
    [geometry.colors!, 0],
    [geometry.normals!, 2],
    [geometry.uvs!, 1],
    [mesh.transform.elements, 5],
  ] as const) {
    const previous = stream[index];
    stream[index] = NaN;
    expect(() => exportObj([mesh])).toThrow(/finite/);
    stream[index] = previous;
  }
  geometry.dispose();
});
