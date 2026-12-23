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
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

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
      const r187 = recording.inOrder(
        `preserves local matrix and reflected world ${auto}`,
      );

      const root = new Group(),
        arm = new Group(),
        tip = new Group();
      root.add(arm);
      arm.add(tip);
      root.position.set(3, -2, 4);
      root.scale.set(-2, 2, 2);
      arm.position.set(1, 2, 0);
      tip.position.set(0.2, -0.5, 1);
      tip.transform.pivot.set(0.3, 0.4, -0.1);
      const axis = new Vector3(1, 2, 3).normalize();
      expect(rotateNodeOnAxis(arm, axis, 0.54)).toBe(arm);
      rotateNodeOnAxis(arm, new Vector3(1, 0, 0), -0.2, "parent");
      expect(translateNodeOnAxis(tip, axis, 2.3)).toBe(tip);
      tip.transform.updateLocalMatrix();
      tip.transform.matrixAutoUpdate = auto;
      expect(applyNodeMatrix4(tip, new Matrix4().fromArray(r187("m")))).toBe(
        tip,
      );
      equal(resolveWorldTransform(tip).elements, r187("matrixWorld"));
      equal(tip.position.toArray(), r187("position"));
      equal(tip.scale.toArray(), r187("scale"));
      equal(
        getNodeWorldPosition(tip, new Vector3()).toArray(),
        r187("getWorldPosition"),
      );
      equal(
        getNodeWorldScale(tip, new Vector3()).toArray(),
        r187("getWorldScale"),
      );
      equal(
        getNodeWorldQuaternion(tip, new Quaternion()).toArray(),
        r187("getWorldQuaternion"),
      );
      const point = new Vector3(1, -2, 0.3),
        actual = localToWorld(tip, point.clone());
      equal(actual.toArray(), r187("expected"));
      equal(worldToLocal(tip, actual).toArray(), point.toArray());
      root.position.x += 3;
      root.transform.markDirty();
      equal(
        getNodeWorldPosition(tip, new Vector3()).toArray(),
        r187("T.getWorldPosition"),
      );
    },
  );
  it("preserves hierarchy event order, ancestor and visible traversal, and property query accumulation", () => {
    const r187 = recording.inOrder("preserves hierarchy event order, ancestor");

    const root = new Group(),
      left = new Group(),
      right = new Group(),
      leaf = new Group(),
      other = new Group();
    for (const [n, name] of [
      [root, "root"],
      [left, "branch"],
      [right, "branch"],
      [leaf, "leaf"],
      [other, "other"],
    ] as const) {
      n.name = name;
    }
    root.add(left, right);
    left.add(leaf);
    right.add(other);
    const events: string[] = [];
    for (const e of ["added", "removed"] as const) {
      leaf.on(e, () => events.push(e));
    }
    left.on("childremoved", () => events.push("childremoved"));
    right.on("childadded", () => events.push("childadded"));
    reparentPreservingWorld(leaf, right);
    expect(events).toEqual(r187("refs"));
    right.visible = false;
    expect([...walkSubtree(root, true)].map((n) => n.name)).toEqual([
      "root",
      "branch",
    ]);
    expect([...walkAncestors(leaf)].map((n) => n.name)).toEqual([
      "branch",
      "root",
    ]);
    expect(findNodeByProperty(root, "name", "branch")).toBe(left);
    expect(findNodeByProperty(root, "id", root.id)).toBe(root);
    expect(findNodeByProperty(root, "name", "absent")).toBeUndefined();
    expect(
      findNodesByProperty(root, "name", "branch", [other]).map((n) => n.name),
    ).toEqual(["other", "branch", "branch"]);
    expect(findNodesByProperty(root, "name", "none")).toEqual([]);
  });
});

it("preserves an authored world matrix and resolves its moving descendants", () => {
  const r187 = recording.inOrder("preserves an authored world matrix");

  const root = new Group(),
    arm = new Group(),
    tip = new Group();
  root.add(arm);
  arm.add(tip);
  arm.position.set(0, 5, 0);
  const compare = () => {
    equal(resolveWorldTransform(tip).elements, r187("matrixWorld"));
  };
  compare();
  for (const distance of [7, -3]) {
    setNodeWorldMatrix(arm, new Matrix4().fromArray(r187("joint.matrixWorld")));
    root.position.set(distance, 0, 0);
    tip.position.set(0, 1, distance);
    compare();
  }
  setNodeWorldMatrix(arm, new Matrix4());
  compare();
  arm.transform.matrixWorldAutoUpdate = true;
  compare();
});
