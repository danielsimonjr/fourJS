import { afterEach, expect, it, vi } from "vitest";
import {
  PerspectiveCamera as ReferenceCamera,
  Vector3 as ReferenceVector,
} from "three";
import { FlyControls as ReferenceFly } from "three/addons/controls/FlyControls.js";
import { FirstPersonControls as ReferenceWalk } from "three/addons/controls/FirstPersonControls.js";
import { PerspectiveCamera } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { FlyControls } from "../src/fly-controls.js";
import { FirstPersonControls } from "../src/first-person-controls.js";

afterEach(() => vi.unstubAllGlobals());

function input(Native, Reference) {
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
  const camera = new PerspectiveCamera(),
    other = new ReferenceCamera();
  camera.position.set(1, 2, 3);
  other.position.copy(camera.position);
  const native = new Native(camera),
    ref = new Reference(other, surface);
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
      ref.update(dt);
      for (const axis of ["x", "y", "z"])
        expect(camera.position[axis]).toBeCloseTo(other.position[axis], 11);
      expect(Math.abs(camera.rotation.dot(other.quaternion))).toBeCloseTo(
        1,
        12,
      );
    }
  }
  return {
    native,
    ref,
    key,
    pointer,
    step,
    dispose() {
      native.dispose();
      ref.dispose();
    },
  };
}
it.each([false, true])(
  "matches the r187 flight trajectory during simultaneous pointer steering and keyboard roll (drag=%s)",
  (drag) => {
    const { native, ref, key, pointer, step, dispose } = input(
      FlyControls,
      ReferenceFly,
    );
    try {
      native.dragToLook = ref.dragToLook = drag;
      native.movementSpeed = ref.movementSpeed = 4.5;
      native.rollSpeed = ref.rollSpeed = 1.8;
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
    } finally {
      dispose();
    }
  },
);
it.each([false, true])(
  "matches the r187 first-person trajectory with mixed keyboard and multitouch input (vertical bounds=%s)",
  (constrained) => {
    const { native, ref, key, pointer, step, dispose } = input(
      FirstPersonControls,
      ReferenceWalk,
    );
    try {
      native.lookAt(new Vector3(3, 2, -5));
      ref.lookAt(new ReferenceVector(3, 2, -5));
      native.dampingFactor = ref.dampingFactor = 0.32;
      native.lookSpeed = ref.lookSpeed = 3.7;
      native.movementSpeed = ref.movementSpeed = 3;
      native.heightSpeed = ref.heightSpeed = true;
      native.heightCoef = ref.heightCoef = 0.8;
      native.heightMax = ref.heightMax = 3;
      native.verticalMin = ref.verticalMin = 0.4;
      native.verticalMax = ref.verticalMax = 2.2;
      native.constrainVertical = ref.constrainVertical = constrained;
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
      native.autoForward = ref.autoForward = true;
      step(0.08);
    } finally {
      dispose();
    }
  },
);
