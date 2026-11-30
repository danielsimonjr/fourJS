import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import {
  Group,
  applyNodeMatrix4,
  rotateNodeOnAxis,
  translateNodeOnAxis,
  setNodeWorldMatrix,
  getNodeWorldPosition,
  getNodeWorldQuaternion,
  getNodeWorldScale,
  findNodeByProperty,
  findNodesByProperty,
  resolveWorldTransform,
  walkAncestors,
  walkSubtree,
  localToWorld,
  worldToLocal,
  reparentPreservingWorld,
} from "../src/index.js";

function equal(
  actual: ArrayLike<number>,
  reference: ArrayLike<number>,
  digits = 8,
) {
  expect(actual.length).toBe(reference.length);
  for (let i = 0; i < actual.length; i++)
    expect(actual[i]).toBeCloseTo(reference[i], digits);
}
describe("r187 nested Object3D rigs", () => {
  it.each([true, false])(
    "preserves local matrix and reflected world queries with matrixAutoUpdate=%s",
    (auto) => {
      const root = new Group(),
        arm = new Group(),
        tip = new Group();
      const R = new THREE.Group(),
        A = new THREE.Group(),
        T = new THREE.Group();
      root.add(arm);
      arm.add(tip);
      R.add(A);
      A.add(T);
      root.position.set(3, -2, 4);
      R.position.set(3, -2, 4);
      root.scale.set(-2, 2, 2);
      R.scale.set(-2, 2, 2);
      arm.position.set(1, 2, 0);
      A.position.set(1, 2, 0);
      tip.position.set(0.2, -0.5, 1);
      T.position.set(0.2, -0.5, 1);
      tip.transform.pivot.set(0.3, 0.4, -0.1);
      T.pivot = new THREE.Vector3(0.3, 0.4, -0.1);
      const axis = new Vector3(1, 2, 3).normalize(),
        a = new THREE.Vector3(1, 2, 3).normalize();
      expect(rotateNodeOnAxis(arm, axis, 0.54)).toBe(arm);
      A.rotateOnAxis(a, 0.54);
      rotateNodeOnAxis(arm, new Vector3(1, 0, 0), -0.2, "parent");
      A.rotateOnWorldAxis(new THREE.Vector3(1, 0, 0), -0.2);
      expect(translateNodeOnAxis(tip, axis, 2.3)).toBe(tip);
      T.translateOnAxis(a, 2.3);
      tip.transform.updateLocalMatrix();
      T.updateMatrix();
      tip.transform.matrixAutoUpdate = T.matrixAutoUpdate = auto;
      const m = new THREE.Matrix4()
        .makeRotationY(0.36)
        .scale(new THREE.Vector3(-0.8, 0.8, 0.8));
      if (!auto) m.elements[4] += 0.3;
      expect(applyNodeMatrix4(tip, new Matrix4().fromArray(m.elements))).toBe(
        tip,
      );
      T.applyMatrix4(m);
      R.updateMatrixWorld(true);
      equal(resolveWorldTransform(tip).elements, T.matrixWorld.elements);
      equal(tip.position.toArray(), T.position.toArray());
      equal(tip.scale.toArray(), T.scale.toArray());
      equal(
        getNodeWorldPosition(tip, new Vector3()).toArray(),
        T.getWorldPosition(new THREE.Vector3()).toArray(),
      );
      equal(
        getNodeWorldScale(tip, new Vector3()).toArray(),
        T.getWorldScale(new THREE.Vector3()).toArray(),
      );
      equal(
        getNodeWorldQuaternion(tip, new Quaternion()).toArray(),
        T.getWorldQuaternion(new THREE.Quaternion()).toArray(),
      );
      const point = new Vector3(1, -2, 0.3),
        actual = localToWorld(tip, point.clone()),
        expected = T.localToWorld(new THREE.Vector3(1, -2, 0.3));
      equal(actual.toArray(), expected.toArray());
      equal(worldToLocal(tip, actual).toArray(), point.toArray());
      root.position.x += 3;
      root.transform.markDirty();
      R.position.x += 3;
      R.updateMatrixWorld(true);
      equal(
        getNodeWorldPosition(tip, new Vector3()).toArray(),
        T.getWorldPosition(new THREE.Vector3()).toArray(),
      );
    },
  );
  it("preserves hierarchy event order, ancestor and visible traversal, and property query accumulation", () => {
    const root = new Group(),
      left = new Group(),
      right = new Group(),
      leaf = new Group(),
      other = new Group();
    const R = new THREE.Group(),
      L = new THREE.Group(),
      Q = new THREE.Group(),
      T = new THREE.Group(),
      O = new THREE.Group();
    for (const [n, r, name] of [
      [root, R, "root"],
      [left, L, "branch"],
      [right, Q, "branch"],
      [leaf, T, "leaf"],
      [other, O, "other"],
    ] as const) {
      n.name = r.name = name;
    }
    root.add(left, right);
    R.add(L, Q);
    left.add(leaf);
    L.add(T);
    right.add(other);
    Q.add(O);
    const events: string[] = [],
      refs: string[] = [];
    for (const e of ["added", "removed"] as const) {
      leaf.on(e, () => events.push(e));
      T.addEventListener(e, () => refs.push(e));
    }
    left.on("childremoved", () => events.push("childremoved"));
    L.addEventListener("childremoved", () => refs.push("childremoved"));
    right.on("childadded", () => events.push("childadded"));
    Q.addEventListener("childadded", () => refs.push("childadded"));
    reparentPreservingWorld(leaf, right);
    Q.attach(T);
    expect(events).toEqual(refs);
    right.visible = Q.visible = false;
    const visible: string[] = [],
      ancestors: string[] = [];
    R.traverseVisible((o) => visible.push(o.name));
    T.traverseAncestors((o) => ancestors.push(o.name));
    expect([...walkSubtree(root, true)].map((n) => n.name)).toEqual(visible);
    expect([...walkAncestors(leaf)].map((n) => n.name)).toEqual(ancestors);
    expect(findNodeByProperty(root, "name", "branch")).toBe(left);
    expect(findNodeByProperty(root, "id", root.id)).toBe(root);
    expect(findNodeByProperty(root, "name", "absent")).toBeUndefined();
    expect(
      findNodesByProperty(root, "name", "branch", [other]).map((n) => n.name),
    ).toEqual(R.getObjectsByProperty("name", "branch", [O]).map((n) => n.name));
    expect(findNodesByProperty(root, "name", "none")).toEqual([]);
  });
});

