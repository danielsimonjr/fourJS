import { afterEach, expect, it, vi } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import { Quaternion, Vector3 } from "@fourjs/math";
import { FlyControls } from "../src/fly-controls.js";
import { FirstPersonControls } from "../src/first-person-controls.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

afterEach(() => vi.unstubAllGlobals());

function input(Native) {
  const keyboard = new EventTarget(),
    doc = new EventTarget();
  vi.stubGlobal("window", keyboard);
  vi.stubGlobal("document", doc);
  const surface = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    style: { touchAction: "" },
    offsetLeft: 19,
    offsetTop: 28,
    offsetWidth: 240,
    offsetHeight: 180,
    focus() {},
    setPointerCapture() {},
    releasePointerCapture() {},
    getBoundingClientRect() {
      return { left: 19, top: 28, width: 240, height: 180 };
    },
  });
  const camera = new PerspectiveCamera();
  camera.position.set(1, 2, 3);
  const native = new Native(camera);
  const frames = [];
  native.connect(surface, keyboard);
  const key = (code, pressed = true) =>
    keyboard.dispatchEvent(
      Object.assign(new Event(pressed ? "keydown" : "keyup"), { code }),
    );
  const pointer = (type, x, y, id = 1, button = 0) => {
    const isTouch = Native === FirstPersonControls;
    (isTouch && type !== "pointerdown" ? doc : surface).dispatchEvent(
      Object.assign(new Event(type), {
        clientX: x,
        clientY: y,
        pageX: x,
        pageY: y,
        pointerId: id,
        button,
        pointerType: isTouch ? "touch" : "mouse",
      }),
    );
  };
  function step(...deltas) {
    for (const dt of deltas) {
      native.update(dt);
      frames.push({
        position: camera.position.clone(),
        rotation: camera.rotation.clone(),
      });
    }
  }
  /** Compares every frame with the camera r187 moved by the same input. */
  function compare(name) {
    const reference = recording(name);
    expect(frames).toHaveLength(reference.length);
    for (const [i, { position, rotation }] of frames.entries()) {
      for (const [k, axis] of ["x", "y", "z"].entries())
        expect(position[axis]).toBeCloseTo(reference[i].position[k], 11);
      expect(
        Math.abs(rotation.dot(new Quaternion(...reference[i].quaternion))),
      ).toBeCloseTo(1, 12);
    }
  }
  return {
    native,
    key,
    pointer,
    step,
    compare,
    dispose() {
      native.dispose();
    },
  };
}
it.each([false, true])(
  "matches the r187 flight trajectory during simultaneous pointer steering and keyboard roll (drag=%s)",
  (drag) => {
    const { native, key, pointer, step, compare, dispose } = input(FlyControls);
    try {
      native.dragToLook = drag;
      native.movementSpeed = 4.5;
      native.rollSpeed = 1.8;
      key("KeyD");
      key("KeyQ");
      pointer("pointermove", 210, 50);
      step(0.016, 0.07);
      pointer("pointerdown", 210, 50);
      pointer("pointermove", 92, 115);
      key("KeyR");
      step(0.025, 0.23);
      key("KeyQ", false);
      key("KeyE");
      pointer("pointermove", 189, 155);
      step(0.1, 0);
      pointer("pointercancel", 189, 155);
      step(0.01, 0.14);
      key("KeyE", false);
      key("KeyR", false);
      key("KeyD", false);
      pointer("pointermove", 139, 118);
      step(0.18);
      compare(`flight, drag=${drag}`);
    } finally {
      dispose();
    }
  },
);
it.each([false, true])(
  "matches the r187 first-person trajectory with mixed keyboard and multitouch input (vertical bounds=%s)",
  (constrained) => {
    const { native, key, pointer, step, compare, dispose } =
      input(FirstPersonControls);
    try {
      native.lookAt(new Vector3(3, 2, -5));
      native.dampingFactor = 0.32;
      native.lookSpeed = 3.7;
      native.movementSpeed = 3;
      native.heightSpeed = true;
      native.heightCoef = 0.8;
      native.heightMax = 3;
      native.verticalMin = 0.4;
      native.verticalMax = 2.2;
      native.constrainVertical = constrained;
      key("KeyW");
      key("KeyR");
      key("KeyA");
      step(0, 0.018, 0.12);
      pointer("pointerdown", 80, 90);
      pointer("pointermove", 98, 70);
      step(0.014, 0.15, 0.03);
      pointer("pointerdown", 201, 110, 2);
      pointer("pointermove", 214, 146, 2);
      step(0.05, 0.21);
      key("KeyA", false);
      key("KeyW", false);
      key("KeyS");
      pointer("pointercancel", 214, 146, 2);
      step(0.04, 0.09);
      pointer("pointermove", 74, 99);
      step(0.06);
      pointer("pointerup", 74, 99);
      key("KeyR", false);
      key("KeyS", false);
      step(0.17, 0.03);
      native.autoForward = true;
      step(0.08);
      compare(`first person, vertical bounds=${constrained}`);
    } finally {
      dispose();
    }
  },
);
