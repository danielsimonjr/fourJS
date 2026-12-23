import * as F from "../src/compat/three.js";
import { resolveWorldTransform } from "@fourjs/scene";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

function equivalent(a, expected) {
  const actual = a.toArray();
  expect(actual.length).toBe(expected.length);
  actual.forEach((v, i) =>
    typeof v === "number"
      ? expect(v).toBeCloseTo(expected[i], 10)
      : expect(v).toBe(expected[i]),
  );
}
function checkPose(node, reference) {
  equivalent(node.position, reference.position);
  equivalent(node.rotation, reference.rotation);
  equivalent(node.quaternion, reference.quaternion);
  equivalent(node.scale, reference.scale);
  equivalent(node.getWorldPosition(new F.Vector3()), reference.worldPosition);
  equivalent(
    node.getWorldQuaternion(new F.Quaternion()),
    reference.worldQuaternion,
  );
  equivalent(node.getWorldScale(new F.Vector3()), reference.worldScale);
  equivalent(node.getWorldDirection(new F.Vector3()), reference.worldDirection);
  equivalent(node.matrix, reference.matrix);
  equivalent(node.matrixWorld, reference.matrixWorld);
}

function graph({ Scene, Group, Object3D }) {
  const scene = new Scene(),
    group = new Group(),
    point = new Object3D(),
    other = new Group();
  scene.name = "root";
  group.name = "arm";
  point.name = "tip";
  other.name = "origin";
  scene.position.y = 2;
  group.position.set(-1, 2, -3);
  group.rotation.set(0.2, 0.5, 0.4, "YZX");
  group.scale.setScalar(2);
  point.position.set(2, 3, 4);
  point.rotation.x = 0.23;
  point.scale.set(1, 2, 1);
  group.add(point);
  scene.add(group, other);
  return { scene, group, point, other };
}

it("runs the same Scene, Group and Object3D transform sequence as r187 on a live native tree", () => {
  const r187 = recording.inOrder("transforms");
  const a = graph(F);
  expect(a.point.parent).toBe(a.group);
  expect(a.group.native.children[0]).toBe(a.point.native);
  expect(a.scene.native.children).toEqual([a.group.native, a.other.native]);
  const original = resolveWorldTransform(a.point.native).clone();
  a.point.position.x = 7;
  expect(resolveWorldTransform(a.point.native).equals(original)).toBe(false);
  checkPose(a.point, r187("pose"));
  for (const update of [
    (n, m) => n.setRotationFromEuler(new m.Euler(0.2, 0.4, -0.2, "XZY")),
    (n, m) => n.setRotationFromAxisAngle(new m.Vector3(1, 0, 0), 0.4),
    (n, m) => n.setRotationFromMatrix(new m.Matrix4().makeRotationY(0.75)),
    (n, m) => n.setRotationFromQuaternion(new m.Quaternion(0, 1, 0, 0)),
    (n, m) =>
      n.applyQuaternion(
        new m.Quaternion().setFromAxisAngle(new m.Vector3(0, 0, 1), 0.2),
      ),
    (n, m) =>
      n
        .rotateX(-0.1)
        .rotateY(-0.5)
        .rotateZ(0.7)
        .rotateOnWorldAxis(new m.Vector3(0, 1, 0), 0.1),
    (n, m) =>
      n
        .rotateOnAxis(new m.Vector3(0, 0, 1), -0.3)
        .translateOnAxis(new m.Vector3(0, 1, 0), 5)
        .translateX(1)
        .translateY(-2)
        .translateZ(0.4),
    (n, m) => n.lookAt(new m.Vector3(-2, 0, 1)),
    (n) => n.lookAt(0, 4, -5),
    (n, m) => n.applyMatrix4(new m.Matrix4().makeTranslation(3, 4, 5)),
    (n, m) => {
      n.pivot = new m.Vector3(0.4, -0.5, 1);
      n.rotation.z += 0.5;
    },
  ]) {
    update(a.point, F);
    checkPose(a.point, r187("pose"));
  }
  const p = new F.Vector3(-2, 4, -6);
  expect(a.point.localToWorld(p)).toBe(p);
  equivalent(p, r187("localToWorld"));
  equivalent(a.point.worldToLocal(p), r187("worldToLocal"));
  a.other.attach(a.point);
  checkPose(a.point, r187("pose"));
});

