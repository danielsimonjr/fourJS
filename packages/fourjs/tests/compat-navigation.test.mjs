import { expect, it, vi } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { PointerLockControls } from "../src/compat/addons/controls/PointerLockControls.js";
import { FirstPersonControls } from "../src/compat/addons/controls/FirstPersonControls.js";
import { FlyControls } from "../src/compat/addons/controls/FlyControls.js";
import {
  Camera,
  Controls,
  Group,
  PerspectiveCamera,
  Quaternion,
  Vector3,
} from "../src/compat/three.js";
import { threeAliases } from "../src/compat/aliases.js";

const poses = recorded(
  new URL(
    "../../input/tests/control-trajectories-reference.test.mjs",
    import.meta.url,
  ),
);
const mouse = recorded(
  new URL("./pointer-lock-controls.test.ts", import.meta.url),
);
function send(target, type, data = {}) {
  target.dispatchEvent(Object.assign(new Event(type), data));
}
function viewport() {
  const ownerDocument = Object.assign(new EventTarget(), {
    defaultView: new EventTarget(),
    pointerLockElement: null,
    exitPointerLock() {
      this.pointerLockElement = null;
      send(this, "pointerlockchange");
    },
  });
  return Object.assign(new EventTarget(), {
    ownerDocument,
    style: { touchAction: "pan-x" },
    width: 240,
    getBoundingClientRect() {
      return { left: 19, top: 28, width: this.width, height: 180 };
    },
    requestPointerLock: vi.fn(function () {
      ownerDocument.pointerLockElement = this;
      send(ownerDocument, "pointerlockchange");
    }),
  });
}

it("resolves each exact add-on as one built named export without a browser", async () => {
  const aliases = threeAliases("fourJS");
  for (const name of [
    "FlyControls",
    "FirstPersonControls",
    "PointerLockControls",
  ]) {
    const target = aliases["three/addons/controls/" + name + ".js"];
    const entry = await import(target);
    expect(Object.keys(entry)).toEqual([name]);
  }
});

it("uses the owner document for pointer locking, reports events and matches recorded r187 look and motion", async () => {
  const camera = new PerspectiveCamera();
  const surface = viewport(),
    doc = surface.ownerDocument;
  const control = new PointerLockControls(camera, surface);
  expect(control).toBeInstanceOf(Controls);
  expect(control.enabled).toBe(true);
  expect(control.pointerSpeed).toBe(1);
  const events = [];
  for (const type of ["lock", "change", "error", "unlock"])
    control.addEventListener(type, (e) => {
      expect(e.target).toBe(control);
      events.push(e.type);
    });
  control.pointerSpeed = 1.3;
  control.minPolarAngle = 0.15;
  control.maxPolarAngle = 2.9;
  const reference = mouse.inOrder("mouse look and keyboard-style movement");
  const close = (array) => array.map((v) => expect.closeTo(v, 8));
  const target = new Vector3();
  await control.lock(true);
  expect(surface.requestPointerLock).toHaveBeenCalledWith({
    unadjustedMovement: true,
  });
  expect(control.isLocked).toBe(true);
  for (const [movementX, movementY] of [
    [42, -39],
    [12, 3000],
    [-220, -2700],
    [80, 150],
  ]) {
    send(doc, "mousemove", { movementX, movementY });
    control.moveRight(0.4);
    control.moveForward(0.7);
    expect(control.getDirection(target)).toBe(target);
    expect(target.toArray()).toEqual(close(reference("direction")));
    expect(camera.position.toArray()).toEqual(close(reference("position")));
  }
  control.enabled = false;
  send(doc, "mousemove", { movementX: 99, movementY: 9 });
  send(doc, "pointerlockerror");
  control.unlock();
  expect(events).toEqual([
    "lock",
    "change",
    "change",
    "change",
    "change",
    "error",
    "unlock",
  ]);
  control.connect(viewport());
  send(doc, "pointerlockerror");
  await control.lock();
  control.dispose();
  expect(events.slice(6)).toEqual(["unlock", "lock", "unlock"]);
  expect(control.isLocked).toBe(false);
});

it("uses current authored up axes and scaled strafing, even before a surface connects", async () => {
  const camera = new Camera();
  const controls = new PointerLockControls(camera);
  await expect(controls.lock()).rejects.toThrow(/Connect/);
  const reference = mouse.inOrder("scaled strafing and forward travel");
  camera.rotation.z = 0.6;
  for (const scale of [2, -0.5, 0, 1.25]) {
    camera.scale.set(scale, 0.8, 3);
    for (const up of [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ]) {
      camera.up.set(...up);
      controls.moveRight(-0.75);
      controls.moveForward(1.3);
      for (const v of camera.position.toArray())
        expect(v).toBeCloseTo(reference("position"), 12);
    }
  }
  controls.dispose();
});