it("preserves an authored world matrix and resolves its moving descendants", () => {
  const root = new Group(),
    arm = new Group(),
    tip = new Group();
  const reference = new THREE.Group(),
    joint = new THREE.Group(),
    end = new THREE.Group();
  root.add(arm);
  arm.add(tip);
  reference.add(joint);
  joint.add(end);
  arm.position.set(0, 5, 0);
  joint.position.set(0, 5, 0);
  const compare = () => {
    reference.updateMatrixWorld(true);
    equal(resolveWorldTransform(tip).elements, end.matrixWorld.elements);
  };
  compare();
  joint.matrixWorldAutoUpdate = false;
  for (const distance of [7, -3]) {
    joint.matrixWorld.makeTranslation(2, distance, 1);
    setNodeWorldMatrix(
      arm,
      new Matrix4().fromArray(joint.matrixWorld.elements),
    );
    root.position.set(distance, 0, 0);
    reference.position.set(distance, 0, 0);
    tip.position.set(0, 1, distance);
    end.position.set(0, 1, distance);
    compare();
  }
  setNodeWorldMatrix(arm, new Matrix4());
  joint.matrixWorld.identity();
  compare();
  arm.transform.matrixWorldAutoUpdate = true;
  joint.matrixWorldAutoUpdate = true;
  compare();
});
