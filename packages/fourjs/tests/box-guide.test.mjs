import { expect, it } from "vitest";
import * as THREE from "three";
import { Box3, Vector3 } from "@fourjs/math";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group, resolveWorldTransform } from "@fourjs/scene";
import { BoxGuide } from "../src/box-guide.js";

function segments(points) {
  const result = [];
  for (let i = 0; i < points.length; i += 2)
    result.push(
      [points[i], points[i + 1]].sort((a, b) => a.localeCompare(b)).join(":"),
    );
  return result.sort((a, b) => a.localeCompare(b));
}
function compare(native, upstream) {
  upstream.updateMatrixWorld(true);
  const g = upstream.geometry,
    positions = native.geometry.positions;
  const key = (p) => [p.x, p.y, p.z].map((v) => Math.round(v * 1e4)).join(",");
  const actual = Array.from({ length: positions.length / 3 }, (_, i) =>
    key(
      new Vector3()
        .fromArray(positions, i * 3)
        .applyMatrix4(resolveWorldTransform(native)),
    ),
  );
  const expected = Array.from(g.index.array, (i) =>
    key(
      new THREE.Vector3()
        .fromBufferAttribute(g.attributes.position, i)
        .applyMatrix4(upstream.matrixWorld),
    ),
  );
  expect(segments(actual)).toEqual(segments(expected));
}
it("tracks a mutable world-space box independently of its own transformed parent", () => {
  const box = new Box3(),
    guide = new BoxGuide(box);
  const parent = new Group();
  parent.position.set(-2, 3, 4);
  parent.scale.set(2, 3, 4);
  parent.add(guide);
  expect(guide.visible).toBe(false);
  const ref = new THREE.Box3Helper(new THREE.Box3());
  for (const [lo, hi] of [
    [
      [-2, 1, 4],
      [3, 5, 9],
    ],
    [
      [1, 2, 3],
      [1, 4, 3],
    ],
  ]) {
    box.min.fromArray(lo);
    box.max.fromArray(hi);
    ref.box.min.fromArray(lo);
    ref.box.max.fromArray(hi);
    guide.update();
    expect(guide.visible).toBe(true);
    compare(guide, ref);
  }
  box.makeEmpty();
  guide.update();
  expect(guide.visible).toBe(false);
  guide.dispose();
  ref.dispose();
  expect(guide.geometry.disposed).toBe(true);
  expect(guide.material.disposed).toBe(true);
});
it("tracks a transformed subtree as its mesh moves and supports changing targets", () => {
  const positions = Float32Array.of(-2, -1, 0, 2, 2, 0, 1, -1, 2);
  const mesh = new Mesh(new BufferGeometry({ positions }), new UnlitMaterial());
  const geo = new THREE.BufferGeometry().setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3),
  );
  const other = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  const scene = new Group(),
    target = new Group(),
    refScene = new THREE.Group(),
    refTarget = new THREE.Group();
  scene.add(target);
  target.add(mesh);
  refScene.add(refTarget);
  refTarget.add(other);
  scene.position.set(4, 0, 2);
  refScene.position.set(4, 0, 2);
  target.rotation.setFromAxisAngle(new Vector3(0, 0, 1), 0.7);
  refTarget.rotation.z = 0.7;
  const guide = new BoxGuide(new Box3());
  guide.target = target;
  const ref = new THREE.BoxHelper(refTarget);
  for (const x of [2, -5]) {
    mesh.position.set(x, 0, 0);
    other.position.x = x;
    refScene.updateMatrixWorld(true);
    ref.update();
    guide.update();
    compare(guide, ref);
  }
  target.remove(mesh);
  guide.update();
  expect(guide.visible).toBe(false);
  expect(mesh.geometry.disposed).toBe(false);
  guide.dispose();
  ref.dispose();
  geo.dispose();
  other.material.dispose();
  mesh.geometry.dispose();
  mesh.material.dispose();
});