function trajectory(Controller, name) {
  const camera = new PerspectiveCamera();
  camera.position.set(1, 2, 3);
  const surface = viewport(),
    doc = surface.ownerDocument;
  const c = new Controller(camera, surface);
  const key = (code, pressed = true) =>
    send(doc.defaultView, pressed ? "keydown" : "keyup", { code });
  const pointer = (type, x, y, id = 1) => {
    const touch = Controller === FirstPersonControls;
    send(touch && type !== "down" ? doc : surface, "pointer" + type, {
      pageX: x,
      pageY: y,
      clientX: x,
      clientY: y,
      button: 0,
      pointerId: id,
      pointerType: touch ? "touch" : "mouse",
    });
  };
  const frames = poses(name);
  let frame = 0;
  const advance = (...times) => {
    for (const dt of times) {
      c.update(dt);
      const { position, quaternion } = frames[frame++];
      expect(camera.position.toArray()).toEqual(
        position.map((v) => expect.closeTo(v, 11)),
      );
      expect(
        Math.abs(camera.quaternion.dot(new Quaternion(...quaternion))),
      ).toBeCloseTo(1, 12);
    }
  };
  return {
    c,
    key,
    pointer,
    advance,
    finish() {
      expect(frame).toBe(frames.length);
      c.dispose();
      expect(surface.style.touchAction).toBe("pan-x");
    },
  };
}

it.each([true, false])(
  "replays recorded r187 flight with simultaneous keyboard, roll and drag (%s)",
  (drag) => {
    const { c, key, pointer, advance, finish } = trajectory(
      FlyControls,
      "flight, drag=" + drag,
    );
    Object.assign(c, { dragToLook: drag, movementSpeed: 4.5, rollSpeed: 1.8 });
    key("KeyD");
    key("KeyQ");
    pointer("move", 210, 50);
    advance(0.016, 0.07);
    pointer("down", 210, 50);
    pointer("move", 92, 115);
    key("KeyR");
    advance(0.025, 0.23);
    key("KeyQ", false);
    key("KeyE");
    pointer("move", 189, 155);
    advance(0.1, 0);
    pointer("cancel", 189, 155);
    advance(0.01, 0.14);
    for (const k of ["KeyE", "KeyR", "KeyD"]) key(k, false);
    pointer("move", 139, 118);
    advance(0.18);
    finish();
  },
);

it.each([true, false])(
  "replays r187 first-person damping, height speed and multitouch with vertical constraints (%s)",
  (vertical) => {
    const { c, key, pointer, advance, finish } = trajectory(
      FirstPersonControls,
      "first person, vertical bounds=" + vertical,
    );
    c.lookAt(3, 2, -5);
    Object.assign(c, {
      dampingFactor: 0.32,
      lookSpeed: 3.7,
      movementSpeed: 3,
      heightSpeed: true,
      heightCoef: 0.8,
      heightMax: 3,
      verticalMin: 0.4,
      verticalMax: 2.2,
      constrainVertical: vertical,
    });
    key("KeyW");
    key("KeyR");
    key("KeyA");
    advance(0, 0.018, 0.12);
    pointer("down", 80, 90);
    pointer("move", 98, 70);
    advance(0.014, 0.15, 0.03);
    pointer("down", 201, 110, 2);
    pointer("move", 214, 146, 2);
    advance(0.05, 0.21);
    key("KeyA", false);
    key("KeyW", false);
    key("KeyS");
    pointer("cancel", 214, 146, 2);
    advance(0.04, 0.09);
    pointer("move", 74, 99);
    advance(0.06);
    pointer("up", 74, 99);
    key("KeyR", false);
    key("KeyS", false);
    advance(0.17, 0.03);
    c.autoForward = true;
    advance(0.08);
    finish();
  },
);

it("updates live options before input and clears the previous window on reconnect", () => {
  const camera = new PerspectiveCamera();
  const c = new FirstPersonControls(camera);
  c.handleResize();
  expect(c.viewHalfX).toBe(0);
  const a = viewport(),
    b = viewport();
  c.connect(a);
  c.connect(b);
  expect(c.domElement).toBe(b);
  expect(a.style.touchAction).toBe("pan-x");
  b.width = 400;
  c.handleResize();
  expect([c.viewHalfX, c.viewHalfY]).toEqual([200, 90]);
  expect(c.lookAt(new Vector3(0, 0, -1))).toBe(c);
  c.enabled = false;
  for (const surface of [a, b])
    send(surface.ownerDocument.defaultView, "keydown", { code: "KeyD" });
  c.enabled = true;
  c.dampingFactor = 1;
  send(a.ownerDocument.defaultView, "keydown", { code: "KeyW" });
  c.update(1);
  expect(camera.position.length()).toBe(0);
  expect(c.mouseDragOn).toBe(false);
  c.dispose();
});

it("honors flight thresholds, interrupted updates and non-window event sources", () => {
  const object = new Group();
  const c = new FlyControls(object);
  const surface = viewport();
  delete surface.ownerDocument.defaultView;
  const changed = vi.fn();
  c.addEventListener("change", changed);
  c.connect(surface);
  send(surface.ownerDocument, "keydown", { code: "KeyW" });
  for (let i = 0; i < 3; i++) c.update(0.0003);
  expect(changed).not.toHaveBeenCalled();
  c.update(0.0003);
  expect(changed).toHaveBeenCalledOnce();
  c.update();
  for (const value of [NaN, -0.2, Infinity])
    expect(() => c.update(value)).toThrow(/seconds/);
  c.dispose();
  c.autoForward = true;
  const old = object.position.clone();
  c.update(1);
  expect(object.position.toArray()).toEqual(old.toArray());
  c.connect(surface);
  c.update(1);
  expect(changed).toHaveBeenCalledTimes(2);
  c.dispose();
});
