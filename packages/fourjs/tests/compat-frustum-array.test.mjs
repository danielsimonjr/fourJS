import { expect, it } from "vitest";
import * as F from "../src/compat/three.js";

function eye(x, coordinateSystem = F.WebGLCoordinateSystem) {
  const camera = new F.PerspectiveCamera(45, 1, 1, 5);
  camera.coordinateSystem = coordinateSystem;
  camera.updateProjectionMatrix();
  const parent = new F.Group();
  parent.position.x = x;
  parent.add(camera);
  return camera;
}

it("unions parented views with different depth ranges while retaining independent editable planes", () => {
  const left = eye(-4);
  const right = eye(4, F.WebGPUCoordinateSystem);
  const camera = new F.ArrayCamera([left, right]);
  const group = new F.FrustumArray().setFromArrayCamera(camera);
  const point = new F.Vector3();
  expect(group.count).toBe(2);
  expect(group.isFrustumArray).toBe(true);
  expect(group.getFrustum(2)).toBeUndefined();
  for (const x of [-4, 4]) {
    expect(group.containsPoint(point.set(x, 0, -2))).toBe(true);
    expect(group.containsPoint(point.set(x, 0, -0.9))).toBe(false);
    expect(group.containsPoint(point.set(x, 0, -5.2))).toBe(false);
    expect(group.intersectsSphere(new F.Sphere(point, 0.25))).toBe(true);
    expect(
      group.intersectsBox(
        new F.Box3(new F.Vector3(x, 0, -2), new F.Vector3(x + 1, 1, -1)),
      ),
    ).toBe(true);
  }
  expect(group.containsPoint(point.set(0, 0, -2))).toBe(false);
  expect(group.intersectsBox(new F.Box3(point, new F.Vector3(1, 1, -1)))).toBe(
    false,
  );
  const saved = group.clone();
  const rightView = group.getFrustum(1);
  rightView.planes[0].constant = -100;
  expect(group.containsPoint(point.set(4, 0, -2))).toBe(false);
  expect(saved.containsPoint(point)).toBe(true);
  group.copy(saved);
  expect(group.getFrustum(1)).toBe(rightView);
  expect(group.containsPoint(point)).toBe(true);
  camera.cameras.pop();
  group.setFromArrayCamera(camera);
  expect(group.count).toBe(1);
  expect(group.containsPoint(point)).toBe(false);
  camera.cameras.push(right);
  right.parent.position.x = 8;
  group.setFromArrayCamera(camera);
  expect(group.getFrustum(1)).toBe(rightView);
  expect(group.containsPoint(point)).toBe(false);
  expect(group.containsPoint(point.set(8, 0, -2))).toBe(true);
});

it("checks bounds once across views and skips work when no eye is active", () => {
  const group = new F.FrustumArray();
  let calls = 0;
  const mesh = {
    matrixWorld: new F.Matrix4().makeTranslation(4, 0, -2),
    geometry: {
      boundingSphere: null,
      computeBoundingSphere() {
        calls++;
        this.boundingSphere = new F.Sphere(new F.Vector3(), 0.25);
      },
    },
  };
  const sprite = new F.Sprite();
  try {
    expect(group.intersectsObject(mesh)).toBe(false);
    expect(group.intersectsSprite(sprite)).toBe(false);
    expect(calls).toBe(0);
    group.setFromArrayCamera(new F.ArrayCamera([eye(-4), eye(4)]));
    expect(group.intersectsObject(mesh)).toBe(true);
    expect(calls).toBe(1);
    expect(mesh.geometry.boundingSphere.center.x).toBe(0);
    mesh.matrixWorld.identity();
    expect(group.intersectsObject(mesh)).toBe(false);
    expect(
      group.intersectsObject({
        ...mesh,
        boundingSphere: null,
        computeBoundingSphere() {},
      }),
    ).toBe(false);
    sprite.position.set(0, 0, -2);
    sprite.updateMatrixWorld(true);
    expect(group.intersectsSprite(sprite)).toBe(false);
    sprite.position.x = 4;
    sprite.updateMatrixWorld(true);
    expect(group.intersectsSprite(sprite)).toBe(true);
    expect(group.getFrustum(1).intersectsSprite(sprite)).toBe(true);
  } finally {
    sprite.material.dispose();
    sprite.dispose();
  }
});
