import { it, expect } from "vitest";
import { Matrix4, Vector3 } from "@fourjs/math";
import { PerspectiveCamera, OrthographicCamera, Group } from "@fourjs/scene";
import { selectRectangle } from "../src/index.js";
const rect = { x1: 0.5, y1: 0.5, x2: -0.5, y2: -0.5 };
function candidate(x: number, y: number, z: number, r = 0.1) {
  const node = new Group();
  node.transform.position.set(x, y, z);
  return {
    node,
    boundsMin: new Vector3(-r, -r, -r),
    boundsMax: new Vector3(r, r, r),
  };
}
it("selects centers and complete extents with reversed drags and resolved parent transforms", () => {
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 2,
    bottom: -2,
    near: 1,
    far: 10,
  });
  const parent = new Group();
  parent.transform.position.x = 10;
  parent.add(camera);
  const middle = candidate(10, 0, -3),
    edge = candidate(10.95, 0, -3),
    behind = candidate(10, 0, 2),
    far = candidate(10, 0, -11),
    outside = candidate(12, 0, -3);
  const items = [outside, far, edge, middle, behind];
  for (const depthRange of ["zero-to-one", "negative-one-to-one"] as const) {
    camera.updateProjectionMatrix(depthRange);
    expect(selectRectangle(camera, rect, items, { depthRange })).toEqual([
      edge,
      middle,
    ]);
    expect(
      selectRectangle(camera, rect, items, { depthRange, mode: "enclosed" }),
    ).toEqual([middle]);
  }
});
it("handles individual instances and asymmetric perspective with infinite far clipping", () => {
  const camera = new PerspectiveCamera({
    filmOffset: 1,
    fieldOfView: Math.PI / 2,
    aspect: 1,
    near: 0.5,
    far: Infinity,
  });
  const base = candidate(0, 0, -4),
    near = {
      ...base,
      instanceMatrix: new Matrix4().makeTranslation(0, 0, 3.8),
    },
    right = { ...base, instanceMatrix: new Matrix4().makeTranslation(3, 0, 0) };
  const deep = candidate(0, 0, -1e7),
    items = [right, near, base, deep],
    out = items.slice();
  expect(selectRectangle(camera, rect, items, {}, out)).toBe(out);
  expect(out).toEqual([base, deep]);
  expect(
    selectRectangle(camera, { x1: 1.1, x2: 1.4, y1: 0, y2: 1 }, items, {}, out),
  ).toEqual([]);
  expect(() => selectRectangle(camera, rect, items, {}, items)).toThrow();
});
it("rejects invalid extents, singular cameras and candidates behind the camera", () => {
  const camera = new PerspectiveCamera(),
    a = candidate(0, 0, -2),
    b = candidate(0, 0, 2);
  a.boundsMin.x = 2;
  expect(selectRectangle(camera, rect, [a, b])).toEqual([]);
  camera.transform.scale.set(0, 1, 1);
  expect(selectRectangle(camera, rect, [candidate(0, 0, -2)])).toEqual([]);
});

it("follows the camera's zero-to-one clip volume without an override", () => {
  const camera = new OrthographicCamera({ near: 1, far: 10 });
  camera.updateProjectionMatrix("zero-to-one");
  const beforeNear = candidate(0, 0, -0.5);
  expect(selectRectangle(camera, rect, [beforeNear])).toEqual([]);
  expect(
    selectRectangle(camera, rect, [beforeNear], {
      depthRange: "negative-one-to-one",
    }),
  ).toEqual([beforeNear]);
});
