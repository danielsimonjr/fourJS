import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import {
  BufferGeometry as ThreeGeometry,
  BufferAttribute,
  Mesh as ThreeMesh,
} from "three";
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
  const reference = new ThreeMesh(
    new ThreeGeometry().setAttribute(
      "position",
      new BufferAttribute(positions, 3),
    ),
  );
  reference.position.x = translation;
  reference.updateMatrixWorld();
  const vertices = (obj: string) =>
    obj.split("\n").filter((line) => line.startsWith("v "));
  const written = vertices(
    exportObj([
      { geometry, transform: new Matrix4().makeTranslation(translation, 0, 0) },
    ]),
  );
  expect(written).toEqual(vertices(new OBJExporter().parse(reference)));
  expect(new Set(written).size).toBe(3);
});
