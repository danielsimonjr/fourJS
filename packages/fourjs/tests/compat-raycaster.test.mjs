import * as THREE from "three";
import { expect, it } from "vitest";
import { Raycaster } from "../src/compat/raycaster.js";
import { Mesh } from "../src/compat/mesh.js";
import { PlaneGeometry } from "../src/compat/geometry.js";
import { Object3D, Group } from "../src/compat/object3d.js";
import { Vector3 } from "../src/compat/math.js";
import {
  PerspectiveCamera,
  OrthographicCamera,
} from "../src/compat/cameras.js";
import { BackSide, DoubleSide } from "../src/compat/basic.js";

function compareVector(a, b) {
  a.toArray().forEach((n, i) => expect(n).toBeCloseTo(b.toArray()[i], 10));
}
function compare(a, b) {
  expect(a.length).toBe(b.length);
  a.forEach((hit, i) => {
    const ref = b[i];
    expect(hit.distance).toBeCloseTo(ref.distance, 10);
    expect(hit.faceIndex).toBe(ref.faceIndex);
    expect(hit.object.name).toBe(ref.object.name);
    for (const attr of ["a", "b", "c", "materialIndex"])
      expect(hit.face[attr]).toBe(ref.face[attr]);
    for (const attr of ["point", "normal", "uv", "barycoord"])
      compareVector(hit[attr], ref[attr]);
    compareVector(hit.face.normal, ref.face.normal);
  });
}

it("casts through both camera types and rotated, scaled XR controller matrices", () => {
  const ref = new THREE.Raycaster(),
    picker = new Raycaster();
  for (const [camera, other] of [
    [new PerspectiveCamera(48, 2), new THREE.PerspectiveCamera(48, 2)],
    [
      new OrthographicCamera(-3, 3, 2, -2),
      new THREE.OrthographicCamera(-3, 3, 2, -2),
    ],
  ]) {
    for (const c of [camera, other]) {
      c.position.set(1, 2, 5);
      c.rotateY(0.24);
      c.updateMatrixWorld(true);
    }
    const mouse = { x: 0.35, y: -0.2 };
    ref.setFromCamera(mouse, other);
    picker.setFromCamera(mouse, camera);
    compareVector(picker.ray.origin, ref.ray.origin);
    compareVector(picker.ray.direction, ref.ray.direction);
    expect(picker.camera).toBe(camera);
  }
  const controller = new Object3D(),
    source = new THREE.Object3D();
  for (const c of [controller, source]) {
    c.position.set(-2, 1, 2);
    c.rotateX(0.3);
    c.scale.set(1, 3, 2);
    c.updateMatrixWorld(true);
  }
  expect(ref.setFromXRController(source)).toBe(ref);
  expect(picker.setFromXRController(controller)).toBe(picker);
  compareVector(picker.ray.origin, ref.ray.origin);
  compareVector(picker.ray.direction, ref.ray.direction);
});

it("sorts transformed triangle hits, respects layers, draw ranges, clipping and output identity", () => {
  const ref = new THREE.Raycaster(),
    picker = new Raycaster();
  ref.set(new THREE.Vector3(0.2, 0.4, 5), new THREE.Vector3(0, 0, -1));
  picker.set(new Vector3(0.2, 0.4, 5), new Vector3(0, 0, -1));
  const parent = new Group(),
    group = new THREE.Group();
  const first = new Mesh(new PlaneGeometry(3, 3)),
    a = new THREE.Mesh(new THREE.PlaneGeometry(3, 3));
  const second = first.clone(),
    b = a.clone();
  for (const [root, near, far] of [
    [parent, first, second],
    [group, a, b],
  ]) {
    near.name = "near";
    near.position.z = 1;
    far.name = "far";
    far.position.z = -2;
    root.layers.set(3);
    root.scale.set(1.5, 2, 0.5);
    root.add(far, near);
    root.updateMatrixWorld(true);
  }
  const hits = [];
  expect(picker.intersectObject(parent, true, hits)).toBe(hits);
  compare(hits, ref.intersectObject(group));
  expect(hits[0].object).toBe(first);
  expect(hits[1].object).toBe(second);
  expect(picker.intersectObject(parent, false)).toEqual([]);
  first.layers.set(2);
  a.layers.set(2);
  compare(
    picker.intersectObjects([second, first]),
    ref.intersectObjects([b, a]),
  );
  picker.layers.enable(2);
  ref.layers.enable(2);
  picker.far = ref.far = 5;
  compare(picker.intersectObject(parent), ref.intersectObject(group));
  second.geometry.setDrawRange(0, 0);
  b.geometry.setDrawRange(0, 0);
  expect(picker.intersectObject(parent)).toEqual([]);
});
it("picks solid triangles in wireframe mode with material sidedness and direct mesh calls", () => {
  const ref = new THREE.Raycaster(
    new THREE.Vector3(0.1, 0.2, -3),
    new THREE.Vector3(0, 0, 1),
  );
  const picker = new Raycaster(new Vector3(0.1, 0.2, -3), new Vector3(0, 0, 1));
  const mesh = new Mesh(new PlaneGeometry()),
    other = new THREE.Mesh(new THREE.PlaneGeometry());
  expect(picker.intersectObject(mesh)).toEqual([]);
  for (const side of [BackSide, DoubleSide]) {
    mesh.material.side = other.material.side = side;
    mesh.material.wireframe = other.material.wireframe = true;
    mesh.syncResources();
    const wire = mesh.native.geometry;
    const hits = [],
      expected = [];
    other.raycast(ref, expected);
    mesh.raycast(picker, hits);
    expect(hits.length).toBe(1);
    compare(hits, expected);
    expect(mesh.native.geometry).toBe(wire);
  }
});
it("lets a custom raycast stop recursion without changing child masks", () => {
  const root = new Group(),
    child = new Object3D();
  root.add(child);
  let calls = 0;
  root.raycast = () => false;
  child.raycast = () => calls++;
  new Raycaster().intersectObject(root);
  expect(calls).toBe(0);
  root.layers.disableAll();
  new Raycaster().intersectObject(root);
  expect(calls).toBe(1);
});
