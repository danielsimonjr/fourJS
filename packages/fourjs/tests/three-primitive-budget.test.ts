/**
 * A primitive record of a few bytes generates up to a million vertices, so a
 * document's generated primitives are bounded in total as well as singly.
 */
import { expect, it } from "vitest";

import { ObjectLoader } from "../src/compat/loaders.js";
import { parseThreeObject } from "../src/three-object.js";

function spheres(count: number, segments: number) {
  return {
    geometries: Array.from({ length: count }, (_, i) => ({
      uuid: "g" + String(i),
      type: "SphereGeometry",
      radius: 1,
      widthSegments: segments,
      heightSegments: segments,
    })),
    materials: [{ uuid: "m", type: "MeshBasicMaterial" }],
    object: {
      type: "Group",
      uuid: "root",
      children: Array.from({ length: count }, (_, i) => ({
        type: "Mesh",
        uuid: "o" + String(i),
        geometry: "g" + String(i),
        material: "m",
      })),
    },
  };
}

it("refuses a document whose generated primitives total too many vertices", () => {
  // 1 000 records of about 100 bytes would otherwise build a billion vertices.
  const hostile = spheres(1000, 999);
  expect(() => parseThreeObject(hostile)).toThrow(
    /exceed the document vertex limit/,
  );
  expect(() => new ObjectLoader().parse(hostile)).toThrow(
    /exceed the document vertex limit/,
  );
}, 180_000);

it("keeps ordinary documents with many small primitives", () => {
  const ordinary = spheres(500, 16);
  const asset = parseThreeObject(ordinary);
  expect(asset.geometries.size).toBe(500);
  asset.dispose();
  expect(new ObjectLoader().parse(ordinary).children.length).toBe(500);
});
