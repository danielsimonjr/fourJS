import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ActionManager,
  ExecuteCodeAction,
  Mesh as BMesh,
  NullEngine,
  Observable,
  Ray,
  Scene as BScene,
  TransformNode,
  Vector3 as BVector,
  VertexData,
  StandardMaterial,
} from "@babylonjs/core";
import {
  Group,
  Scene,
  OrthographicCamera,
} from "../packages/scene/dist/index.js";
import { Mesh } from "../packages/render/dist/index.js";
import { BufferGeometry } from "../packages/geometry/dist/index.js";
import { UnlitMaterial } from "../packages/materials/dist/index.js";
import { Vector3 } from "../packages/math/dist/index.js";
import { SceneRaycaster } from "../packages/fourjs/dist/index.js";
import {
  PointerInput,
  createMeshPickable,
  SceneKeyEvent,
  buildPropagationPath,
  dispatchKeyEvent,
  bindGamepadConnections,
  routeGamepad,
} from "../packages/input/dist/index.js";
import {
  Button,
  Panel,
  collectPickables,
  focusedWidget,
  installKeyboardTraversal,
  keyboardFocusTarget,
} from "../packages/ui/dist/index.js";
import { fixture } from "./babylon-scene.mjs";

function host() {
  const handlers = new Map();
  const surface = {
    addEventListener(type, fn) {
      assert.ok(!handlers.has(type));
      handlers.set(type, fn);
    },
    removeEventListener(type, fn) {
      assert.equal(handlers.get(type), fn);
      handlers.delete(type);
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 100, height: 100 };
    },
  };
  return { surface, handlers };
}

function reference(t) {
  const engine = new NullEngine();
  t.after(() => engine.dispose());
  const scene = new BScene(engine);
  scene.useRightHandedSystem = true;
  return scene;
}

test("scene membership and parentage have different callback boundaries", async (t) => {
  const b = reference(t),
    trace = [];
  const added = new Promise((resolve) =>
    b.onNewMeshAddedObservable.addOnce((m) => {
      trace.push("add:" + m.name);
      resolve();
    }),
  );
  b.onMeshRemovedObservable.add((m) => trace.push("remove:" + m.name));
  const m = new BMesh("child", b);
  m.onDisposeObservable.add(() => trace.push("dispose"));
  assert.deepEqual(trace, []);
  await added;
  m.parent = new TransformNode("a", b);
  m.parent = new TransformNode("b", b);
  assert.deepEqual(trace, ["add:child"]);
  m.dispose();
  assert.deepEqual(trace, ["add:child", "remove:child", "dispose"]);
  assert.equal(m.onDisposeObservable.hasObservers(), false);
  b.dispose();
  assert.equal(b.onMeshRemovedObservable.hasObservers(), false);

  const root = new Scene(),
    a = new Group(),
    c = new Group(),
    child = new Group(),
    native = [];
  a.name = "a";
  c.name = "b";
  root.add(a, c);
  const off = [a, c].flatMap((parent) =>
    ["added", "removed"].map((type) =>
      parent.on("child" + type, (e) => native.push(type + ":" + e.parent.name)),
    ),
  );
  a.add(child);
  c.add(child);
  c.remove(child);
  assert.deepEqual(native, ["added:a", "removed:a", "added:b", "removed:b"]);
  for (const unsubscribe of off) unsubscribe();
  assert.equal(a.listenerCountAll() + c.listenerCountAll(), 0);
});

test("nested notification recurses in Observable and queues in fourJS", () => {
  const b = new Observable(),
    node = new Group(),
    upstream = [],
    native = [];
  b.add((n) => {
    upstream.push("a" + n);
    if (n === 1) b.notifyObservers(2);
  });
  b.add((n) => upstream.push("b" + n));
  b.notifyObservers(1);
  assert.deepEqual(upstream, ["a1", "a2", "b2", "b1"]);
  b.clear();
  const detach = node.on("childadded", ({ node: child }) => {
    native.push("a" + child.name);
    if (child.name === "1") node.add(Object.assign(new Group(), { name: "2" }));
  });
  const off = node.on("childadded", ({ node: child }) =>
    native.push("b" + child.name),
  );
  node.add(Object.assign(new Group(), { name: "1" }));
  assert.deepEqual(native, ["a1", "b1", "a2", "b2"]);
  detach();
  off();
  assert.equal(node.listenerCountAll(), 0);
});