it("resolves mixed Euler and quaternion assignments, including writes through native APIs", () => {
  const r187 = recording.inOrder("rotation orders");
  const n = new F.Object3D();
  for (const order of ["XYZ", "XZY", "ZXY", "ZYX", "YZX", "YXZ"]) {
    n.rotation.order = order;
    n.rotation.x = -0.78;
    n.rotation.y = 0.14;
    checkPose(n, r187("pose"));
    n.native.rotation.copy(new F.Quaternion(0.5, -0.5, 0.5, 0.5));
    checkPose(n, r187("pose"));
    n.quaternion.z = -0.5;
    checkPose(n, r187("pose"));
  }
});

function hierarchy(m) {
  const { scene, point, group, other } = graph(m);
  const actions = [];
  for (const node of [scene, point, group, other]) {
    for (const kind of [
      "added",
      "removed",
      "childadded",
      "childremoved",
      "dispose",
    ])
      node.addEventListener(kind, function (event) {
        actions.push([
          event.type,
          this.name,
          event.target.name,
          event.child?.name,
          this.parent?.name,
        ]);
      });
  }
  group.add(point);
  other.add(point);
  point.removeFromParent();
  group.add(point);
  scene.add(group);
  const list = (walk) => {
    const names = [];
    walk((n) => names.push(n.name));
    return names;
  };
  actions.push(
    list((cb) => scene.traverse(cb)),
    list((cb) => point.traverseAncestors(cb)),
  );
  group.visible = false;
  actions.push(list((cb) => scene.traverseVisible(cb)));
  expect(scene.getObjectById(point.id)).toBe(point);
  expect(scene.getObjectByName("tip")).toBe(point);
  expect(scene.getObjectByProperty("isGroup", true)).toBe(other);
  expect(scene.getObjectByName("none")).toBeUndefined();
  const result = [point];
  expect(scene.getObjectsByProperty("type", "Group", result)).toBe(result);
  actions.push(result.map((n) => n.name));
  scene.remove(group);
  scene.clear();
  scene.dispose();
  return actions;
}
it("orders traversal, filtered queries, reparenting and disposal events like r187", () => {
  expect(hierarchy(F)).toEqual(recording("hierarchy"));
});

function layers(m) {
  const a = new m.Layers(),
    b = new m.Layers(),
    states = [];
  for (const op of [
    "set",
    "toggle",
    "enable",
    "disable",
    "enableAll",
    "disableAll",
  ]) {
    for (const i of [0, 5, 31]) {
      a[op](i);
      states.push([a.mask, a.test(b), a.isEnabled(i)]);
    }
  }
  return states;
}
it("retains 32 layer bits and the native unsigned mask", () => {
  const r187 = recording.inOrder("retains 32 layer bits and the native");

  expect(layers(F)).toEqual(r187("layers"));
  const n = new F.Group();
  n.layers.enableAll();
  expect(n.native.layers).toBe(0xffffffff);
  n.native.layers = 5;
  expect(n.layers.mask).toBe(5);
});

it("copies a subtree, independent user data and manual matrices like r187", () => {
  const r187 = recording.inOrder("subtree copy");
  const { scene, group, point } = graph(F);
  function prepare(m) {
    m.point.userData = { nested: { name: "tag" } };
    m.point.matrixAutoUpdate = false;
    m.point.matrix.makeTranslation(1, -2, 3);
    m.point.matrixWorldNeedsUpdate = true;
    m.group.layers.set(7);
    m.scene.updateMatrixWorld(true);
  }
  prepare({ scene, group, point });
  const a = scene.clone();
  expect(a.getObjectByName("tip").userData).not.toBe(point.userData);
  expect(a.getObjectByName("arm").layers.mask).toBe(128);
  expect(a.clone(false).children).toHaveLength(0);
  checkPose(a.getObjectByName("tip"), r187("pose"));
  const copy = new F.Group().copy(group, false);
  expect(copy.children).toHaveLength(0);
  copy.updateMatrix();
  equivalent(copy.matrix, group.matrix.toArray());
});

