import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { PerspectiveCamera } from "@fourjs/scene";
import { FirstPersonControls } from "../src/first-person-controls.js";
class Surface extends EventTarget {
  ownerDocument = new EventTarget();
  style = { touchAction: "pan-x" };
  pointer(
    kind: string,
    x: number,
    y: number,
    button = 0,
    id = 1,
    touch = false,
  ) {
    (kind === "pointerdown" ? this : this.ownerDocument).dispatchEvent(
      Object.assign(new Event(kind), {
        pageX: x,
        pageY: y,
        button,
        pointerId: id,
        pointerType: touch ? "touch" : "mouse",
      }),
    );
  }
}
function setup() {
  const c = new PerspectiveCamera(),
    s = new Surface(),
    k = new EventTarget(),
    n = new FirstPersonControls(c);
  n.connect(s, k);
  const key = (code: string, pressed: boolean) =>
    k.dispatchEvent(
      Object.assign(new Event(pressed ? "keydown" : "keyup"), { code }),
    );
  return { c, s, k, n, key };
}
it("steers continuously from the press origin and coasts on release with a stationary pointer", () => {
  const { n, c, s } = setup();
  n.lookSpeed = 2;
  n.dampingFactor = 0.5;
  s.pointer("pointermove", 120, 100);
  n.update(1);
  const rest = c.rotation.clone();
  s.pointer("pointerdown", 130, 100, 1);
  s.pointer("pointermove", 150, 120, 1);
  n.update(1);
  const q = c.rotation.clone();
  n.update(1);
  expect(c.rotation.angleTo(q)).toBeGreaterThan(q.angleTo(rest));
  expect(n.mouseDragOn).toBe(true);
  const moving = c.rotation.clone();
  s.pointer("pointerup", 150, 120, 1);
  n.update(1);
  expect(c.rotation.angleTo(moving)).toBeGreaterThan(0);
  expect(n.mouseDragOn).toBe(false);
  n.lookVertical = false;
  n.dampingFactor = 1;
  n.lookAt(new Vector3(0, 0, -2));
  s.pointer("pointerdown", 30, 30, 1);
  s.pointer("pointermove", 30, 210, 1);
  n.update(1);
  expect(new Vector3(0, 0, -1).applyQuaternion(c.rotation).y).toBeCloseTo(0);
});
it("normalizes keyboard diagonals, drives along yaw and reserves height-modified speed for forward travel", () => {
  const { n, c, key, s } = setup();
  n.dampingFactor = 1;
  n.movementSpeed = 2;
  c.position.y = 2;
  n.lookAt(new Vector3(0, 8, -10));
  n.heightSpeed = true;
  n.heightMin = 1;
  n.heightMax = 3;
  n.heightCoef = 2;
  key("KeyW", true);
  key("KeyD", true);
  key("KeyR", true);
  s.pointer("pointerdown", 20, 20);
  n.update(1);
  expect(c.position.x).toBeCloseTo(2 / Math.sqrt(3));
  expect(c.position.y - 2).toBeCloseTo(2 / Math.sqrt(3));
  expect(c.position.z).toBeCloseTo(-4 / Math.sqrt(3));
  s.pointer("pointerup", 20, 20);
  for (const code of ["KeyW", "KeyD", "KeyR"]) key(code, false);
  key("ArrowDown", true);
  key("ArrowLeft", true);
  key("KeyF", true);
  const prev = c.position.clone();
  n.update(1);
  expect(c.position.distanceTo(prev)).toBeCloseTo(2);
});
it("uses one touch for forward travel, two for backward, and preserves vertical bounds", () => {
  const { n, c, s } = setup();
  n.dampingFactor = 1;
  n.constrainVertical = true;
  n.verticalMin = 0.2;
  n.verticalMax = 1.5;
  n.lookSpeed = 10;
  s.pointer("pointerdown", 20, 20, 0, 1, true);
  s.pointer("pointermove", 20, -300, 0, 1, true);
  n.update(1);
  expect(c.position.z).toBeCloseTo(-1);
  expect(
    Math.acos(new Vector3(0, 0, -1).applyQuaternion(c.rotation).y),
  ).toBeCloseTo(0.2 + (5 / 180) * 1.3);
  s.pointer("pointerdown", 22, 22, 0, 2, true);
  s.pointer("pointermove", 22, 500, 0, 2, true);
  const start = c.position.clone();
  n.update(1);
  expect(c.position.z).toBeGreaterThan(start.z);
  expect(
    Math.acos(new Vector3(0, 0, -1).applyQuaternion(c.rotation).y),
  ).toBeCloseTo(0.2 + (175 / 180) * 1.3);
  s.pointer("pointerup", 22, 22, 0, 2, true);
  s.pointer("pointercancel", 20, 20, 0, 1, true);
  expect(n.mouseDragOn).toBe(false);
});
it("clears keyboard, pointer and velocity state on blur or disconnect and retains the original touch action", () => {
  const { n, c, s, k, key } = setup();
  n.autoForward = true;
  n.update(1);
  expect(c.position.z).toBeLessThan(0);
  n.autoForward = false;
  n.constrainVertical = true;
  n.verticalMin = n.verticalMax = 1.2;
  s.pointer("pointerdown", 5, 5, 2);
  s.pointer("pointerup", 5, 5, 0, 77);
  key("KeyW", true);
  key("Unbound", true);
  const menu = new Event("contextmenu", { cancelable: true });
  s.dispatchEvent(menu);
  expect(menu.defaultPrevented).toBe(true);
  k.dispatchEvent(new Event("blur"));
  const pos = c.position.clone();
  n.update(1);
  expect(c.position.toArray()).toEqual(pos.toArray());
  n.enabled = false;
  s.pointer("pointerdown", 0, 0);
  key("KeyS", true);
  n.update(1);
  expect(n.mouseDragOn).toBe(false);
  s.dispatchEvent(new Event("contextmenu"));
  n.connect(new Surface(), k);
  expect(s.style.touchAction).toBe("pan-x");
  n.dispose();
  n.dispose();
});
