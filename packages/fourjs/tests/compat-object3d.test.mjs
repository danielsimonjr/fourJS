import * as T from "three";
import * as F from "../src/compat/three.js";
import { resolveWorldTransform } from "@fourjs/scene";
import { expect, it } from "vitest";

function equivalent(a, b) {
  const actual = a.toArray(),
    expected = b.toArray();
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
  equivalent(
    node.getWorldPosition(new F.Vector3()),
    reference.getWorldPosition(new T.Vector3()),
  );
  equivalent(
    node.getWorldQuaternion(new F.Quaternion()),
    reference.getWorldQuaternion(new T.Quaternion()),
  );
  equivalent(
    node.getWorldScale(new F.Vector3()),
    reference.getWorldScale(new T.Vector3()),
  );
  equivalent(
    node.getWorldDirection(new F.Vector3()),
    reference.getWorldDirection(new T.Vector3()),
  );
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
  const a = graph(F),
    b = graph(T);
  expect(a.point.parent).toBe(a.group);
  expect(a.group.native.children[0]).toBe(a.point.native);
  expect(a.scene.native.children).toEqual([a.group.native, a.other.native]);
  const original = resolveWorldTransform(a.point.native).clone();
  a.point.position.x = b.point.position.x = 7;
  expect(resolveWorldTransform(a.point.native).equals(original)).toBe(false);
  checkPose(a.point, b.point);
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
    update(b.point, T);
    checkPose(a.point, b.point);
  }
  const p = new F.Vector3(-2, 4, -6),
    ref = new T.Vector3(-2, 4, -6);
  expect(a.point.localToWorld(p)).toBe(p);
  equivalent(p, b.point.localToWorld(ref));
  equivalent(a.point.worldToLocal(p), b.point.worldToLocal(ref));
  a.other.attach(a.point);
  b.other.attach(b.point);
  checkPose(a.point, b.point);
});