it("projects and unprojects points through the r187 Vector3 camera contract", () => {
  const r187 = recording.inOrder("projection");
  function project(m) {
    const world = new m.Matrix4().makeTranslation(0.5, 1, 2);
    const projection = new m.Matrix4().makePerspective(-1, 1, 1, -1, 0.1, 50);
    const camera = {
      matrixWorld: world,
      matrixWorldInverse: world.clone().invert(),
      projectionMatrix: projection,
      projectionMatrixInverse: projection.clone().invert(),
    };
    const point = new m.Vector3(4, 0, -5)
      .applyEuler(new m.Euler(0.3, 0.2, -0.1))
      .applyAxisAngle(new m.Vector3(0, 1, 0), 0.7);
    return [
      point.clone().project(camera),
      point.clone().project(camera).unproject(camera),
    ];
  }
  const a = project(F),
    b = r187("points");
  a.forEach((v, i) => equivalent(v, b[i]));
});

it("matches explicit Object3D operations with supplied axes, targets and copies", () => {
  const r187 = recording.inOrder("object operations");
  const native = new F.Object3D();
  const fAxis = new F.Vector3(...r187("axis"));
  native.setRotationFromAxisAngle(fAxis, 0.4);
  equivalent(native.quaternion, r187("quaternion"));
  native.setRotationFromMatrix(new F.Matrix4().makeRotationZ(0.4));
  equivalent(native.rotation, r187("rotation"));
  native.setRotationFromEuler(new F.Euler(0.25, -0.3, 0.18));
  equivalent(native.quaternion, r187("quaternion"));
  native.setRotationFromQuaternion(new F.Quaternion(0, 1, 0, 0));
  equivalent(native.rotation, r187("rotation"));
  native.applyQuaternion(new F.Quaternion().setFromAxisAngle(fAxis, 0.5));
  native.rotateX(0.3).rotateY(-0.7).translateX(2).translateY(-4).translateZ(5);
  native.updateWorldMatrix(true, true);
  equivalent(native.matrixWorld, r187("matrixWorld"));
  equivalent(native.getWorldDirection(new F.Vector3()), r187("Vector3"));
  const copy = new F.Object3D();
  copy.copy(native);
  copy.name = "tip";
  native.add(copy);
  expect(native.getObjectById(copy.id).name).toBe("tip");
  expect(native.getObjectByName("tip").name).toBe("tip");
  expect(native.getObjectByProperty("name", "tip").type).toBe("Object3D");
  const events = [];
  native.addEventListener("dispose", (event) => events.push(event.target));
  native.dispose();
  expect(events[0]).toBe(native);
});

it("matches the r187 base no-op render hooks and unconstrained frustum without claiming mesh behavior", () => {
  const node = new F.Object3D();
  const actual = [];
  node.raycast(new F.Raycaster(), actual);
  expect(actual).toEqual([]);
  expect(node.intersectsFrustum(new F.Frustum())).toBe(true);
  expect(node.onBeforeRender()).toBe(undefined);
  expect(node.onAfterRender()).toBe(undefined);
  expect(node.onBeforeShadow()).toBe(undefined);
  expect(node.onAfterShadow()).toBe(undefined);
});

it("matches the r187 Layers mask at signed boundaries and selective disable", () => {
  const r187 = recording.inOrder("Layers mask at signed boundaries");

  const native = new F.Layers();
  native.enableAll();
  expect(native.mask).toBe(-1);
  native.toggle(31);
  expect(native.mask).toBe(r187("ref.mask"));
  native.disable(5);
  expect(native.mask).toBe(r187("ref.mask 2"));
  expect(native.isEnabled(5)).toBe(false);
  expect(native.isEnabled(17)).toBe(true);
});

it("matches plain Scene JSON and listener snapshot semantics", () => {
  const r187 = recording.inOrder("plain Scene JSON and listener snapshot");

  const scene = new F.Scene();
  const group = new F.Group();
  scene.uuid = "2993e31a-377e-457f-b972-5a78c530c064";
  group.uuid = "1632d917-ebca-4a06-bab1-fdac068afba9";
  group.name = "container";
  scene.add(group);
  expect(scene.toJSON()).toEqual(r187("toJSON"));
  const native = new F.EventDispatcher();
  function run(dispatcher) {
    const calls = [];
    const second = () => calls.push("second");
    function first(e) {
      calls.push(e.target === this);
      this.removeEventListener(e.type, second);
    }
    dispatcher.addEventListener("change", first);
    dispatcher.addEventListener("change", second);
    dispatcher.addEventListener("change", first);
    const event = { type: "change" };
    dispatcher.dispatchEvent(event);
    dispatcher.dispatchEvent(event);
    calls.push(dispatcher.hasEventListener("change", second), event.target);
    return calls;
  }
  expect(run(native)).toEqual(r187("run"));
});
