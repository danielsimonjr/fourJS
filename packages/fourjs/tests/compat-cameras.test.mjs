import * as F from "../src/compat/three.js";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function matches(actual, expected) {
  actual.toArray().forEach((v, i) => expect(v).toBeCloseTo(expected[i], 11));
}

it("copies base Camera matrices and updates scaled view transforms including the ancestor chain", () => {
  const r187 = recording.inOrder("base camera");
  const camera = new F.Camera();
  const parent = new F.Group();
  parent.add(camera);
  parent.rotateY(-0.2).translateX(4);
  function place(n) {
    n.position.set(1, -2, 3);
    n.scale.set(2, 3, 5);
    n.lookAt(-1, 3, 2);
    n.projectionMatrix.makeTranslation(1, 2, 3);
    n.projectionMatrixInverse.copy(n.projectionMatrix).invert();
  }
  place(camera);
  camera.updateWorldMatrix(true, true);
  matches(camera.matrixWorld, r187("matrixWorld"));
  matches(camera.matrixWorldInverse, r187("matrixWorldInverse"));
  matches(camera.getWorldDirection(new F.Vector3()), r187("Vector3"));
  const copy = new F.Camera();
  copy.copy(camera);
  matches(copy.matrixWorldInverse, r187("matrixWorldInverse"));
  matches(copy.projectionMatrix, r187("projectionMatrix"));
  matches(copy.projectionMatrixInverse, r187("projectionMatrixInverse"));
  matches(copy.clone().matrixWorld, r187("matrixWorld"));
});

it.each([0.7, 1.8])(
  "compares PerspectiveCamera lens, offset and frustum at aspect %s",
  (aspect) => {
    const r187 = recording.inOrder(`perspective ${aspect}`);
    const camera = new F.PerspectiveCamera(62, aspect, 0.2, 30);
    camera.filmGauge = 29;
    camera.zoom = 1.5;
    camera.filmOffset = 1.75;
    expect(camera.getFilmWidth()).toBeCloseTo(r187("getFilmWidth"), 12);
    expect(camera.getFilmHeight()).toBeCloseTo(r187("getFilmHeight"), 12);
    expect(camera.getFocalLength()).toBeCloseTo(r187("getFocalLength"), 12);
    camera.setFocalLength(42);
    expect(camera.fov).toBeCloseTo(r187("fov"), 11);
    expect(camera.getEffectiveFOV()).toBeCloseTo(r187("getEffectiveFOV"), 11);
    matches(camera.projectionMatrix, r187("projectionMatrix"));
    camera.setViewOffset(800, 600, 100, 200, 400, 250);
    const a = new F.Vector2(),
      b = new F.Vector2();
    camera.getViewBounds(4, a, b);
    matches(a, r187("min"));
    matches(b, r187("max"));
    matches(camera.getViewSize(3, a), r187("getViewSize"));
    const copy = new F.PerspectiveCamera();
    copy.copy(camera);
    expect(copy.view).toEqual(r187("view"));
    expect(copy.view).not.toBe(camera.view);
    matches(copy.projectionMatrixInverse, r187("projectionMatrixInverse"));
    copy.uuid = r187("uuid");
    const data = copy.toJSON();
    expect(data.object.fov).toBeCloseTo(r187("target.fov"), 11);
    data.object.fov = r187("target.fov 2");
    expect(data).toEqual(r187("toJSON"));
    camera.clearViewOffset();
    camera.coordinateSystem = F.WebGPUCoordinateSystem;
    camera.updateProjectionMatrix();
    matches(camera.projectionMatrix, r187("projectionMatrix"));
  },
);

it("copies shifted OrthographicCamera bounds, tile and projection independently", () => {
  const r187 = recording.inOrder("orthographic camera");
  const camera = new F.OrthographicCamera(-4, 6, 7, -2, 0, 100);
  camera.zoom = 1.3;
  camera.setViewOffset(150, 300, 7, 11, 80, 125);
  const copy = new F.OrthographicCamera();
  copy.copy(camera);
  camera.clearViewOffset();
  copy.uuid = "2cbdf94b-4f1f-4ac1-a889-d35e5b663bb1";
  expect(copy.toJSON()).toEqual(r187("toJSON"));
  matches(copy.projectionMatrix, r187("projectionMatrix"));
  matches(camera.projectionMatrix, r187("projectionMatrix"));
  const p = new F.Vector3(3, 4, -9);
  matches(p.project(copy), r187("project"));
  matches(p.unproject(copy), r187("unproject"));
});