it("resolves mixed Euler and quaternion assignments, including writes through native APIs", () => {
  const n = new F.Object3D(),
    ref = new T.Object3D();
  for (const order of ["XYZ", "XZY", "ZXY", "ZYX", "YZX", "YXZ"]) {
    n.rotation.order = ref.rotation.order = order;
    n.rotation.x = ref.rotation.x = -0.78;
    n.rotation.y = ref.rotation.y = 0.14;
    checkPose(n, ref);
    n.native.rotation.copy(new F.Quaternion(0.5, -0.5, 0.5, 0.5));
    ref.quaternion.set(0.5, -0.5, 0.5, 0.5);
    checkPose(n, ref);
    n.quaternion.z = ref.quaternion.z = -0.5;
    checkPose(n, ref);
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
  expect(hierarchy(F)).toEqual(hierarchy(T));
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
  expect(layers(F)).toEqual(layers(T));
  const n = new F.Group();
  n.layers.enableAll();
  expect(n.native.layers).toBe(0xffffffff);
  n.native.layers = 5;
  expect(n.layers.mask).toBe(5);
});

it("copies a subtree, independent user data and manual matrices like r187", () => {
  const { scene, group, point } = graph(F),
    ref = graph(T);
  for (const m of [{ scene, group, point }, ref]) {
    m.point.userData = { nested: { name: "tag" } };
    m.point.matrixAutoUpdate = false;
    m.point.matrix.makeTranslation(1, -2, 3);
    m.point.matrixWorldNeedsUpdate = true;
    m.group.layers.set(7);
    m.scene.updateMatrixWorld(true);
  }
  const a = scene.clone(),
    b = ref.scene.clone();
  expect(a.getObjectByName("tip").userData).not.toBe(point.userData);
  expect(a.getObjectByName("arm").layers.mask).toBe(
    b.getObjectByName("arm").layers.mask,
  );
  expect(a.clone(false).children).toHaveLength(0);
  checkPose(a.getObjectByName("tip"), b.getObjectByName("tip"));
  const copy = new F.Group().copy(group, false);
  expect(copy.children).toHaveLength(0);
  copy.updateMatrix();
  equivalent(copy.matrix, group.matrix);
});

it("projects and unprojects points through the r187 Vector3 camera contract", () => {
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
    b = project(T);
  a.forEach((v, i) => equivalent(v, b[i]));
});

it("matches explicit Object3D operations with supplied axes, targets and copies", () => {
  const native = new F.Object3D(),
    ref = new T.Object3D();
  const axis = new T.Vector3(1, 2, -1).normalize(),
    fAxis = new F.Vector3(...axis);
  ref.setRotationFromAxisAngle(axis, 0.4);
  native.setRotationFromAxisAngle(fAxis, 0.4);
  equivalent(native.quaternion, ref.quaternion);
  ref.setRotationFromMatrix(new T.Matrix4().makeRotationZ(0.4));
  native.setRotationFromMatrix(new F.Matrix4().makeRotationZ(0.4));
  equivalent(native.rotation, ref.rotation);
  ref.setRotationFromEuler(new T.Euler(0.25, -0.3, 0.18));
  native.setRotationFromEuler(new F.Euler(0.25, -0.3, 0.18));
  equivalent(native.quaternion, ref.quaternion);
  ref.setRotationFromQuaternion(new T.Quaternion(0, 1, 0, 0));
  native.setRotationFromQuaternion(new F.Quaternion(0, 1, 0, 0));
  equivalent(native.rotation, ref.rotation);
  ref.applyQuaternion(new T.Quaternion().setFromAxisAngle(axis, 0.5));
  native.applyQuaternion(new F.Quaternion().setFromAxisAngle(fAxis, 0.5));
  ref.rotateX(0.3);
  ref.rotateY(-0.7);
  ref.translateX(2);
  ref.translateY(-4);
  ref.translateZ(5);
  native.rotateX(0.3).rotateY(-0.7).translateX(2).translateY(-4).translateZ(5);
  ref.updateWorldMatrix(true, true);
  native.updateWorldMatrix(true, true);
  equivalent(native.matrixWorld, ref.matrixWorld);
  equivalent(
    native.getWorldDirection(new F.Vector3()),
    ref.getWorldDirection(new T.Vector3()),
  );
  const target = new T.Object3D(),
    copy = new F.Object3D();
  target.copy(ref);
  copy.copy(native);
  target.name = copy.name = "tip";
  ref.add(target);
  native.add(copy);
  expect(native.getObjectById(copy.id).name).toBe(
    ref.getObjectById(target.id).name,
  );
  expect(native.getObjectByName("tip").name).toBe(
    ref.getObjectByName("tip").name,
  );
  expect(native.getObjectByProperty("name", "tip").type).toBe(
    ref.getObjectByProperty("name", "tip").type,
  );
  const events = [];
  ref.addEventListener("dispose", (event) => events.push(event.target));
  native.addEventListener("dispose", (event) => events.push(event.target));
  ref.dispose();
  native.dispose();
  expect(events[0]).toBe(ref);
  expect(events[1]).toBe(native);
});

it("matches the r187 base no-op render hooks and unconstrained frustum without claiming mesh behavior", () => {
  const ref = new T.Object3D(),
    node = new F.Object3D();
  const raycaster = new T.Raycaster(),
    actual = [],
    expected = [];
  ref.raycast(raycaster, expected);
  node.raycast(raycaster, actual);
  expect(actual).toEqual(expected);
  const frustum = new T.Frustum();
  expect(node.intersectsFrustum(frustum)).toBe(ref.intersectsFrustum(frustum));
  expect(node.onBeforeRender()).toBe(ref.onBeforeRender());
  expect(node.onAfterRender()).toBe(ref.onAfterRender());
  expect(node.onBeforeShadow()).toBe(ref.onBeforeShadow());
  expect(node.onAfterShadow()).toBe(ref.onAfterShadow());
});

it("matches the r187 Layers mask at signed boundaries and selective disable", () => {
  const ref = new T.Layers(),
    native = new F.Layers();
  ref.enableAll();
  native.enableAll();
  expect(native.mask).toBe(ref.mask);
  ref.toggle(31);
  native.toggle(31);
  expect(native.mask).toBe(ref.mask);
  ref.disable(5);
  native.disable(5);
  expect(native.mask).toBe(ref.mask);
  expect(native.isEnabled(5)).toBe(ref.isEnabled(5));
  expect(native.isEnabled(17)).toBe(ref.isEnabled(17));
});

it("matches plain Scene JSON and listener snapshot semantics", () => {
  const scene = new F.Scene(),
    ref = new T.Scene();
  const group = new F.Group(),
    other = new T.Group();
  scene.uuid = ref.uuid;
  group.uuid = other.uuid;
  group.name = other.name = "container";
  scene.add(group);
  ref.add(other);
  expect(scene.toJSON()).toEqual(ref.toJSON());
  const original = new T.EventDispatcher(),
    native = new F.EventDispatcher();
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
  expect(run(native)).toEqual(run(original));
});
