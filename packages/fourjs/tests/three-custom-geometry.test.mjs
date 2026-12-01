import { expect, it } from "vitest";
import * as T from "three";
import { BufferGeometry } from "@fourjs/geometry";
import { createThreeObjectLoader, parseThreeObject } from "../src/index.ts";

const type = "FourTestsCustomTriangle";
function triangle(width, height) {
  return new Float32Array([0, 0, 0, width, 0, 0, 0, height, 0]);
}
function documentFor(geometries) {
  return {
    geometries,
    materials: [{ uuid: "paint", type: "MeshBasicMaterial", color: 0xffffff }],
    object: {
      type: "Group",
      uuid: "root",
      children: ["left", "right"].map((uuid) => ({
        type: "Mesh",
        uuid,
        geometry: geometries[0].uuid,
        material: "paint",
      })),
    },
  };
}

it("loads registered Three geometry types with their shape table and shared UUID", async () => {
  class ReferenceTriangle extends T.BufferGeometry {
    static fromJSON(record, shapes) {
      const geometry = new ReferenceTriangle();
      geometry.setAttribute(
        "position",
        new T.BufferAttribute(
          triangle(record.width, shapes[record.shape].currentPoint.y),
          3,
        ),
      );
      return geometry;
    }
  }
  T.ObjectLoader.registerGeometry(type, ReferenceTriangle);
  const shape = new T.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0, 2);
  const input = documentFor([
    {
      type,
      uuid: "triangle",
      width: 3.5,
      shape: shape.uuid,
      name: "wedge",
      userData: { imported: true },
    },
  ]);
  input.shapes = [shape.toJSON()];
  const reference = new T.ObjectLoader().parse(input);
  let calls = 0;
  const readers = new Map([
    [
      type,
      (record, shapes) => {
        calls++;
        return new BufferGeometry({
          positions: triangle(
            record.width,
            shapes.get(record.shape).currentPoint[1],
          ),
        });
      },
    ],
  ]);
  const native = await createThreeObjectLoader({
    geometryReaders: readers,
  }).load(
    new Response(JSON.stringify(input)),
    new URL("https://example.test/custom-geometry.json"),
  );
  const source = reference.children[0].geometry;
  const asset = native.geometries.get("triangle");
  try {
    expect(calls).toBe(1);
    expect(reference.children[1].geometry).toBe(source);
    expect(native.root.children[0].geometry).toBe(asset.geometry);
    expect(native.root.children[1].geometry).toBe(asset.geometry);
    expect(asset.geometry.positions).toEqual(source.attributes.position.array);
    expect([asset.uuid, asset.name, asset.userData]).toEqual([
      source.uuid,
      source.name,
      source.userData,
    ]);
    expect(() => parseThreeObject(input)).toThrow();
  } finally {
    native.dispose();
    source.dispose();
    reference.children[0].material.dispose();
  }
  expect(asset.geometry.disposed).toBe(true);
});

it("retains standard readers and releases earlier geometries if a custom reader fails", () => {
  const never = () => {
    throw new Error("overrode built-in reader");
  };
  const boxes = parseThreeObject(
    documentFor([{ type: "BoxGeometry", uuid: "box" }]),
    {
      geometryReaders: new Map([["BoxGeometry", never]]),
    },
  );
  try {
    expect(boxes.geometries.get("box").geometry.vertexCount).toBeGreaterThan(0);
  } finally {
    boxes.dispose();
  }
  const first = new BufferGeometry({ positions: triangle(1, 1) });
  const dead = new BufferGeometry({ positions: triangle(1, 1) });
  dead.dispose();
  const geometryReaders = new Map([
    [type, (record) => (record.uuid === "first" ? first : dead)],
  ]);
  expect(() =>
    parseThreeObject(
      documentFor([
        { type, uuid: "first" },
        { type, uuid: "second" },
      ]),
      { geometryReaders },
    ),
  ).toThrow("live native geometry");
  expect(first.disposed).toBe(true);
});
