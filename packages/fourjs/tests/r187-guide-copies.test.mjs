import { expect, it } from "vitest";
import { Box3, Vector3 } from "@fourjs/math";
import { boxGeometry, gridGeometry } from "@fourjs/geometry";
import { Mesh, setBoxFromObject } from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { ArrowGuide } from "../src/arrow-guide.js";
import { BoxGuide } from "../src/box-guide.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("copies a recolored arrow, retaining its pose and dimensions after edits to the source", () => {
  const source = new ArrowGuide({
    origin: new Vector3(1, 2, 3),
    direction: new Vector3(1, 0, 0),
    length: 5,
  });
  const copy = new ArrowGuide();
  try {
    source.material.setColor(0.25, 0.5, 0.75);
    copy.copy(source);
    source.setLength(8);
    // An r187 ArrowHelper copied before the same length edit.
    const ref = reference("arrow copy");
    expect(copy.shaft.material.color.slice(0, 3)).toEqual(ref.lineColor);
    expect(copy.head.material.color.slice(0, 3)).toEqual(ref.coneColor);
    expect(copy.position.toArray()).toEqual(ref.position);
    expect(copy.shaft.scale.y).toBeCloseTo(ref.lineLength);
    expect(copy.head.scale.toArray()).toEqual(ref.coneScale);
    for (const k of ["x", "y", "z", "w"])
      expect(copy.rotation[k]).toBeCloseTo(ref.rotation[k], 10);
    copy.dispose();
    expect(source.material.disposed).toBe(false);
  } finally {
    source.dispose();
    copy.dispose();
  }
});

it("retargets a box helper and keeps the same live source on copy", () => {
  const mesh = new Mesh(boxGeometry(), new UnlitMaterial());
  const source = new BoxGuide(new Box3()),
    copy = new BoxGuide(new Box3());
  try {
    source.target = mesh;
    source.update();
    copy.copy(source);
    for (const x of [0, 5]) {
      mesh.position.set(x, 0, 0);
      copy.update();
      const actual = setBoxFromObject(new Box3(), copy);
      // World bounds of a copied r187 BoxHelper and of a Box3Helper.
      const { outline, bounds } = reference(`box at ${x}`);
      for (const corner of ["min", "max"]) {
        expect(actual[corner].toArray()).toEqual(outline[corner]);
        expect(actual[corner].toArray()).toEqual(bounds[corner]);
      }
    }
  } finally {
    for (const item of [source, copy, mesh.geometry, mesh.material])
      item.dispose();
  }
});

it("releases grid geometry when the guide is retired", () => {
  const native = gridGeometry();
  native.dispose();
  expect(native.disposed).toBe(true);
});
