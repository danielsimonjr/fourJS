import * as THREE from "three";
import * as F from "../src/compat/three.js";
import { expect, it } from "vitest";

function matches(a, b) {
  a.toArray().forEach((v, i) => expect(v).toBeCloseTo(b.toArray()[i], 11));
}

it("copies base Camera matrices and updates scaled view transforms including the ancestor chain", () => {
  const ref = new THREE.Camera(),
    camera = new F.Camera();
  const parent = new F.Group(),
    group = new THREE.Group();
  parent.add(camera);
  group.add(ref);
  for (const n of [parent, group]) n.rotateY(-0.2).translateX(4);
  for (const n of [ref, camera]) {
    n.position.set(1, -2, 3);
    n.scale.set(2, 3, 5);
    n.lookAt(-1, 3, 2);
    n.projectionMatrix.makeTranslation(1, 2, 3);
    n.projectionMatrixInverse.copy(n.projectionMatrix).invert();
  }
  ref.updateWorldMatrix(true, true);
  camera.updateWorldMatrix(true, true);
  matches(camera.matrixWorld, ref.matrixWorld);
  matches(camera.matrixWorldInverse, ref.matrixWorldInverse);
  matches(
    camera.getWorldDirection(new F.Vector3()),
    ref.getWorldDirection(new THREE.Vector3()),
  );
  const target = new THREE.Camera(),
    copy = new F.Camera();
  target.copy(ref);
  copy.copy(camera);
  matches(copy.matrixWorldInverse, target.matrixWorldInverse);
  matches(copy.projectionMatrix, target.projectionMatrix);
  matches(copy.projectionMatrixInverse, target.projectionMatrixInverse);
  matches(copy.clone().matrixWorld, target.clone().matrixWorld);
});

it.each([0.7, 1.8])(
  "compares PerspectiveCamera lens, offset and frustum at aspect %s",
  (aspect) => {
    const ref = new THREE.PerspectiveCamera(62, aspect, 0.2, 30),
      camera = new F.PerspectiveCamera(62, aspect, 0.2, 30);
    ref.filmGauge = camera.filmGauge = 29;
    ref.zoom = camera.zoom = 1.5;
    ref.filmOffset = camera.filmOffset = 1.75;
    expect(camera.getFilmWidth()).toBeCloseTo(ref.getFilmWidth(), 12);
    expect(camera.getFilmHeight()).toBeCloseTo(ref.getFilmHeight(), 12);
    expect(camera.getFocalLength()).toBeCloseTo(ref.getFocalLength(), 12);
    ref.setFocalLength(42);
    camera.setFocalLength(42);
    expect(camera.fov).toBeCloseTo(ref.fov, 11);
    expect(camera.getEffectiveFOV()).toBeCloseTo(ref.getEffectiveFOV(), 11);
    matches(camera.projectionMatrix, ref.projectionMatrix);
    ref.setViewOffset(800, 600, 100, 200, 400, 250);
    camera.setViewOffset(800, 600, 100, 200, 400, 250);
    const a = new F.Vector2(),
      b = new F.Vector2(),
      min = new THREE.Vector2(),
      max = new THREE.Vector2();
    ref.getViewBounds(4, min, max);
    camera.getViewBounds(4, a, b);
    matches(a, min);
    matches(b, max);
    matches(camera.getViewSize(3, a), ref.getViewSize(3, min));
    const copy = new F.PerspectiveCamera(),
      target = new THREE.PerspectiveCamera();
    target.copy(ref);
    copy.copy(camera);
    expect(copy.view).toEqual(target.view);
    expect(copy.view).not.toBe(camera.view);
    matches(copy.projectionMatrixInverse, target.projectionMatrixInverse);
    copy.uuid = target.uuid;
    const data = copy.toJSON();
    expect(data.object.fov).toBeCloseTo(target.fov, 11);
    data.object.fov = target.fov;
    expect(data).toEqual(target.toJSON());
    ref.clearViewOffset();
    camera.clearViewOffset();
    ref.coordinateSystem = THREE.WebGPUCoordinateSystem;
    camera.coordinateSystem = F.WebGPUCoordinateSystem;
    ref.updateProjectionMatrix();
    camera.updateProjectionMatrix();
    matches(camera.projectionMatrix, ref.projectionMatrix);
  },
);

it("copies shifted OrthographicCamera bounds, tile and projection independently", () => {
  const ref = new THREE.OrthographicCamera(-4, 6, 7, -2, 0, 100),
    camera = new F.OrthographicCamera(-4, 6, 7, -2, 0, 100);
  ref.zoom = camera.zoom = 1.3;
  ref.setViewOffset(150, 300, 7, 11, 80, 125);
  camera.setViewOffset(150, 300, 7, 11, 80, 125);
  const target = new THREE.OrthographicCamera(),
    copy = new F.OrthographicCamera();
  target.copy(ref);
  copy.copy(camera);
  camera.clearViewOffset();
  ref.clearViewOffset();
  copy.uuid = target.uuid;
  expect(copy.toJSON()).toEqual(target.toJSON());
  matches(copy.projectionMatrix, target.projectionMatrix);
  matches(camera.projectionMatrix, ref.projectionMatrix);
  const p = new F.Vector3(3, 4, -9),
    q = new THREE.Vector3(3, 4, -9);
  matches(p.project(copy), q.project(target));
  matches(p.unproject(copy), q.unproject(target));
});
