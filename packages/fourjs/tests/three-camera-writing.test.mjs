import { expect, it } from "vitest";
import {
  Group,
  PerspectiveCamera,
  OrthographicCamera,
  DirectionalLight,
} from "@fourjs/scene";
import { parseThreeObject, writeThreeCamera } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

it("loads tiled nested camera lenses, matrices, layers and IDs with Three ObjectLoader", () => {
  const a = new PerspectiveCamera({
    fieldOfView: 0.9,
    aspect: 1.4,
    near: 0.23,
    far: 56,
    focus: 3.2,
    filmOffset: 2,
    zoom: 1.3,
  });
  const g = new Group(),
    b = new OrthographicCamera({
      left: -3,
      right: 5,
      top: 4,
      bottom: -2,
      near: 0.2,
      far: 66,
      zoom: 1.7,
    });
  a.add(g);
  g.add(b);
  a.position.set(3, 4, 5);
  b.position.set(1, 0, 2);
  g.position.set(0, 7, 1);
  a.layers = 0b101;
  g.visible = false;
  a.name = "hero";
  b.name = "ortho";
  b.metadata = { extra: [2] };
  a.setViewOffset(960, 600, 120, 34, 400, 320);
  b.setViewOffset(413, 281, 11, 6, 301, 150);
  b.clearViewOffset();
  const json = writeThreeCamera(a, (n) => "camera-" + n.id);
  const serialized = JSON.stringify(json);
  const root = readByThree(reference, "nested cameras", json),
    native = parseThreeObject(JSON.parse(serialized));
  b.updateViewMatrix();
  for (const [index, c] of [a, b].entries()) {
    const expected = root.lenses[index],
      round = native.nodes.get("camera-" + c.id);
    expect(expected.name).toBe(c.name);
    expect(expected.view).toEqual(c.view);
    expect(expected.visible).toBe(c.visible);
    expect(round.view).toEqual(c.view);
    for (let i = 0; i < 16; i++) {
      expect(expected.projectionMatrix[i]).toBeCloseTo(
        c.projectionMatrix.elements[i],
        6,
      );
      expect(expected.matrixWorld[i]).toBeCloseTo(
        c.transform.worldMatrix.elements[i],
        6,
      );
    }
  }
  expect(root.focus).toBe(3.2);
  expect(root.layers.mask).toBe(5);
  expect(root.children[0].visible).toBe(false);
  json.object.children[0].children[0].userData.extra.push(9);
  expect(b.metadata.extra).toEqual([2]);
  native.dispose();
});
it("writes matrix-owned cameras and rejects unrepresentable children, IDs and infinity", () => {
  const c = new OrthographicCamera();
  c.transform.matrixAutoUpdate = false;
  c.transform.setLocalMatrix(c.transform.localMatrix.makeTranslation(7, 8, 9));
  const source = writeThreeCamera(c);
  expect(source.object.uuid).toBe(c.id);
  const ref = readByThree(reference, "matrix-owned camera", source);
  expect(ref.matrix[12]).toBe(7);
  expect(ref.matrixAutoUpdate).toBe(false);
  expect(() => writeThreeCamera(c, () => "")).toThrow(/identifiers/);
  c.add(new Group());
  expect(() => writeThreeCamera(c, () => "same")).toThrow(/identifiers/);
  c.add(new DirectionalLight());
  expect(() => writeThreeCamera(c)).toThrow(/descendants/);
  for (const options of [{ far: Infinity }, { focus: Infinity }])
    expect(() => writeThreeCamera(new PerspectiveCamera(options))).toThrow(
      /finite/,
    );
});