test("closest transformed triangle receives the pick action despite far-first insertion", (t) => {
  const b = reference(t),
    root = new Group(),
    parent = new TransformNode(fixture.parent.name, b);
  parent.position.set(...fixture.parent.translation);
  parent.scaling.set(...fixture.parent.scale);
  root.position.set(...fixture.parent.translation);
  root.scale.set(...fixture.parent.scale);
  const actions = [],
    native = [];
  for (const [i, name] of fixture.targets.entries()) {
    const data = new VertexData();
    data.positions = fixture.positions.slice();
    data.indices = [0, 1, 2];
    const upstream = new BMesh(name, b);
    data.applyToMesh(upstream);
    upstream.material = new StandardMaterial(fixture.materials[i], b);
    upstream.parent = parent;
    upstream.position.z = i * 2;
    upstream.computeWorldMatrix(true);
    upstream.actionManager = new ActionManager(b);
    upstream.actionManager.registerAction(
      new ExecuteCodeAction(ActionManager.OnPickTrigger, () =>
        actions.push(name),
      ),
    );
    const mesh = new Mesh(
      new BufferGeometry({
        positions: new Float32Array(fixture.positions),
        indices: new Uint16Array(data.indices),
      }),
      new UnlitMaterial(),
    );
    mesh.name = name;
    mesh.position.z = i * 2;
    root.add(mesh);
    mesh.on("click", () => native.push(name));
  }
  const { surface, handlers } = host();
  const camera = new OrthographicCamera({
    left: -9,
    right: 11,
    top: 12,
    bottom: -8,
    near: 0.1,
    far: 10,
  });
  const pickables = root.children.map((mesh) => createMeshPickable(mesh));
  const input = new PointerInput(surface, {
    camera,
    pickables: () => pickables,
  });
  t.after(() => input.dispose());
  for (const x of [1, 8]) {
    for (const type of ["pointerdown", "pointerup"])
      handlers.get(type)({ pointerId: 1, clientX: (x + 9) * 5, clientY: 50 });
    const hit = b.pickWithRay(
      new Ray(new BVector(x, 2, 0), new BVector(0, 0, -1)),
    );
    const all = new SceneRaycaster()
      .set(new Vector3(x, 2, 0), new Vector3(0, 0, -1))
      .intersectObject(root);
    if (x === 8) {
      assert.equal(hit.hit, false);
      assert.deepEqual(all, []);
      continue;
    }
    assert.deepEqual(
      all.map((h) => h.object.name),
      ["Leg", "Arm"],
    );
    assert.equal(hit.pickedMesh.name, all[0].object.name);
    assert.ok(Math.abs(hit.distance - all[0].distance) < 1e-6);
    hit.pickedMesh.actionManager.processTrigger(ActionManager.OnPickTrigger);
  }
  assert.deepEqual(actions, ["Leg"]);
  assert.deepEqual(native, actions);
});

test("host replay through GUI picking, cancellation, traversal and disconnect", () => {
  const { surface, handlers } = host();
  const root = new Panel({
    width: 100,
    height: 100,
    interactive: false,
    layout: { type: "stack", direction: "row" },
  });
  const left = new Button({ width: 50, height: 100 }),
    right = new Button({ width: 50, height: 100 });
  root.add(left, right);
  root.layout();
  root.position.z = -5;
  const camera = new OrthographicCamera({
    left: 0,
    right: 100,
    top: 0,
    bottom: -100,
    near: 1,
    far: 10,
  });
  const input = new PointerInput(surface, {
    camera,
    pickables: () => collectPickables(root),
  });
  const focus = keyboardFocusTarget(root);
  const log = [];
  const off = [
    installKeyboardTraversal(root),
    bindGamepadConnections(surface, focus),
    left.on("pointerdown", (e) => input.setPointerCapture(left, e.pointerId)),
    left.on("pointercancel", () => log.push("cancel")),
    left.on("uiactivate", () => log.push("unwanted")),
    right.on("uiactivate", (e) => log.push(e.source)),
    left.on("gamepadconnection", (e) => log.push(e.sample.connected)),
    right.on("gamepad", (e) => log.push(e.sample.axes[0])),
    right.on("gamepadconnection", (e) => log.push(e.sample.connected)),
  ];
  const pointer = (type, clientX) =>
    handlers.get(type)({ pointerId: 4, clientX, clientY: 50 });
  pointer("pointerdown", 25);
  assert.equal(focusedWidget(root), left);
  assert.equal(input.getPointerCapture(4), left);
  pointer("pointermove", 75);
  assert.equal(left.pressed, true);
  pointer("pointercancel", 75);
  assert.equal(input.getPointerCapture(4), null);
  assert.equal(left.pressed, false);
  const gamepad = { id: "pad", index: 3, axes: [0.25], buttons: [] };
  handlers.get("gamepadconnected")({ gamepad });
  for (const key of ["Tab", "Enter"]) {
    const target = focus();
    dispatchKeyEvent(
      new SceneKeyEvent({ target, type: "keydown", key, code: key }),
      buildPropagationPath(target),
    );
  }
  assert.equal(focusedWidget(root), right);
  routeGamepad(focus(), gamepad);
  handlers.get("gamepaddisconnected")({ gamepad });
  assert.deepEqual(log, ["cancel", true, "keyboard", 0.25, false]);
  for (const unsubscribe of off) unsubscribe();
  input.dispose();
  assert.equal(handlers.size, 0);
  for (const widget of [left, right, root]) {
    widget.dispose();
    assert.equal(widget.listenerCountAll(), 0);
  }
  assert.equal(focusedWidget(root), null);
});
