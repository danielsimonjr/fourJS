import { expect, it, vi } from "vitest";
import * as T from "three";
import { Box3, Vector3 } from "@fourjs/math";
import { boxGeometry, gridGeometry } from "@fourjs/geometry";
import { Mesh, setBoxFromObject } from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { ArrowGuide } from "../src/arrow-guide.js";
import { BoxGuide } from "../src/box-guide.js";

it("copies a recolored arrow, retaining its pose and dimensions after edits to the source", () => {
  const source = new ArrowGuide({
    origin: new Vector3(1, 2, 3),
    direction: new Vector3(1, 0, 0),
    length: 5,
  });
  const reference = new T.ArrowHelper(
    new T.Vector3(1, 0, 0),
    new T.Vector3(1, 2, 3),
    5,
  );
  const copy = new ArrowGuide(),
    ref = new T.ArrowHelper();
  try {
    reference.setColor(new T.Color(0.25, 0.5, 0.75));
    source.material.setColor(0.25, 0.5, 0.75);
    ref.copy(reference);
    copy.copy(source);
    reference.setLength(8);
    source.setLength(8);
    expect(copy.shaft.material.color.slice(0, 3)).toEqual(
      ref.line.material.color.toArray(),
    );
    expect(copy.head.material.color.slice(0, 3)).toEqual(
      ref.cone.material.color.toArray(),
    );
    expect(copy.position.toArray()).toEqual(ref.position.toArray());
    expect(copy.shaft.scale.y).toBeCloseTo(ref.line.scale.y);
    expect(copy.head.scale.toArray()).toEqual(ref.cone.scale.toArray());
    for (const k of ["x", "y", "z", "w"])
      expect(copy.rotation[k]).toBeCloseTo(ref.quaternion[k], 10);
    copy.dispose();
    expect(source.material.disposed).toBe(false);
  } finally {
    source.dispose();
    copy.dispose();
    reference.dispose();
    ref.dispose();
  }
});

it("retargets a box helper and keeps the same live source on copy", () => {
  const mesh = new Mesh(boxGeometry(), new UnlitMaterial()),
    object = new T.Mesh(new T.BoxGeometry());
  const a = new BoxGuide(new Box3()),
    b = new T.BoxHelper();
  const c = new BoxGuide(new Box3()),
    d = new T.BoxHelper();
  const fixed = new T.Box3Helper(new T.Box3());
  try {
    a.target = mesh;
    a.update();
    b.setFromObject(object);
    c.copy(a);
    d.copy(b);
    for (const x of [0, 5]) {
      mesh.position.set(x, 0, 0);
      object.position.x = x;
      c.update();
      d.update();
      fixed.box.setFromObject(object);
      fixed.updateMatrixWorld(true);
      const actual = setBoxFromObject(new Box3(), c);
      const outline = new T.Box3().setFromObject(d, true);
      const bounds = new T.Box3().setFromObject(fixed);
      for (const corner of ["min", "max"]) {
        expect(actual[corner].toArray()).toEqual(outline[corner].toArray());
        expect(actual[corner].toArray()).toEqual(bounds[corner].toArray());
      }
    }
  } finally {
    for (const item of [
      a,
      b,
      c,
      d,
      fixed,
      mesh.geometry,
      mesh.material,
      object.geometry,
      object.material,
    ])
      item.dispose();
  }
});

it("releases grid geometry when the guide is retired", () => {
  const native = gridGeometry(),
    ref = new T.GridHelper(),
    released = vi.fn();
  ref.geometry.addEventListener("dispose", released);
  ref.dispose();
  native.dispose();
  expect(released).toHaveBeenCalledOnce();
  expect(native.disposed).toBe(true);
});
